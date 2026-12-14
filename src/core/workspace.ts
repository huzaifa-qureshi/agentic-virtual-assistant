import {
  PRIORITIES,
  PROJECT_STATUSES,
  TASK_STATUSES,
  type ActiveTimer,
  type Board,
  type BoardItem,
  type BoardScreen,
  type Codebase,
  type DailyPlan,
  type DocInfo,
  type Priority,
  type Project,
  type ProjectLink,
  type Space,
  type Task,
  type TaskInput,
  type TaskPatch,
  type TaskStatus,
  type TimeEntry,
  type WorkspaceSettings,
} from './types';
import { parseMd, shortId, slugify, stringifyMd } from './fsutil';
import { baseName, joinPath, NotFoundError, type Storage } from './storage';
import { ASSETS_DIR, BOARD_DIR, BOARD_FILE, BOARD_MD, boardMarkdown, emptyBoard, isSafeBoardFile, itemScreen, MAIN_SCREEN, MAX_ASSET_BYTES, normalizeBoard, normalizeScreens, safeAssetName } from './board';
import { isDateKey, nowIso, resolveDate, toDateKey } from './dates';
import { buildDailyPlan } from './daily';
import { AGENTS_MD, README_MD } from './templates';

export const WORKSPACE_VERSION = 1;

export const PROJECT_COLORS = ['#4F8EF7', '#F2994A', '#3DBE7A', '#F2C94C', '#2EC4B6', '#B67DF2', '#EB5757', '#E36DA6'];

export interface WorkspaceInfo {
  name: string;
  path: string;
  version: number;
  createdAt: string;
}

export interface TaskFilter {
  projectId?: string;
  status?: TaskStatus | TaskStatus[];
  plannedDate?: string;
  includeDone?: boolean;
  search?: string;
}

/** Task ids are a project key and a number, e.g. NOR-12. */
const TASK_ID = /^[A-Za-z0-9]+-\d+$/;

