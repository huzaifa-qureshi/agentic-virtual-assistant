/**
 * Remembers granted folders across visits. Directory handles can be stored in IndexedDB;
 * Chrome asks for permission again on a new visit unless the user chose "Allow on every visit".
 */

const DB = 'personal-va';
const STORE = 'handles';

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const r = fn(d.transaction(STORE, mode).objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function getCurrent(): Promise<FileSystemDirectoryHandle | null> {
  return ((await tx('readonly', (s) => s.get('current'))) as FileSystemDirectoryHandle | undefined) ?? null;
}

export async function getRecent(): Promise<FileSystemDirectoryHandle[]> {
  return ((await tx('readonly', (s) => s.get('recent'))) as FileSystemDirectoryHandle[] | undefined) ?? [];
}

export async function setCurrent(h: FileSystemDirectoryHandle | null): Promise<void> {
  if (!h) {
    await tx('readwrite', (s) => s.delete('current'));
    return;
  }
  await tx('readwrite', (s) => s.put(h, 'current'));
  const recent = await getRecent();
  const rest: FileSystemDirectoryHandle[] = [];
  for (const r of recent) if (!(await r.isSameEntry(h))) rest.push(r);
  await tx('readwrite', (s) => s.put([h, ...rest].slice(0, 6), 'recent'));
}

export async function hasPermission(h: FileSystemDirectoryHandle): Promise<boolean> {
  return (await h.queryPermission({ mode: 'readwrite' })) === 'granted';
}

/** Needs a user gesture (a click). */
export async function askPermission(h: FileSystemDirectoryHandle): Promise<boolean> {
  return (await h.requestPermission({ mode: 'readwrite' })) === 'granted';
}
