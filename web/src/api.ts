import type { ActiveTimer, Board, BoardItem, BoardScreen, Codebase, DocInfo, Priority, Project, ProjectLink, Space, Task, TaskStatus, TimeEntry, WorkspaceSettings } from '../../src/core/types';
import { browserApi } from './browser/backend';

export type { ActiveTimer, Board, BoardItem, BoardScreen, Codebase, DocInfo, Priority, Project, ProjectLink, Space, Task, TaskStatus, TimeEntry, WorkspaceSettings };

/**
 * Where the data comes from:
 * - runtime: the local Personal VA runtime (desktop app, `npm start`) serves this page and its /api.
 * - browser: the page is hosted (e.g. on Vercel); Chrome reads and writes a folder the user granted.
 */
export type Mode = 'runtime' | 'browser';

function detectMode(): Mode {
  const forced = new URLSearchParams(location.search).get('mode');
  if (forced === 'browser' || forced === 'runtime') sessionStorage.setItem('va.mode', forced);
  const saved = sessionStorage.getItem('va.mode');
  if (saved === 'browser' || saved === 'runtime') return saved;
  if (window.vaDesktop) return 'runtime';
  return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ? 'runtime' : 'browser';
}

export const MODE: Mode = detectMode();

/** Chrome and Edge on desktop can open local folders; Firefox, Safari and mobile browsers cannot. */
export const BROWSER_SUPPORTED = typeof window.showDirectoryPicker === 'function';

export interface AppState {
  configured: boolean;
  workspace: { name: string; path: string; createdAt: string } | null;
  recent: string[];
  desktop: boolean;
  platform: string;
  today: string;
  mode: Mode;
  /** Browser mode: a remembered folder that needs a click to allow access again. */
  reconnect?: string | null;
}

export interface ClaudeSession {
  id: string;
  title: string;
  updatedAt: string;
  sizeKb: number;
  /** The codebase folder the session runs in. */
  path?: string;
  codebase?: string;
}

export interface LinkMeta {
  title?: string;
  description?: string;
  image?: string;
  site?: string;
}

export interface GitInfo {
  branch: string | null;
  commit: string | null;
  when: string | null;
}

export type NewBoardItem = Partial<BoardItem> & { type: BoardItem['type'] };
export type BoardPatch = { items?: Array<Partial<BoardItem> & { id: string }>; nodes?: Board['nodes']; screens?: BoardScreen[] };

export interface McpClientStatus {
  id: 'claude' | 'codex';
  name: string;
  installed: boolean;
  registration: 'none' | 'current' | 'other';
}

export interface McpInfo {
  clients: McpClientStatus[];
  script: string;
  scriptExists: boolean;
  command: string;
  workspace: string;
  claude: string;
  codexCli: string;
  codexToml: string;
  json: string;
}

export type OpenKind = 'vscode' | 'folder' | 'terminal' | 'claude' | 'url' | 'workspace';
export interface OpenResult {
  ok: boolean;
  /** Shown to the user, e.g. when the browser copied a command instead of running it. */
  message?: string;
}