/** A single folder name: no separators, no "..", nothing hidden. Project folders are looked up by name. */
function isSafeFolderName(name: string): boolean {
  return !!name && !name.startsWith('.') && !/[\\/:*?"<>|\x00-\x1f]/.test(name);
}

const DEFAULT_SETTINGS: WorkspaceSettings = { themeMode: 'dark', accent: '#7C8CF8' };

export class Workspace {
  readonly fs: Storage;
  private cache = new Map<string, { mtime: number; size: number; value: unknown }>();

  constructor(storage: Storage) {
    this.fs = storage;
  }

  /** Where the workspace lives: an absolute path on Node, the folder name in the browser. */
  get root() {
    return this.fs.label;
  }

  // ---------- layout (paths relative to the workspace root) ----------
  private readonly vaDir = '.va';
  private readonly projectsDir = 'projects';
  private readonly timeDir = 'time';
  private projectDir(id: string) {
    return joinPath(this.projectsDir, id);
  }
  private projectFile(id: string) {
    return joinPath(this.projectDir(id), 'project.md');
  }
  private tasksDir(projectId: string) {
    return joinPath(this.projectDir(projectId), 'tasks');
  }
  private docsDir(projectId: string) {
    return joinPath(this.projectDir(projectId), 'docs');
  }
  private lock<T>(fn: () => Promise<T>) {
    return this.fs.withLock(fn);
  }
  private async exists(p: string) {
    return (await this.fs.stat(p)) !== null;
  }

  /** Read and parse a file, reusing the parsed result while the file is unchanged. */
  private async readCached<T>(file: string, parse: (text: string) => T): Promise<T> {
    const st = await this.fs.stat(file);
    if (!st) return parse(await this.fs.readText(file)); // throws NotFound
    const hit = this.cache.get(file);
    if (hit && hit.mtime === st.mtimeMs && hit.size === st.size) return hit.value as T;
    const value = parse(await this.fs.readText(file));
    this.cache.set(file, { mtime: st.mtimeMs, size: st.size, value });
    return value;
  }

  static async isWorkspace(storage: Storage): Promise<boolean> {
    return (await storage.stat('.va/workspace.json')) !== null;
  }

  /** Create the folder structure (idempotent; never overwrites user data). */
  static async init(storage: Storage, name?: string): Promise<Workspace> {
    const ws = new Workspace(storage);
    await storage.mkdirp(ws.vaDir);
    await storage.mkdirp(ws.projectsDir);
    await storage.mkdirp(ws.timeDir);
    const metaFile = joinPath(ws.vaDir, 'workspace.json');
    if (!(await ws.exists(metaFile))) {
      const info = {
        name: name?.trim() || baseName(storage.label) || 'Workspace',
        version: WORKSPACE_VERSION,
        createdAt: nowIso(),
      };
      await storage.writeAtomic(metaFile, JSON.stringify(info, null, 2));
    }
    for (const [file, content] of [
      ['README.md', README_MD],
      ['AGENTS.md', AGENTS_MD],
      ['CLAUDE.md', '@AGENTS.md\n'],
    ] as const) {
      if (!(await ws.exists(file))) await storage.writeAtomic(file, content);
    }
    const settingsFile = joinPath(ws.vaDir, 'settings.json');
    if (!(await ws.exists(settingsFile))) await storage.writeAtomic(settingsFile, JSON.stringify(DEFAULT_SETTINGS, null, 2));
    return ws;
  }

  async info(): Promise<WorkspaceInfo> {
    const meta = JSON.parse(await this.fs.readText(joinPath(this.vaDir, 'workspace.json')));
    return { name: meta.name, version: meta.version, createdAt: meta.createdAt, path: this.root };
  }

  async getSettings(): Promise<WorkspaceSettings> {
    try {
      const s = JSON.parse(await this.fs.readText(joinPath(this.vaDir, 'settings.json')));
      return { ...DEFAULT_SETTINGS, ...s };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  async saveSettings(patch: Partial<WorkspaceSettings>): Promise<WorkspaceSettings> {
    const next = { ...(await this.getSettings()), ...patch };
    await this.fs.writeAtomic(joinPath(this.vaDir, 'settings.json'), JSON.stringify(next, null, 2));
    return next;
  }

  // ---------- projects ----------
  async listProjects(): Promise<Project[]> {
    const out: Project[] = [];
    for (const ent of await this.fs.list(this.projectsDir)) {
      if (ent.kind !== 'dir' || ent.name.startsWith('.')) continue;
      const p = await this.readProject(ent.name);
      if (p) out.push(p);
    }
    return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  private async readProject(id: string): Promise<Project | null> {
    if (!isSafeFolderName(id)) return null; // a name like "../x" must never become a path
    const file = this.projectFile(id);
    try {
      return await this.readCached(file, (text) => normalizeProject(id, parseMd(text)));
    } catch (err: any) {
      if (err?.code === 'ENOENT') return null;
      return null; // unreadable file: skip rather than crash the whole list
    }
  }

  /** Find a project by id, key or name (case-insensitive). */
  async getProject(ref: string): Promise<Project | null> {
    if (!ref) return null;
    const direct = await this.readProject(ref);
    if (direct) return direct;
    const q = ref.trim().toLowerCase();
    const all = await this.listProjects();
    return (
      all.find((p) => p.id === q || p.key.toLowerCase() === q || p.name.toLowerCase() === q) ??
      all.find((p) => p.id === slugify(q)) ??
      null
    );
  }

  async requireProject(ref: string): Promise<Project> {
    const p = await this.getProject(ref);
    if (!p) {
      const names = (await this.listProjects()).map((x) => `${x.name} (${x.id})`).join(', ');
      throw new Error(`No project matches "${ref}". Known projects: ${names || 'none yet'}.`);
    }
    return p;
  }

  /**
   * Rank projects against a free-text query and/or a working directory.
   * A cwd inside a project's codebase or linked folder is the strongest signal.
   */
  async findProjects(query?: string, cwd?: string): Promise<Array<{ project: Project; score: number; reason: string }>> {
    const all = await this.listProjects();
    const q = (query ?? '').trim().toLowerCase();
    const normCwd = cwd ? normPath(cwd) : '';
    const results: Array<{ project: Project; score: number; reason: string }> = [];
    for (const p of all) {
      let score = 0;
      let reason = '';
      if (normCwd) {
        const roots = [...p.codebases.map((c) => c.path), ...p.links.filter((l) => l.kind !== 'url').map((l) => l.target)].filter(Boolean);
        for (const r of roots) {
          const nr = normPath(r);
          if (normCwd === nr || normCwd.startsWith(nr + '/')) {
            score = Math.max(score, 100);
            reason = `working directory is inside ${r}`;
          }
        }
      }
      if (q) {
        const name = p.name.toLowerCase();
        if (name === q || p.id === q || p.key.toLowerCase() === q) {
          score = Math.max(score, 90);
          reason ||= 'exact name';
        } else if (name.includes(q) || p.id.includes(slugify(q))) {
          score = Math.max(score, 70);
          reason ||= 'name contains query';
        } else if (q.includes(name)) {
          score = Math.max(score, 60);
          reason ||= 'query mentions project name';
        } else {
          const words = q.split(/\W+/).filter((w) => w.length > 2);
          const hits = words.filter((w) => name.includes(w) || p.summary.toLowerCase().includes(w)).length;
          if (hits) {
            score = Math.max(score, 20 + hits * 10);
            reason ||= 'partial match';
          }
        }
      }
      if (score > 0 || (!q && !normCwd)) results.push({ project: p, score, reason });
    }
    return results.sort((a, b) => b.score - a.score);
  }

  async createProject(input: {
    name: string;
    summary?: string;
    notes?: string;
    color?: string;
    codebasePath?: string | null;
    /** Several code folders: paths, or { label, path }. */
    codebases?: Array<string | Partial<Codebase>>;
    /** Space id or name; a name that doesn't exist yet creates the space. */
    space?: string | null;
    spaceId?: string | null;
    links?: ProjectLink[];
    key?: string;
  }): Promise<Project> {
    const name = input.name?.trim();
    if (!name) throw new Error('Project name is required.');
    return this.lock(async () => {
      const existing = await this.listProjects();
      const spaceRef = input.spaceId ?? input.space;
      const spaceId = spaceRef ? (await this.resolveSpace(spaceRef, true))!.id : null;
      const codebases = normalizeCodebases(input.codebases ?? (input.codebasePath ? [input.codebasePath] : []));
      let id = slugify(name);
      for (let i = 2; existing.some((p) => p.id === id); i++) id = `${slugify(name)}-${i}`;
      const key = uniqueKey(input.key || makeKey(name), existing.map((p) => p.key));
      const now = nowIso();
      const project: Project = {
        id,
        key,
        name,
        summary: input.summary?.trim() ?? '',
        notes: input.notes ?? '',
        color: input.color || PROJECT_COLORS[existing.length % PROJECT_COLORS.length],
        status: 'active',
        codebases,
        codebasePath: codebases[0]?.path ?? null,
        spaceId,
        links: (input.links ?? []).map(normalizeLink).filter(Boolean) as ProjectLink[],
        claudeSessionId: null,
        canvas: {},
        nextTaskNumber: 1,
        createdAt: now,
        updatedAt: now,
      };
      await this.fs.mkdirp(this.tasksDir(id));
      await this.fs.mkdirp(this.docsDir(id));
      await this.writeProject(project);
      return project;
    });
  }

  async updateProject(ref: string, patch: Partial<Omit<Project, 'id' | 'createdAt'>>): Promise<Project> {
    return this.lock(async () => {
      const cur = await this.requireProject(ref);
      const next: Project = { ...cur };
      if (patch.name !== undefined) next.name = String(patch.name).trim() || cur.name;
      if (patch.summary !== undefined) next.summary = String(patch.summary);
      if (patch.notes !== undefined) next.notes = String(patch.notes);
      if (patch.color !== undefined) next.color = String(patch.color);
      if (patch.status !== undefined && PROJECT_STATUSES.includes(patch.status)) next.status = patch.status;
      if (patch.codebases !== undefined) {
        next.codebases = normalizeCodebases(patch.codebases ?? []);
      } else if (patch.codebasePath !== undefined) {
        // Older callers set a single path: it becomes (or replaces) the first codebase.
        const p = patch.codebasePath ? String(patch.codebasePath).trim() : '';
        next.codebases = p ? normalizeCodebases([{ ...(cur.codebases[0] ?? {}), path: p, label: '' }, ...cur.codebases.slice(1)]) : cur.codebases.slice(1);
      }
      next.codebasePath = next.codebases[0]?.path ?? null;
      if (patch.spaceId !== undefined) next.spaceId = patch.spaceId ? (await this.resolveSpace(patch.spaceId, false))?.id ?? null : null;
      if (patch.links !== undefined) next.links = (patch.links ?? []).map(normalizeLink).filter(Boolean) as ProjectLink[];
      if (patch.claudeSessionId !== undefined) next.claudeSessionId = patch.claudeSessionId || null;
      if (patch.canvas !== undefined) next.canvas = { ...cur.canvas, ...patch.canvas };
      if (patch.key !== undefined && patch.key) next.key = String(patch.key).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || cur.key;
      next.updatedAt = nowIso();
      await this.writeProject(next);
      return next;
    });
  }

  private async writeProject(p: Project) {
    const { notes, id: _id, ...data } = p;
    await this.fs.writeAtomic(this.projectFile(p.id), stringifyMd({ id: p.id, ...data }, notes));
  }

  /**
   * Deletes a project: its folder (project.md, tasks, docs) moves to .va/trash/projects, so it
   * can be recovered by hand. A timer running on it is stopped first; logged time stays in the timesheets.
   */
  async deleteProject(ref: string): Promise<{ id: string; tasks: number }> {
    const project = await this.requireProject(ref);
    const timer = await this.getTimer();
    if (timer?.projectId === project.id) await this.stopTimer('app');
    return this.lock(async () => {
      const from = this.projectDir(project.id);
      const to = joinPath(this.vaDir, 'trash', 'projects', `${project.id}.${Date.now()}`);
      let tasks = 0;
      const move = async (dir: string) => {
        for (const ent of await this.fs.list(dir)) {
          const rel = joinPath(dir, ent.name);
          if (ent.kind === 'dir') await move(rel);
          else {
            if (dir === this.tasksDir(project.id) && ent.name.endsWith('.md')) tasks++;
            await this.fs.rename(rel, joinPath(to, rel.slice(from.length + 1)));
          }
        }
      };
      await move(from);
      await this.fs.removeDir(from);
      return { id: project.id, tasks };
    });
  }

  // ---------- spaces ----------
  private readonly spacesFile = '.va/spaces.json';

  async listSpaces(): Promise<Space[]> {
    try {
      const raw = JSON.parse(await this.fs.readText(this.spacesFile));
      return (Array.isArray(raw) ? raw : [])
        .filter((x) => x && typeof x.id === 'string' && typeof x.name === 'string')
        .map((x, i) => ({ id: x.id, name: x.name, color: typeof x.color === 'string' ? x.color : PROJECT_COLORS[i % PROJECT_COLORS.length] }));
    } catch {
      return [];
    }
  }

  private async writeSpaces(spaces: Space[]) {
    await this.fs.writeAtomic(this.spacesFile, JSON.stringify(spaces, null, 2));
  }

  /** Find a space by id or name (case-insensitive); with create, a new name makes a new space. Call inside the lock. */
  private async resolveSpace(ref: string, create: boolean): Promise<Space | null> {
    const spaces = await this.listSpaces();
    const q = ref.trim().toLowerCase();
    const hit = spaces.find((x) => x.id === ref || x.name.toLowerCase() === q);
    if (hit || !create || !q) return hit ?? null;
    const space = newSpace(ref.trim(), spaces);
    await this.writeSpaces([...spaces, space]);
    return space;
  }

  async createSpace(name: string, color?: string): Promise<Space> {
    const n = name?.trim();
    if (!n) throw new Error('Space name is required.');
    return this.lock(async () => {
      const spaces = await this.listSpaces();
      const dup = spaces.find((x) => x.name.toLowerCase() === n.toLowerCase());
      if (dup) return dup;
      const space = newSpace(n, spaces, color);
      await this.writeSpaces([...spaces, space]);
      return space;
    });
  }

  async updateSpace(id: string, patch: Partial<Omit<Space, 'id'>>): Promise<Space> {
    return this.lock(async () => {
      const spaces = await this.listSpaces();
      const i = spaces.findIndex((x) => x.id === id);
      if (i < 0) throw new Error('Space not found.');
      const next = { ...spaces[i], ...(patch.name?.trim() ? { name: patch.name.trim() } : {}), ...(patch.color ? { color: patch.color } : {}) };
      spaces[i] = next;
      await this.writeSpaces(spaces);
      return next;
    });
  }

  // ---------- board (projects/<id>/board) ----------
  private boardPath(projectId: string, file = '') {
    return joinPath(this.projectDir(projectId), BOARD_DIR, file);
  }

  /** Path of a board file relative to the workspace root, e.g. projects/northwind/board/assets/shot.png. */
  boardFilePath(projectId: string, file: string) {
    if (!isSafeBoardFile(file)) throw new Error('Invalid board file.');
    return this.boardPath(projectId, file);
  }

  async getBoard(ref: string): Promise<Board> {
    return this.readBoard(await this.requireProject(ref));
  }

  private async readBoard(p: Project): Promise<Board> {
    let text: string;
    try {
      text = await this.fs.readText(this.boardPath(p.id, BOARD_FILE));
    } catch (err) {
      if (err instanceof NotFoundError || (err as any)?.code === 'ENOENT') return emptyBoard({}); // card sizes changed with the board, so the old canvas layout starts fresh
      throw err;
    }
    // A board that doesn't parse is never overwritten: better to stop than lose someone's pins.
    return normalizeBoard(JSON.parse(text), {});
  }

  private async writeBoard(p: Project, board: Board): Promise<Board> {
    board.updatedAt = nowIso();
    await this.fs.writeAtomic(this.boardPath(p.id, BOARD_FILE), JSON.stringify(board, null, 2));
    await this.fs.writeAtomic(this.boardPath(p.id, BOARD_MD), boardMarkdown(board, { projectName: p.name, assetPath: (f) => f }));
    return board;
  }

  /** Pin items on the board. Files of items that were deleted earlier are brought back from the trash (undo). */
  async addBoardItems(ref: string, items: Array<Partial<BoardItem> & { type: BoardItem['type'] }>, createdBy = 'user'): Promise<{ board: Board; added: BoardItem[] }> {
    const p = await this.requireProject(ref);
    return this.lock(async () => {
      const board = await this.readBoard(p);
      let z = board.items.reduce((m, i) => Math.max(m, i.z), 0);
      const added: BoardItem[] = [];
      for (const raw of items) {
        if (raw.file) {
          if (!isSafeBoardFile(raw.file)) throw new Error('Invalid board file.');
          const live = this.boardPath(p.id, raw.file);
          const trashed = joinPath(this.vaDir, 'trash', 'board', p.id, baseName(raw.file));
          if (!(await this.exists(live)) && (await this.exists(trashed))) await this.fs.rename(trashed, live);
        }
        const item: BoardItem = {
          ...raw,
          id: raw.id && !board.items.some((i) => i.id === raw.id) ? raw.id : shortId('b_'),
          type: raw.type,
          x: Math.round(raw.x ?? 0),
          y: Math.round(raw.y ?? 0),
          w: Math.round(raw.w ?? 240),
          h: Math.round(raw.h ?? 160),
          z: raw.type === 'section' ? 0 : ++z,
          createdAt: raw.createdAt ?? nowIso(),
          createdBy: raw.createdBy ?? createdBy,
        };
        item.screen = itemScreen(item, board.screens);
        board.items.push(item);
        added.push(item);
      }
      return { board: await this.writeBoard(p, board), added };
    });
  }

  /** Move, resize or edit items, and/or move the built-in cards. */
  async patchBoard(ref: string, patch: { items?: Array<Partial<BoardItem> & { id: string }>; nodes?: Board['nodes']; screens?: BoardScreen[] }): Promise<Board> {
    const p = await this.requireProject(ref);
    return this.lock(async () => {
      const board = await this.readBoard(p);
      if (patch.screens) {
        // Adding and renaming only: a screen left out keeps existing (use deleteBoardScreen to remove one).
        const next = normalizeScreens(patch.screens);
        const kept = board.screens.filter((s) => !next.some((n) => n.id === s.id));
        board.screens = normalizeScreens([...next, ...kept]);
      }
      for (const ch of patch.items ?? []) {
        const it = board.items.find((i) => i.id === ch.id);
        if (!it) continue;
        for (const k of ['x', 'y', 'w', 'h', 'z'] as const) if (typeof ch[k] === 'number' && Number.isFinite(ch[k])) it[k] = Math.round(ch[k]!);
        for (const k of ['color', 'text', 'url', 'name', 'meta'] as const) if (ch[k] !== undefined) (it as any)[k] = ch[k];
        if (typeof ch.screen === 'string') it.screen = itemScreen({ ...it, screen: ch.screen }, board.screens);
      }
      if (patch.nodes) board.nodes = { ...board.nodes, ...patch.nodes };
      return this.writeBoard(p, board);
    });
  }

  /** Remove a screen and everything on it (files go to the trash like removed items). The main screen stays. */
  async deleteBoardScreen(ref: string, screenId: string): Promise<Board> {
    if (screenId === MAIN_SCREEN) throw new Error('The Project screen holds the project cards and cannot be deleted.');
    const p = await this.requireProject(ref);
    const board = await this.getBoard(p.id);
    if (!board.screens.some((s) => s.id === screenId)) return board;
    const ids = board.items.filter((i) => itemScreen(i, board.screens) === screenId).map((i) => i.id);
    if (ids.length) await this.removeBoardItems(p.id, ids);
    return this.lock(async () => {
      const b = await this.readBoard(p);
      b.screens = b.screens.filter((s) => s.id !== screenId);
      return this.writeBoard(p, b);
    });
  }

  /** Remove items; their files move to .va/trash/board/<project> (adding the item back restores them). */
  async removeBoardItems(ref: string, ids: string[]): Promise<Board> {
    const p = await this.requireProject(ref);
    return this.lock(async () => {
      const board = await this.readBoard(p);
      const gone = board.items.filter((i) => ids.includes(i.id));
      board.items = board.items.filter((i) => !ids.includes(i.id));
      for (const it of gone) {
        if (!it.file || board.items.some((i) => i.file === it.file)) continue;
        const from = this.boardPath(p.id, it.file);
        if (await this.exists(from)) await this.fs.rename(from, joinPath(this.vaDir, 'trash', 'board', p.id, baseName(it.file)));
      }
      return this.writeBoard(p, board);
    });
  }

  /** Store a pasted or dropped file in the board's assets folder. Returns its board-relative path. */
  async saveBoardAsset(ref: string, name: string, data: Uint8Array): Promise<{ file: string; name: string; size: number }> {
    if (data.byteLength > MAX_ASSET_BYTES) throw new Error('Files up to 100 MB can go on the board.');
    const p = await this.requireProject(ref);
    return this.lock(async () => {
      const dir = this.boardPath(p.id, ASSETS_DIR);
      const taken = new Set((await this.fs.list(dir)).map((e) => e.name.toLowerCase()));
      const fileName = safeAssetName(name, taken);
      const file = `${ASSETS_DIR}/${fileName}`;
      await this.fs.writeBytes(this.boardPath(p.id, file), data);
      return { file, name: fileName, size: data.byteLength };
    });
  }

  async readBoardAsset(ref: string, file: string): Promise<Uint8Array> {
    const p = await this.requireProject(ref);
    return this.fs.readBytes(this.boardFilePath(p.id, file));
  }

  /** Removes the space; its projects stay, just without a space. */
  async deleteSpace(id: string): Promise<void> {
    await this.lock(async () => {
      await this.writeSpaces((await this.listSpaces()).filter((x) => x.id !== id));
      for (const p of await this.listProjects()) if (p.spaceId === id) await this.writeProject({ ...p, spaceId: null, updatedAt: nowIso() });
    });
  }

  // ---------- tasks ----------
  async listTasks(filter: TaskFilter = {}): Promise<Task[]> {
    const projects = filter.projectId ? [await this.requireProject(filter.projectId)] : await this.listProjects();
    const statuses = filter.status ? (Array.isArray(filter.status) ? filter.status : [filter.status]) : null;
    const search = filter.search?.trim().toLowerCase();
    const out: Task[] = [];
    for (const p of projects) {
      for (const ent of await this.fs.list(this.tasksDir(p.id))) {
        if (ent.kind !== 'file' || !ent.name.endsWith('.md')) continue;
        const t = await this.readTaskFile(joinPath(this.tasksDir(p.id), ent.name), p.id);
        if (!t) continue;
        if (statuses && !statuses.includes(t.status)) continue;
        if (filter.includeDone === false && t.status === 'done') continue;
        if (filter.plannedDate && t.plannedDate !== filter.plannedDate) continue;
        if (search && !`${t.id} ${t.title} ${t.description} ${t.tags.join(' ')}`.toLowerCase().includes(search)) continue;
        out.push(t);
      }
    }
    return out.sort((a, b) => a.order - b.order);
  }

  private async readTaskFile(file: string, projectId: string): Promise<Task | null> {
    try {
      return await this.readCached(file, (text) => normalizeTask(baseName(file, '.md'), projectId, parseMd(text)));
    } catch {
      return null;
    }
  }

  private async locateTask(id: string): Promise<{ file: string; projectId: string } | null> {
    if (!TASK_ID.test(id.trim())) return null; // task ids are KEY-N; anything else is not a file name we made
    const fileName = `${id.trim().toUpperCase()}.md`;
    for (const ent of await this.fs.list(this.projectsDir)) {
      if (ent.kind !== 'dir') continue;
      const file = joinPath(this.tasksDir(ent.name), fileName);
      if (await this.exists(file)) return { file, projectId: ent.name };
    }
    return null;
  }

  async getTask(id: string): Promise<Task | null> {
    const loc = await this.locateTask(id);
    return loc ? this.readTaskFile(loc.file, loc.projectId) : null;
  }

  async createTask(input: TaskInput, opts: { dedupe?: boolean } = {}): Promise<{ task: Task; duplicate: boolean }> {
    const title = input.title?.trim();
    if (!title) throw new Error('Task title is required.');
    return this.lock(async () => {
      const project = await this.requireProject(input.projectId);
      if (opts.dedupe) {
        const norm = normTitle(title);
        const dup = (await this.listTasks({ projectId: project.id })).find((t) => t.status !== 'done' && normTitle(t.title) === norm);
        if (dup) return { task: dup, duplicate: true };
      }
      // Find a free number even if files were added by hand.
      let n = project.nextTaskNumber;
      while (await this.exists(joinPath(this.tasksDir(project.id), `${project.key}-${n}.md`))) n++;
      const now = nowIso();
      const status = asStatus(input.status) ?? 'todo';
      const task: Task = {
        id: `${project.key}-${n}`,
        projectId: project.id,
        title,
        description: input.description ?? '',
        status,
        priority: asPriority(input.priority) ?? 'none',
        plannedDate: resolveDate(input.plannedDate ?? null),
        deadline: resolveDate(input.deadline ?? null),
        tags: (input.tags ?? []).map(String),
        order: Date.now(),
        estimateMinutes: input.estimateMinutes ?? null,
        createdBy: input.createdBy || 'user',
        createdAt: now,
        updatedAt: now,
        completedAt: status === 'done' ? now : null,
      };
      await this.writeTask(task);
      await this.writeProject({ ...project, nextTaskNumber: n + 1, updatedAt: project.updatedAt });
      return { task, duplicate: false };
    });
  }

  async updateTask(id: string, patch: TaskPatch): Promise<Task> {
    return this.lock(async () => {
      const loc = await this.locateTask(id);
      if (!loc) throw new Error(`Task ${id} not found.`);
      const cur = await this.readTaskFile(loc.file, loc.projectId);
      if (!cur) throw new Error(`Task ${id} could not be read.`);
      const next: Task = { ...cur };
      if (patch.title !== undefined) next.title = String(patch.title).trim() || cur.title;
      if (patch.description !== undefined) next.description = String(patch.description ?? '');
      if (patch.status !== undefined) {
        const s = asStatus(patch.status);
        if (!s) throw new Error(`Unknown status "${patch.status}". Use one of: ${TASK_STATUSES.join(', ')}.`);
        next.status = s;
      }
      if (patch.priority !== undefined) {
        const p = asPriority(patch.priority);
        if (!p) throw new Error(`Unknown priority "${patch.priority}". Use one of: ${PRIORITIES.join(', ')}.`);
        next.priority = p;
      }
      if (patch.plannedDate !== undefined) next.plannedDate = resolveDate(patch.plannedDate);
      if (patch.deadline !== undefined) next.deadline = resolveDate(patch.deadline);
      if (patch.tags !== undefined) next.tags = (patch.tags ?? []).map(String);
      if (patch.order !== undefined && Number.isFinite(patch.order)) next.order = Number(patch.order);
      if (patch.estimateMinutes !== undefined) next.estimateMinutes = patch.estimateMinutes ?? null;
      if (next.status === 'done' && cur.status !== 'done') next.completedAt = nowIso();
      if (next.status !== 'done') next.completedAt = null;
      next.updatedAt = nowIso();

      if (patch.projectId !== undefined && patch.projectId !== cur.projectId) {
        const target = await this.requireProject(patch.projectId);
        next.projectId = target.id;
        await this.writeTask(next);
        await this.fs.remove(loc.file);
      } else {
        await this.writeTask(next);
      }
      return next;
    });
  }

  /** Moves the task file to .va/trash (recoverable). */
  async deleteTask(id: string): Promise<void> {
    await this.lock(async () => {
      const loc = await this.locateTask(id);
      if (!loc) throw new Error(`Task ${id} not found.`);
      await this.fs.rename(loc.file, joinPath(this.vaDir, 'trash', 'tasks', `${baseName(loc.file, '.md')}.${Date.now()}.md`));
    });
  }

  private async writeTask(t: Task) {
    const { description, projectId: _p, ...data } = t;
    await this.fs.writeAtomic(joinPath(this.tasksDir(t.projectId), `${t.id}.md`), stringifyMd(data, description));
  }

  async dailyPlan(date?: string): Promise<DailyPlan> {
    const d = resolveDate(date ?? 'today') ?? toDateKey();
    return buildDailyPlan(await this.listTasks(), d);
  }

  // ---------- docs ----------
  async listDocs(projectRef: string): Promise<DocInfo[]> {
    const p = await this.requireProject(projectRef);
    const out: DocInfo[] = [];
    for (const ent of await this.fs.list(this.docsDir(p.id))) {
      if (ent.kind !== 'file' || !/\.(md|txt)$/i.test(ent.name)) continue;
      const file = joinPath(this.docsDir(p.id), ent.name);
      const st = await this.fs.stat(file);
      if (!st) continue;
      const head = (await this.fs.readText(file)).slice(0, 2000);
      const h1 = head.match(/^#\s+(.+)$/m)?.[1]?.trim();
      out.push({ name: ent.name, title: h1 || ent.name.replace(/\.(md|txt)$/i, ''), size: st.size, updatedAt: new Date(st.mtimeMs).toISOString() });
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async readDoc(projectRef: string, name: string): Promise<string> {
    const p = await this.requireProject(projectRef);
    return this.fs.readText(joinPath(this.docsDir(p.id), safeDocName(name)));
  }

  async writeDoc(projectRef: string, name: string, content: string): Promise<DocInfo> {
    const p = await this.requireProject(projectRef);
    const file = safeDocName(name);
    await this.fs.writeAtomic(joinPath(this.docsDir(p.id), file), content);
    return (await this.listDocs(p.id)).find((d) => d.name === file)!;
  }

  async deleteDoc(projectRef: string, name: string): Promise<void> {
    const p = await this.requireProject(projectRef);
    const file = safeDocName(name);
    await this.fs.rename(joinPath(this.docsDir(p.id), file), joinPath(this.vaDir, 'trash', 'docs', p.id, `${Date.now()}-${file}`));
  }

  // ---------- time ----------
  private monthFile(iso: string) {
    const d = new Date(iso);
    return joinPath(this.timeDir, `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}.jsonl`);
  }

  /** Entries whose start falls on a local date in [from, to] (inclusive). */
  async listEntries(from?: string, to?: string): Promise<TimeEntry[]> {
    const out: TimeEntry[] = [];
    for (const ent of await this.fs.list(this.timeDir)) {
      const m = ent.name.match(/^(\d{4})-(\d{2})\.jsonl$/);
      if (!m) continue;
      const monthStart = `${m[1]}-${m[2]}-01`;
      const monthEnd = `${m[1]}-${m[2]}-31`;
      if (from && monthEnd < from) continue;
      if (to && monthStart > to) continue;
      const entries = await this.readCached(joinPath(this.timeDir, ent.name), parseJsonl);
      for (const e of entries) {
        const day = toDateKey(new Date(e.start));
        if (from && day < from) continue;
        if (to && day > to) continue;
        out.push(e);
      }
    }
    return out.sort((a, b) => a.start.localeCompare(b.start));
  }

  async addEntry(input: Omit<TimeEntry, 'id' | 'note' | 'source' | 'taskId'> & Partial<TimeEntry>): Promise<TimeEntry> {
    const project = await this.requireProject(input.projectId);
    const start = new Date(input.start);
    const end = new Date(input.end);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) throw new Error('A time entry needs a start before its end.');
    const entry: TimeEntry = {
      id: shortId('e_'),
      projectId: project.id,
      taskId: input.taskId || null,
      start: start.toISOString(),
      end: end.toISOString(),
      note: input.note ?? '',
      source: input.source ?? 'manual',
    };
    await this.lock(async () => {
      await this.fs.append(this.monthFile(entry.start), JSON.stringify(entry) + '\n');
    });
    return entry;
  }

  async deleteEntry(id: string): Promise<void> {
    await this.lock(async () => {
      for (const ent of await this.fs.list(this.timeDir)) {
        if (!ent.name.endsWith('.jsonl')) continue;
        const file = joinPath(this.timeDir, ent.name);
        const entries = parseJsonl(await this.fs.readText(file));
        if (!entries.some((e) => e.id === id)) continue;
        await this.fs.writeAtomic(file, entries.filter((e) => e.id !== id).map((e) => JSON.stringify(e)).join('\n') + '\n');
        return;
      }
      throw new Error(`Time entry ${id} not found.`);
    });
  }

  private get timerFile() {
    return joinPath(this.timeDir, 'active.json');
  }

  async getTimer(): Promise<ActiveTimer | null> {
    try {
      return JSON.parse(await this.fs.readText(this.timerFile)) as ActiveTimer;
    } catch {
      return null;
    }
  }

  /** Starts a timer; any running timer is stopped and saved first. */
  async startTimer(input: { projectId: string; taskId?: string | null; note?: string; source?: string }): Promise<ActiveTimer> {
    const project = await this.requireProject(input.projectId);
    let taskId: string | null = null;
    if (input.taskId) {
      const t = await this.getTask(input.taskId);
      if (!t) throw new Error(`Task ${input.taskId} not found.`);
      taskId = t.id;
    }
    await this.stopTimer(input.source);
    const now = nowIso();
    const timer: ActiveTimer = { projectId: project.id, taskId, note: input.note ?? '', running: true, segmentStart: now, accumulatedMs: 0, startedAt: now };
    await this.fs.writeAtomic(this.timerFile, JSON.stringify(timer, null, 2));
    return timer;
  }

  async pauseTimer(source = 'timer'): Promise<ActiveTimer | null> {
    const t = await this.getTimer();
    if (!t || !t.running || !t.segmentStart) return t;
    const now = new Date();
    await this.saveSegment(t, now, source);
    const next: ActiveTimer = { ...t, running: false, segmentStart: null, accumulatedMs: t.accumulatedMs + (now.getTime() - new Date(t.segmentStart).getTime()) };
    await this.fs.writeAtomic(this.timerFile, JSON.stringify(next, null, 2));
    return next;
  }

  async resumeTimer(): Promise<ActiveTimer | null> {
    const t = await this.getTimer();
    if (!t || t.running) return t;
    const next: ActiveTimer = { ...t, running: true, segmentStart: nowIso() };
    await this.fs.writeAtomic(this.timerFile, JSON.stringify(next, null, 2));
    return next;
  }

  async stopTimer(source = 'timer'): Promise<{ totalMs: number; timer: ActiveTimer } | null> {
    const t = await this.getTimer();
    if (!t) return null;
    let total = t.accumulatedMs;
    if (t.running && t.segmentStart) {
      const now = new Date();
      await this.saveSegment(t, now, source);
      total += now.getTime() - new Date(t.segmentStart).getTime();
    }
    await this.fs.remove(this.timerFile);
    return { totalMs: total, timer: t };
  }

  private async saveSegment(t: ActiveTimer, end: Date, source: string) {
    if (!t.segmentStart) return;
    if (end.getTime() - new Date(t.segmentStart).getTime() < 1000) return;
    try {
      await this.addEntry({ projectId: t.projectId, taskId: t.taskId, start: t.segmentStart, end: end.toISOString(), note: t.note, source });
    } catch {
      // Project was removed while the timer ran: nothing sensible to attach the time to.
    }
  }
}

// ---------- normalization ----------

function normalizeProject(id: string, doc: { data: any; body: string }): Project {
  const d = doc.data ?? {};
  return {
    id,
    // The key becomes part of task file names, so only letters and digits survive, even from a hand-edited file.
    key: (typeof d.key === 'string' && d.key.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)) || makeKey(d.name ?? id),
    name: typeof d.name === 'string' && d.name ? d.name : id,
    summary: typeof d.summary === 'string' ? d.summary : '',
    notes: doc.body ?? '',
    color: typeof d.color === 'string' ? d.color : PROJECT_COLORS[0],
    status: PROJECT_STATUSES.includes(d.status) ? d.status : 'active',
    ...(() => {
      const codebases = normalizeCodebases(Array.isArray(d.codebases) ? d.codebases : typeof d.codebasePath === 'string' && d.codebasePath ? [d.codebasePath] : []);
      return { codebases, codebasePath: codebases[0]?.path ?? null };
    })(),
    spaceId: typeof d.spaceId === 'string' && d.spaceId ? d.spaceId : null,
    links: Array.isArray(d.links) ? (d.links.map(normalizeLink).filter(Boolean) as ProjectLink[]) : [],
    claudeSessionId: typeof d.claudeSessionId === 'string' && d.claudeSessionId ? d.claudeSessionId : null,
    canvas: d.canvas && typeof d.canvas === 'object' ? d.canvas : {},
    nextTaskNumber: Number.isInteger(d.nextTaskNumber) && d.nextTaskNumber > 0 ? d.nextTaskNumber : 1,
    createdAt: str(d.createdAt) ?? new Date(0).toISOString(),
    updatedAt: str(d.updatedAt) ?? str(d.createdAt) ?? new Date(0).toISOString(),
  };
}

function normalizeTask(id: string, projectId: string, doc: { data: any; body: string }): Task {
  const d = doc.data ?? {};
  return {
    id: id.toUpperCase(),
    projectId,
    title: typeof d.title === 'string' && d.title ? d.title : id,
    description: doc.body ?? '',
    status: asStatus(d.status) ?? 'todo',
    priority: asPriority(d.priority) ?? 'none',
    plannedDate: dateField(d.plannedDate),
    deadline: dateField(d.deadline),
    tags: Array.isArray(d.tags) ? d.tags.map(String) : [],
    order: Number.isFinite(d.order) ? Number(d.order) : 0,
    estimateMinutes: Number.isFinite(d.estimateMinutes) ? Number(d.estimateMinutes) : null,
    createdBy: typeof d.createdBy === 'string' ? d.createdBy : 'user',
    createdAt: str(d.createdAt) ?? new Date(0).toISOString(),
    updatedAt: str(d.updatedAt) ?? str(d.createdAt) ?? new Date(0).toISOString(),
    completedAt: str(d.completedAt) ?? null,
  };
}

function normalizeCodebases(list: Array<string | Partial<Codebase>>): Codebase[] {
  const out: Codebase[] = [];
  for (const item of list) {
    const c = typeof item === 'string' ? { path: item } : item ?? {};
    const p = String(c.path ?? '').trim();
    if (!p || out.some((x) => normPath(x.path) === normPath(p))) continue;
    out.push({ id: String(c.id || shortId('c_')), label: String(c.label || '').trim() || baseName(p) || p, path: p });
  }
  return out;
}

function newSpace(name: string, existing: Space[], color?: string): Space {
  let id = slugify(name);
  for (let i = 2; existing.some((x) => x.id === id); i++) id = `${slugify(name)}-${i}`;
  return { id, name, color: color || PROJECT_COLORS[(existing.length + 2) % PROJECT_COLORS.length] };
}

function normalizeLink(l: any): ProjectLink | null {
  if (!l || typeof l !== 'object' || !l.target) return null;
  const target = String(l.target).trim();
  const kind = l.kind === 'url' || /^https?:\/\//i.test(target) ? 'url' : l.kind === 'file' ? 'file' : 'folder';
  return { id: String(l.id || shortId('l_')), label: String(l.label || baseName(target) || target), target, kind };
}

function str(v: unknown): string | undefined {
  if (v instanceof Date) return v.toISOString();
  return typeof v === 'string' && v ? v : undefined;
}

function dateField(v: unknown): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10); // YAML parses bare dates as UTC
  if (isDateKey(v)) return v as string;
  if (typeof v === 'string' && v) {
    try {
      return resolveDate(v);
    } catch {
      return null;
    }
  }
  return null;
}

export function asStatus(v: unknown): TaskStatus | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase().replace(/[\s-]+/g, '_');
  const alias: Record<string, TaskStatus> = { 'to_do': 'todo', open: 'todo', doing: 'in_progress', inprogress: 'in_progress', progress: 'in_progress', wip: 'in_progress', complete: 'done', completed: 'done', finished: 'done', later: 'backlog', someday: 'backlog' };
  const r = (TASK_STATUSES as readonly string[]).includes(s) ? (s as TaskStatus) : alias[s];
  return r ?? null;
}

export function asPriority(v: unknown): Priority | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  const alias: Record<string, Priority> = { p0: 'urgent', p1: 'high', p2: 'medium', p3: 'low', critical: 'urgent', normal: 'medium', med: 'medium' };
  return (PRIORITIES as readonly string[]).includes(s) ? (s as Priority) : (alias[s] ?? null);
}

function makeKey(name: string): string {
  const words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  if (words.length >= 2) return words.slice(0, 3).map((w) => w[0]).join('');
  return (words[0] ?? 'PRJ').slice(0, 3);
}

function uniqueKey(base: string, taken: string[]): string {
  const b = base.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'PRJ';
  if (!taken.includes(b)) return b;
  for (let i = 2; ; i++) if (!taken.includes(`${b}${i}`)) return `${b}${i}`;
}

function normTitle(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function normPath(p: string) {
  return p.trim().replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '').toLowerCase();
}

function safeDocName(name: string): string {
  const base = baseName(String(name)).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim();
  if (!base || base === '.' || base === '..') throw new Error('Invalid document name.');
  return /\.(md|txt)$/i.test(base) ? base : `${base}.md`;
}

function parseJsonl(text: string): TimeEntry[] {
  const out: TimeEntry[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line);
      if (e && e.id && e.start && e.end && e.projectId) out.push({ taskId: null, note: '', source: 'manual', ...e });
    } catch {
      /* skip malformed line */
    }
  }
  return out;
}
