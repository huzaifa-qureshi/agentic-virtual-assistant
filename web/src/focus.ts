import { useSyncExternalStore } from 'react';

/**
 * The project you are "inside". Opening a project (its page, its task board, or the timer
 * for it) sets it; the top bar then sends Projects, Tasks and Timer to that project's view.
 * Going to an unscoped view (all projects, all tasks, the plain timer, home) clears it.
 * Kept for the browser session, so a reload stays in the project.
 */
const KEY = 'va.focusProject';
let focus: string | null = sessionStorage.getItem(KEY);
const subs = new Set<() => void>();

export function setFocusProject(id: string | null) {
  if (focus === id) return;
  focus = id;
  if (id) sessionStorage.setItem(KEY, id);
  else sessionStorage.removeItem(KEY);
  subs.forEach((f) => f());
}

export function useFocusProject(): string | null {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => void subs.delete(f);
    },
    () => focus,
  );
}

/** Update the focus from where the app now is. Today and Settings keep it. */
export function focusFromLocation(parts: string[], query: URLSearchParams) {
  const [a, b] = parts;
  if ((a === 'projects' || a === 'tasks') && b) setFocusProject(b);
  else if (a === 'timer' && query.get('project')) setFocusProject(query.get('project'));
  else if (a === undefined || a === 'projects' || a === 'tasks' || a === 'timer') setFocusProject(null);
}
