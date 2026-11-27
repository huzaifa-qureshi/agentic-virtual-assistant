import { LOCK_STALE_MS, LOCK_TIMEOUT_MS, NotFoundError, sleep, type Storage, type StorageEntry, type StorageStat } from '../../../src/core/storage';

/**
 * Storage over a folder the user granted with the File System Access API (Chrome, Edge).
 * Writes go through createWritable(), which Chrome stages in a swap file and swaps in on
 * close, so other readers (the MCP server, the editor) never see half a file.
 */
export class FsaStorage implements Storage {
  readonly label: string;

  constructor(readonly root: FileSystemDirectoryHandle) {
    this.label = root.name;
  }

  private segs(p: string) {
    return p.split('/').filter(Boolean);
  }

  private async dir(p: string, create = false): Promise<FileSystemDirectoryHandle> {
    let d = this.root;
    for (const seg of this.segs(p)) {
      try {
        d = await d.getDirectoryHandle(seg, { create });
      } catch (err) {
        throw isMissing(err) ? new NotFoundError(p) : err;
      }
    }
    return d;
  }

  private async file(p: string, create = false): Promise<FileSystemFileHandle> {
    const segs = this.segs(p);
    const name = segs.pop();
    if (!name) throw new NotFoundError(p);
    const parent = await this.dir(segs.join('/'), create);
    try {
      return await parent.getFileHandle(name, { create });
    } catch (err) {
      throw isMissing(err) ? new NotFoundError(p) : err;
    }
  }

  async readText(p: string): Promise<string> {
    return (await (await this.file(p)).getFile()).text();
  }

  async stat(p: string): Promise<StorageStat | null> {
    try {
      const f = await (await this.file(p)).getFile();
      return { mtimeMs: f.lastModified, size: f.size };
    } catch (err) {
      if (err instanceof NotFoundError || isMissing(err) || isTypeMismatch(err)) return null;
      throw err;
    }
  }

  async writeAtomic(p: string, text: string): Promise<void> {
    const fh = await this.file(p, true);
    const w = await fh.createWritable();
    try {
      await w.write(text);
      await w.close();
    } catch (err) {
      await w.abort().catch(() => {});
      throw err;
    }
  }

  async readBytes(p: string): Promise<Uint8Array> {
    return new Uint8Array(await (await (await this.file(p)).getFile()).arrayBuffer());
  }

  /** The File itself, for showing images and videos through object URLs. */
  async getFile(p: string): Promise<File> {
    return (await this.file(p)).getFile();
  }

  async writeBytes(p: string, data: Uint8Array | Blob): Promise<void> {
    const fh = await this.file(p, true);
    const w = await fh.createWritable();
    try {
      await w.write(data as any);
      await w.close();
    } catch (err) {
      await w.abort().catch(() => {});
      throw err;
    }
  }

  async append(p: string, text: string): Promise<void> {
    const fh = await this.file(p, true);
    const size = (await fh.getFile()).size;
    const w = await fh.createWritable({ keepExistingData: true });
    try {
      await w.seek(size);
      await w.write(text);
      await w.close();
    } catch (err) {
      await w.abort().catch(() => {});
      throw err;
    }
  }

  async list(p: string): Promise<StorageEntry[]> {
    let d: FileSystemDirectoryHandle;
    try {
      d = await this.dir(p);
    } catch (err) {
      if (err instanceof NotFoundError || isTypeMismatch(err)) return [];
      throw err;
    }
    const out: StorageEntry[] = [];
    for await (const [name, h] of d.entries()) out.push({ name, kind: h.kind === 'directory' ? 'dir' : 'file' });
    return out;
  }

  async mkdirp(p: string): Promise<void> {
    await this.dir(p, true);
  }

  async remove(p: string): Promise<void> {
    const segs = this.segs(p);
    const name = segs.pop();
    if (!name) return;
    try {
      await (await this.dir(segs.join('/'))).removeEntry(name);
    } catch (err) {
      if (!(err instanceof NotFoundError) && !isMissing(err)) throw err;
    }
  }

  async removeDir(p: string): Promise<void> {
    const segs = this.segs(p);
    const name = segs.pop();
    if (!name) return;
    try {
      await (await this.dir(segs.join('/'))).removeEntry(name, { recursive: true });
    } catch (err) {
      if (!(err instanceof NotFoundError) && !isMissing(err)) throw err;
    }
  }

  /** Browsers can't move files between folders here, so a rename is a copy (any file type) plus a delete. */
  async rename(from: string, to: string): Promise<void> {
    await this.writeBytes(to, await (await this.file(from)).getFile());
    await this.remove(from);
  }

  /**
   * The same .va/lock folder protocol as the Node side. Browsers have no exclusive create, so
   * after creating the folder we write an owner token, wait briefly and read it back: if a Node
   * process (which writes its own token right after its exclusive mkdir) raced us, the token
   * changes and we back off. Tabs of this app also queue on a Web Lock first.
   */
  withLock<T>(fn: () => Promise<T>): Promise<T> {
    return navigator.locks.request(`personal-va:${this.label}`, () => this.folderLock(fn));
  }

  private async folderLock<T>(fn: () => Promise<T>): Promise<T> {
    const va = await this.dir('.va', true);
    const token = `browser-${crypto.randomUUID()}`;
    const started = Date.now();
    let seenSince = 0;
    for (;;) {
      if (Date.now() - started > LOCK_TIMEOUT_MS) throw new Error('Workspace is busy (lock timeout). Try again.');
      let held: FileSystemDirectoryHandle | null = null;
      try {
        held = await va.getDirectoryHandle('lock');
      } catch (err) {
        if (!isMissing(err)) throw err;
      }
      if (held) {
        // Someone holds it. Clear it if it is stale (owner token older than the stale limit, or no token for that long).
        const owner = await held.getFileHandle('owner').then((h) => h.getFile(), () => null);
        seenSince ||= Date.now();
        const age = owner ? Date.now() - owner.lastModified : Date.now() - seenSince;
        if (age > LOCK_STALE_MS) {
          await va.removeEntry('lock', { recursive: true }).catch(() => {});
          seenSince = 0;
          continue;
        }
        await sleep(15 + Math.random() * 30);
        continue;
      }
      seenSince = 0;
      const lock = await va.getDirectoryHandle('lock', { create: true });
      const existing = await lock.getFileHandle('owner').catch(() => null);
      if (existing) {
        await sleep(15 + Math.random() * 30);
        continue;
      }
      const ownerHandle = await lock.getFileHandle('owner', { create: true });
      const w = await ownerHandle.createWritable();
      await w.write(token);
      await w.close();
      await sleep(30);
      const check = await ownerHandle
        .getFile()
        .then((f) => f.text())
        .catch(() => '');
      if (check !== token) {
        await sleep(15 + Math.random() * 30);
        continue;
      }
      break;
    }
    try {
      return await fn();
    } finally {
      await va.removeEntry('lock', { recursive: true }).catch(() => {});
    }
  }
}

function isMissing(err: unknown) {
  return err instanceof DOMException && err.name === 'NotFoundError';
}

function isTypeMismatch(err: unknown) {
  return err instanceof DOMException && err.name === 'TypeMismatchError';
}
