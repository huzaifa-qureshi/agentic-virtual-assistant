import { Workspace } from '../../../src/core/workspace';
import { toDateKey } from '../../../src/core/dates';
import type { Api, AppState, LiveHandlers, OpenKind, OpenResult } from '../api';
import { FsaStorage } from './fsa-storage';
import { askPermission, getCurrent, getRecent, hasPermission, setCurrent } from './handles';

/**
 * The app's API implemented in the page itself, on a folder granted through Chrome's
 * File System Access API. Same workspace logic and file format as the local runtime,
 * so the folder can be shared with the desktop app and with MCP agents.
 */

let ws: Workspace | null = null;
/** Object URLs for board files, so each file is read once per session. */
const assetUrls = new Map<string, string>();
let handle: FileSystemDirectoryHandle | null = null;
const listeners = new Set<LiveHandlers>();

function need(): Workspace {
  if (!ws) throw new Error('No workspace folder is open.');
  return ws;
}

/** Open (and if needed set up) a workspace in a folder the user granted. */
export async function openFolderHandle(h: FileSystemDirectoryHandle): Promise<void> {
  return useHandle(h);
}

async function useHandle(h: FileSystemDirectoryHandle): Promise<void> {
  const storage = new FsaStorage(h);
  ws = (await Workspace.isWorkspace(storage)) ? new Workspace(storage) : await Workspace.init(storage);
  handle = h;
  await setCurrent(h);
  restartWatch();
  for (const l of listeners) l.workspace();
}

// ---------- live updates: watch the folder for changes made elsewhere (agents, editors) ----------

let stopWatch: (() => void) | null = null;

function emitChange() {
  for (const l of listeners) l.change();
}

function restartWatch() {
  stopWatch?.();
  stopWatch = null;
  if (!handle) return;
  const root = handle;
  let pending: ReturnType<typeof setTimeout> | null = null;
  const bump = () => {
    if (pending) clearTimeout(pending);
    pending = setTimeout(emitChange, 150);
  };

  // FileSystemObserver (Chrome 133+) reports changes as they happen.
  if (typeof window.FileSystemObserver === 'function') {
    try {
      const obs = new window.FileSystemObserver((records) => {
        const relevant = records.some((r) => {
          const p = (r.relativePathComponents ?? []).join('/');
          return !p.startsWith('.va/lock') && !p.endsWith('.crswap') && !p.startsWith('.git/');
        });
        if (relevant) bump();
      });
      obs.observe(root, { recursive: true }).catch(() => startPolling());
      stopWatch = () => obs.disconnect();
      return;
    } catch {
      /* fall back to polling */
    }
  }
  startPolling();

  function startPolling() {
    let last = '';
    let busy = false;
    const tick = async () => {
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      try {
        const sig = await signature(root);
        if (last && sig !== last) bump();
        last = sig;
      } catch {
        /* folder went away or permission was revoked */
      } finally {
        busy = false;
      }
    };
    tick();
    const id = setInterval(tick, 2500);
    stopWatch = () => clearInterval(id);
  }
}

/** A cheap fingerprint of every workspace file (name, size, modified time). */
async function signature(root: FileSystemDirectoryHandle): Promise<string> {
  const parts: string[] = [];
  const walk = async (d: FileSystemDirectoryHandle, prefix: string, depth: number) => {
    for await (const [name, h] of d.entries()) {
      if (name === 'lock' || name === 'trash' || name === '.git' || name === 'node_modules' || name.endsWith('.crswap')) continue;
      if (h.kind === 'directory') {
        if (depth < 4) await walk(h as FileSystemDirectoryHandle, `${prefix}${name}/`, depth + 1);
      } else {
        const f = await (h as FileSystemFileHandle).getFile();
        parts.push(`${prefix}${name}:${f.size}:${f.lastModified}`);
      }
    }
  };
  await walk(root, '', 0);
  return parts.sort().join('|');
}

// ---------- system actions the browser cannot do: copy the command instead ----------

async function copy(text: string, what: string): Promise<OpenResult> {
  try {
    await navigator.clipboard.writeText(text);
    return { ok: true, message: `${what} copied. Paste it in a terminal or Explorer.` };
  } catch {
    return { ok: false, message: `${what}: ${text}` };
  }
}

const quote = (p: string) => `"${p.replace(/"/g, '')}"`;

