/**
 * The workspace store talks to files only through this interface, so the same logic runs
 * on Node (the runtime, the desktop app, the MCP server) and in Chrome (a folder the user
 * granted through the File System Access API).
 *
 * Paths are relative to the workspace root and always use "/".
 */

export interface StorageEntry {
  name: string;
  kind: 'file' | 'dir';
}

export interface StorageStat {
  mtimeMs: number;
  size: number;
}

export class NotFoundError extends Error {
  code = 'ENOENT';
  constructor(p: string) {
    super(`Not found: ${p}`);
  }
}

export interface Storage {
  /** Human-readable location: an absolute path on Node, the folder name in the browser. */
  readonly label: string;
  /** Throws NotFoundError (code ENOENT) when missing. */
  readText(p: string): Promise<string>;
  /** null when missing. */
  stat(p: string): Promise<StorageStat | null>;
  /** Replace a file so readers never see half of it; creates parent folders. */
  writeAtomic(p: string, text: string): Promise<void>;
  append(p: string, text: string): Promise<void>;
  /** Binary files (board images, videos, documents). */
  readBytes(p: string): Promise<Uint8Array>;
  writeBytes(p: string, data: Uint8Array): Promise<void>;
  /** Entries of a folder; [] when it does not exist. */
  list(dir: string): Promise<StorageEntry[]>;
  mkdirp(dir: string): Promise<void>;
  /** Remove a file; no error when missing. */
  remove(p: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  /** Remove a folder and everything in it; no error when missing. */
  removeDir(dir: string): Promise<void>;
  /**
   * Run fn while holding the workspace write lock (.va/lock), shared with every other
   * process using the workspace: the app, MCP servers, other browser tabs.
   */
  withLock<T>(fn: () => Promise<T>): Promise<T>;
}

// ---------- tiny path helpers (no node:path, so this runs in the browser) ----------

export function joinPath(...parts: string[]): string {
  return parts
    .flatMap((p) => p.split('/'))
    .filter((s) => s && s !== '.')
    .join('/');
}

export function dirOf(p: string): string {
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
}

/** Last segment of a path written with either separator. */
export function baseName(p: string, ext?: string): string {
  const b = p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '';
  return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b;
}

export const LOCK_DIR = '.va/lock';
export const LOCK_STALE_MS = 15_000;
export const LOCK_TIMEOUT_MS = 10_000;
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
