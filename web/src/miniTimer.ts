import { useEffect, useState } from 'react';

/** The desktop app's pop-out mini timer window (not available in the browser). */
export function useMiniTimer() {
  const [state, setState] = useState<MiniTimerState>({ open: false, pinned: true });
  useEffect(() => {
    const bridge = window.vaDesktop?.miniTimer;
    if (!bridge) return;
    bridge.state().then(setState, () => {});
    return bridge.onChange(setState);
  }, []);
  const bridge = window.vaDesktop?.miniTimer;
  return {
    available: !!bridge,
    ...state,
    toggle: () => bridge?.toggle(),
    hide: () => bridge?.hide(),
    setPinned: (on: boolean) => bridge?.setPinned(on).then(setState, () => {}),
  };
}