export interface LiveHandlers {
  /** Connected (again): reload if we were offline. */
  hello: () => void;
  /** Files in the workspace changed (UI, an agent, or a hand edit). */
  change: () => void;
  /** The workspace itself was switched or closed. */
  workspace: () => void;
  /** Lost the connection. */
  offline: () => void;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${url}`, {
      method,
      headers: { 'x-va-client': '1', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Cannot reach the Personal VA runtime. Is the app running?', 0);
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(data?.error ?? res.statusText, res.status);
  return data as T;
}

const enc = encodeURIComponent;
const browserOnly = () => Promise.reject(new Error('Only available when Personal VA runs in the browser.'));

const httpApi = {
  state: () => req<AppState>('GET', '/state').then((s) => ({ ...s, mode: 'runtime' as Mode })),
  selectWorkspace: (path: string, name?: string) => req<{ workspace: AppState['workspace'] }>('POST', '/workspace/select', { path, name }),
  closeWorkspace: () => req('POST', '/workspace/close', {}),
  /** Browser mode: pick a folder with Chrome's picker and make it the workspace. */
  chooseWorkspaceFolder: (): Promise<boolean> => browserOnly(),
  /** Browser mode: allow access again to a remembered folder (needs a click). */
  reconnectWorkspace: (_name?: string): Promise<boolean> => browserOnly(),
  pickFolder: (title?: string, startPath?: string) => req<{ path: string | null }>('POST', '/system/pick-folder', { title, startPath }),
  open: (kind: OpenKind, target?: string, extra?: { sessionId?: string; mode?: 'new' | 'continue' | 'resume' }) =>
    req<OpenResult>('POST', '/system/open', { kind, target, ...extra }),
  mcpInfo: () => req<McpInfo>('GET', '/mcp-info'),
  mcpRegister: (client: McpClientStatus['id']) => req<McpClientStatus>('POST', '/mcp-register', { client }),

  settings: () => req<WorkspaceSettings>('GET', '/settings'),
  saveSettings: (s: Partial<WorkspaceSettings>) => req<WorkspaceSettings>('PATCH', '/settings', s),

  projects: () => req<Project[]>('GET', '/projects'),
  createProject: (p: Partial<Project> & { name: string }) => req<Project>('POST', '/projects', p),
  updateProject: (id: string, p: Partial<Project>) => req<Project>('PATCH', `/projects/${enc(id)}`, p),
  board: (id: string) => req<Board>('GET', `/projects/${enc(id)}/board`),
  addBoardItems: (id: string, items: NewBoardItem[]) => req<{ board: Board; added: BoardItem[] }>('POST', `/projects/${enc(id)}/board/items`, { items }),
  patchBoard: (id: string, patch: BoardPatch) => req<Board>('PATCH', `/projects/${enc(id)}/board`, patch),
  removeBoardItems: (id: string, ids: string[]) => req<Board>('POST', `/projects/${enc(id)}/board/remove`, { ids }),
  deleteBoardScreen: (id: string, screen: string) => req<Board>('DELETE', `/projects/${enc(id)}/board/screens/${enc(screen)}`),
  async uploadBoardAsset(id: string, file: Blob, name: string): Promise<{ file: string; name: string; size: number }> {
    let res: Response;
    try {
      res = await fetch(`/api/projects/${enc(id)}/board/assets?name=${enc(name)}`, {
        method: 'POST',
        headers: { 'x-va-client': '1', 'Content-Type': 'application/octet-stream' },
        body: file,
      });
    } catch {
      throw new ApiError('Cannot reach the Personal VA runtime. Is the app running?', 0);
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(data?.error ?? res.statusText, res.status);
    return data;
  },
  /** A URL an <img> or <video> can load for a board file. */
  boardAssetUrl: async (id: string, file: string) => `/api/projects/${enc(id)}/board/assets/${enc(file.replace(/^assets\//, ''))}`,
  linkPreview: (url: string) => req<LinkMeta | null>('GET', `/link-preview?url=${enc(url)}`).catch(() => null),
  gitInfo: (id: string) => req<Record<string, GitInfo | null>>('GET', `/projects/${enc(id)}/git`).catch(() => ({}) as Record<string, GitInfo | null>),
  deleteProject: (id: string) => req<{ id: string; tasks: number }>('DELETE', `/projects/${enc(id)}`),

  spaces: () => req<Space[]>('GET', '/spaces'),
  createSpace: (name: string, color?: string) => req<Space>('POST', '/spaces', { name, color }),
  updateSpace: (id: string, s: Partial<Space>) => req<Space>('PATCH', `/spaces/${enc(id)}`, s),
  deleteSpace: (id: string) => req('DELETE', `/spaces/${enc(id)}`),
  claudeSessions: (id: string) => req<ClaudeSession[]>('GET', `/projects/${enc(id)}/claude-sessions`),

  docs: (id: string) => req<DocInfo[]>('GET', `/projects/${enc(id)}/docs`),
  readDoc: (id: string, name: string) => req<{ content: string }>('GET', `/projects/${enc(id)}/docs/${enc(name)}`),
  writeDoc: (id: string, name: string, content: string) => req<DocInfo>('PUT', `/projects/${enc(id)}/docs/${enc(name)}`, { content }),
  deleteDoc: (id: string, name: string) => req('DELETE', `/projects/${enc(id)}/docs/${enc(name)}`),

  tasks: () => req<Task[]>('GET', '/tasks'),
  createTask: (t: Partial<Task> & { title: string; projectId: string }) => req<Task>('POST', '/tasks', t),
  updateTask: (id: string, t: Partial<Task>) => req<Task>('PATCH', `/tasks/${enc(id)}`, t),
  deleteTask: (id: string) => req('DELETE', `/tasks/${enc(id)}`),

  timer: () => req<ActiveTimer | null>('GET', '/timer'),
  startTimer: (projectId: string, taskId?: string | null, note?: string) => req<ActiveTimer>('POST', '/timer/start', { projectId, taskId, note }),
  pauseTimer: () => req<ActiveTimer>('POST', '/timer/pause', {}),
  resumeTimer: () => req<ActiveTimer>('POST', '/timer/resume', {}),
  stopTimer: () => req('POST', '/timer/stop', {}),
  entries: (from: string, to: string) => req<TimeEntry[]>('GET', `/time/entries?from=${from}&to=${to}`),
  addEntry: (e: Partial<TimeEntry> & { projectId: string; start: string; end: string }) => req<TimeEntry>('POST', '/time/entries', e),
  deleteEntry: (id: string) => req('DELETE', `/time/entries/${enc(id)}`),

  /** Live updates over server-sent events; reconnects by itself. */
  subscribe(h: LiveHandlers): () => void {
    let es: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let closed = false;
    const connect = () => {
      es = new EventSource('/api/events');
      es.addEventListener('hello', () => h.hello());
      es.addEventListener('change', () => h.change());
      es.addEventListener('workspace', () => h.workspace());
      es.onerror = () => {
        es?.close();
        h.offline();
        if (!closed) retry = setTimeout(connect, 2000);
      };
    };
    connect();
    return () => {
      closed = true;
      es?.close();
      if (retry) clearTimeout(retry);
    };
  },
};

export type Api = typeof httpApi;

export const api: Api = MODE === 'browser' ? browserApi : httpApi;