async function open(kind: OpenKind, target?: string, extra?: { sessionId?: string; mode?: 'new' | 'continue' | 'resume' }): Promise<OpenResult> {
  const t = String(target ?? '');
  switch (kind) {
    case 'url':
      if (!/^https?:\/\//i.test(t)) throw new Error('Only http(s) links can be opened.');
      window.open(t, '_blank', 'noopener');
      return { ok: true };
    case 'vscode': {
      // VS Code registers the vscode:// protocol; the browser asks once whether to open it.
      const p = t.replace(/\\/g, '/');
      window.location.href = `vscode://file/${p.startsWith('/') ? p.slice(1) : p}`;
      return { ok: true };
    }
    case 'folder':
      return copy(t, 'Folder path');
    case 'workspace':
      return { ok: true, message: `Your workspace is the folder "${handle?.name ?? ''}" you chose. Browsers can't open Explorer.` };
    case 'terminal':
      return copy(`cd ${quote(t)}`, 'Terminal command');
    case 'claude': {
      const cmd = extra?.mode === 'resume' && extra.sessionId ? `claude --resume ${extra.sessionId}` : extra?.mode === 'continue' ? 'claude --continue' : 'claude';
      return copy(`cd ${quote(t)} && ${cmd}`, 'Claude Code command');
    }
  }
}

const unsupported = (what: string) => () => Promise.reject(new Error(`${what} needs the Personal VA desktop app.`));

export const browserApi: Api = {
  async state(): Promise<AppState> {
    const base = { recent: [] as string[], desktop: false, platform: 'browser', today: toDateKey(), mode: 'browser' as const };
    if (!ws) {
      const h = await getCurrent().catch(() => null);
      if (h) {
        if (await hasPermission(h)) await useHandle(h).catch(() => {});
        else return { ...base, configured: false, workspace: null, recent: (await getRecent()).map((r) => r.name), reconnect: h.name };
      }
    }
    if (!ws) return { ...base, configured: false, workspace: null, recent: (await getRecent().catch(() => [])).map((r) => r.name) };
    return { ...base, configured: true, workspace: await ws.info() };
  },

  async chooseWorkspaceFolder() {
    let h: FileSystemDirectoryHandle;
    try {
      h = await window.showDirectoryPicker!({ id: 'personal-va-workspace', mode: 'readwrite', startIn: 'documents' });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return false;
      throw err;
    }
    if (!(await askPermission(h))) throw new Error('Personal VA needs permission to edit that folder.');
    await useHandle(h);
    return true;
  },

  async reconnectWorkspace(name?: string) {
    const all = [await getCurrent(), ...(await getRecent())].filter(Boolean) as FileSystemDirectoryHandle[];
    const h = name ? all.find((x) => x.name === name) : all[0];
    if (!h) throw new Error('That folder is no longer remembered. Choose it again.');
    if (!(await askPermission(h))) return false;
    await useHandle(h);
    return true;
  },

  selectWorkspace: () => Promise.reject(new Error('In the browser, choose the folder with "Select a folder".')),
  async closeWorkspace() {
    ws = null;
    handle = null;
    stopWatch?.();
    await setCurrent(null);
    for (const l of listeners) l.workspace();
    return null;
  },
  pickFolder: () => Promise.reject(new Error("Browsers can't share a folder's full path. Type the path instead.")),
  open,
  mcpInfo: unsupported('Connecting coding agents'),
  mcpRegister: unsupported('Connecting coding agents'),

  settings: () => need().getSettings(),
  saveSettings: (s) => need().saveSettings(s),

  projects: () => need().listProjects(),
  createProject: (p) => need().createProject(p as Parameters<Workspace['createProject']>[0]),
  updateProject: (id, p) => need().updateProject(id, p),
  deleteProject: (id) => need().deleteProject(id),
  board: (id) => need().getBoard(id),
  addBoardItems: (id, items) => need().addBoardItems(id, items, 'user'),
  patchBoard: (id, patch) => need().patchBoard(id, patch),
  removeBoardItems: (id, ids) => need().removeBoardItems(id, ids),
  deleteBoardScreen: (id, screen) => need().deleteBoardScreen(id, screen),
  uploadBoardAsset: async (id, file, name) => need().saveBoardAsset(id, name, new Uint8Array(await file.arrayBuffer())),
  async boardAssetUrl(id, file) {
    const w = need();
    const key = `${id}/${file}`;
    const hit = assetUrls.get(key);
    if (hit) return hit;
    const f = await (w.fs as FsaStorage).getFile(w.boardFilePath((await w.requireProject(id)).id, file));
    const url = URL.createObjectURL(f);
    assetUrls.set(key, url);
    return url;
  },
  linkPreview: async () => null,
  gitInfo: async () => ({}),

  spaces: () => need().listSpaces(),
  createSpace: (name, color) => need().createSpace(name, color),
  updateSpace: (id, s) => need().updateSpace(id, s),
  deleteSpace: (id) => need().deleteSpace(id),
  claudeSessions: async () => [],

  docs: (id) => need().listDocs(id),
  readDoc: async (id, name) => ({ content: await need().readDoc(id, name) }),
  writeDoc: (id, name, content) => need().writeDoc(id, name, content),
  deleteDoc: (id, name) => need().deleteDoc(id, name),

  tasks: () => need().listTasks({}),
  createTask: async (t) => (await need().createTask({ ...(t as any), createdBy: 'user' })).task,
  updateTask: (id, t) => need().updateTask(id, t as any),
  deleteTask: (id) => need().deleteTask(id),

  timer: () => need().getTimer(),
  startTimer: (projectId, taskId, note) => need().startTimer({ projectId, taskId, note, source: 'app' }),
  pauseTimer: () => need().pauseTimer('app') as Promise<any>,
  resumeTimer: () => need().resumeTimer() as Promise<any>,
  stopTimer: () => need().stopTimer('app'),
  entries: (from, to) => need().listEntries(from, to),
  addEntry: (e) => need().addEntry({ ...(e as any), source: e.source === 'hours' ? 'hours' : 'manual' }),
  deleteEntry: (id) => need().deleteEntry(id),

  subscribe(h) {
    listeners.add(h);
    queueMicrotask(() => h.hello());
    // Re-check on focus too: catches edits made while the tab was in the background.
    const onFocus = () => ws && emitChange();
    window.addEventListener('focus', onFocus);
    return () => {
      listeners.delete(h);
      window.removeEventListener('focus', onFocus);
    };
  },
};
