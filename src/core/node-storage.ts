import fsp from 'node:fs/promises';
import path from 'node:path';
import { LOCK_DIR, LOCK_STALE_MS, LOCK_TIMEOUT_MS, NotFoundError, sleep, type Storage, type StorageEntry, type StorageStat } from './storage';
import { Workspace } from './workspace';

/** Write via a temp file and rename, so readers never see half a file. */
export async function writeFileAtomic(file: string, content: string): Promise<void> {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`;
  await fsp.writeFile(tmp, content, 'utf8');
  for (let i = 0; ; i++) {
    try {
      await fsp.rename(tmp, file);
      return;
    } catch (err) {
      // Windows can briefly refuse a rename while another process reads the file.
      if (i >= 8) {
        await fsp.rm(tmp, { force: true });
        throw err;
      }
      await sleep(25 * (i + 1));
    }
  }
}

export class NodeStorage implements Storage {
  readonly label: string;

  constructor(root: string) {
    this.label = path.resolve(root);
  }

  /** Absolute path of a workspace-relative path. Anything that would land outside the workspace is refused. */
  private abs(p: string) {
    const full = path.resolve(this.label, ...p.split('/').filter(Boolean));
    const rel = path.relative(this.label, full);
    if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error('That path is outside the workspace.');
    return full;
  }

  async readText(p: string): Promise<string> {
    try {
      return await fsp.readFile(this.abs(p), 'utf8');
    } catch (err: any) {
      if (err?.code === 'ENOENT') throw new NotFoundError(p);
      throw err;
    }
  }

  async stat(p: string): Promise<StorageStat | null> {
    try {
      const st = await fsp.stat(this.abs(p));
      return { mtimeMs: st.mtimeMs, size: st.size };
    } catch {
      return null;
    }
  }

  writeAtomic(p: string, text: string) {
    return writeFileAtomic(this.abs(p), text);
  }

  async readBytes(p: string): Promise<Uint8Array> {
    try {
      return new Uint8Array(await fsp.readFile(this.abs(p)));
    } catch (err: any) {
      if (err?.code === 'ENOENT') throw new NotFoundError(p);
      throw err;
    }
  }

  async writeBytes(p: string, data: Uint8Array) {
    const file = this.abs(p);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`;
    await fsp.writeFile(tmp, data);
    await fsp.rename(tmp, file);
  }

  async append(p: string, text: string) {
    await fsp.mkdir(path.dirname(this.abs(p)), { recursive: true });
    await fsp.appendFile(this.abs(p), text, 'utf8');
  }

  async list(dir: string): Promise<StorageEntry[]> {
    try {
      const ents = await fsp.readdir(this.abs(dir), { withFileTypes: true });
      return ents.filter((e) => e.isFile() || e.isDirectory()).map((e) => ({ name: e.name, kind: e.isDirectory() ? 'dir' : 'file' }));
    } catch (err: any) {
      if (err?.code === 'ENOENT') return [];
      throw err;
    }
  }

  async mkdirp(dir: string) {
    await fsp.mkdir(this.abs(dir), { recursive: true });
  }

  async remove(p: string) {
    await fsp.rm(this.abs(p), { force: true });
  }

  async removeDir(dir: string) {
    await fsp.rm(this.abs(dir), { recursive: true, force: true });
  }

  async rename(from: string, to: string) {
    await fsp.mkdir(path.dirname(this.abs(to)), { recursive: true });
    await fsp.rename(this.abs(from), this.abs(to));
  }

  /**
   * Cross-process lock using an exclusive mkdir. An owner token is written inside right away,
   * which the browser storage checks, since browsers have no exclusive create.
   */
  async withLock<T>(fn: () => Promise<T>): Promise<T> {
    const lockDir = this.abs(LOCK_DIR);
    const started = Date.now();
    for (;;) {
      try {
        await fsp.mkdir(lockDir);
        await fsp.writeFile(path.join(lockDir, 'owner'), `node-${process.pid}-${Math.random().toString(36).slice(2)}`).catch(() => {});
        break;
      } catch (err: any) {
        if (err?.code !== 'EEXIST') {
          if (err?.code === 'ENOENT') {
            await fsp.mkdir(path.dirname(lockDir), { recursive: true });
            continue;
          }
          throw err;
        }
        try {
          const st = await fsp.stat(lockDir);
          if (Date.now() - st.mtimeMs > LOCK_STALE_MS) {
            await fsp.rm(lockDir, { recursive: true, force: true });
            continue;
          }
        } catch {
          continue;
        }
        if (Date.now() - started > LOCK_TIMEOUT_MS) throw new Error('Workspace is busy (lock timeout). Try again.');
        await sleep(15 + Math.random() * 30);
      }
    }
    try {
      return await fn();
    } finally {
      await fsp.rm(lockDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

/** A workspace on this machine's disk. */
export function openWorkspace(root: string): Workspace {
  return new Workspace(new NodeStorage(root));
}

export function isWorkspaceDir(root: string): Promise<boolean> {
  return Workspace.isWorkspace(new NodeStorage(root));
}

export function initWorkspace(root: string, name?: string): Promise<Workspace> {
  return Workspace.init(new NodeStorage(root), name);
}
