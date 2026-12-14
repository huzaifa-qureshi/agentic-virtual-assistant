/// <reference types="vite/client" />

/** https://github.com/<owner>/<repo>, from package.json "repository" (see vite.config.ts). */
declare const __VA_REPO_URL__: string;

interface MiniTimerState {
  /** The mini timer window is on screen. */
  open: boolean;
  /** It stays above other windows. */
  pinned: boolean;
}

interface VaDesktopBridge {
  isDesktop: true;
  pickFolder?: (title?: string, startPath?: string) => Promise<string | null>;
  setTitleBarColors?: (bg: string, fg: string) => void;
  /** Shows and focuses the main window. */
  openApp?: () => void;
  /** The pop-out mini timer window. */
  miniTimer?: {
    state: () => Promise<MiniTimerState>;
    toggle: () => void;
    hide: () => void;
    setPinned: (on: boolean) => Promise<MiniTimerState>;
    onChange: (cb: (s: MiniTimerState) => void) => () => void;
  };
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
