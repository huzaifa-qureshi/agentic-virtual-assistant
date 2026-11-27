import { useEffect, useState } from 'react';

export type UpdateStatus = 'idle' | 'checking' | 'none' | 'downloading' | 'ready' | 'error' | 'unsupported' | 'dev';

export interface UpdateState {
  status: UpdateStatus;
  /** Version running now. */
  current: string;
  /** Version being downloaded or ready to install. */
  version: string | null;
  progress: number;
  error: string | null;
}

/** Desktop app update state; null outside the desktop app (browser and web app update by reloading). */
export function useUpdates(): UpdateState | null {
  const bridge = window.vaDesktop?.updates;
  const [state, setState] = useState<UpdateState | null>(null);
  useEffect(() => {
    if (!bridge) return;
    bridge.state().then(setState, () => {});
    return bridge.onChange(setState);
  }, [bridge]);
  return state;
}

export const updates = {
  check: () => window.vaDesktop?.updates?.check(),
  install: () => window.vaDesktop?.updates?.install(),
  openDownloadPage: () => window.vaDesktop?.updates?.openDownloadPage(),
};
