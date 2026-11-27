/// <reference types="vite/client" />

interface VaDesktopBridge {
  isDesktop: true;
  pickFolder?: (title?: string, startPath?: string) => Promise<string | null>;
  setTitleBarColors?: (bg: string, fg: string) => void;
  updates?: {
    state: () => Promise<import('./updates').UpdateState>;
    check: () => void;
    install: () => void;
    openDownloadPage: () => void;
    onChange: (cb: (s: import('./updates').UpdateState) => void) => () => void;
  };
}

// File System Access API pieces that TypeScript's DOM types don't include yet (Chrome / Edge only).
type FsPermissionMode = { mode?: 'read' | 'readwrite' };

interface FileSystemHandle {
  queryPermission(desc?: FsPermissionMode): Promise<PermissionState>;
  requestPermission(desc?: FsPermissionMode): Promise<PermissionState>;
}

interface FileSystemDirectoryHandle {
  entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
}

interface FileSystemObserverRecord {
  type: string;
  relativePathComponents?: string[];
}

interface FileSystemObserver {
  observe(handle: FileSystemHandle, options?: { recursive?: boolean }): Promise<void>;
  disconnect(): void;
}

interface Window {
  vaDesktop?: VaDesktopBridge;
  showDirectoryPicker?: (options?: { id?: string; mode?: 'read' | 'readwrite'; startIn?: string | FileSystemHandle }) => Promise<FileSystemDirectoryHandle>;
  FileSystemObserver?: new (callback: (records: FileSystemObserverRecord[]) => void) => FileSystemObserver;
}
