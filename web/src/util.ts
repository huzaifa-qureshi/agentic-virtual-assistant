import { addDays, fromDateKey, toDateKey } from '../../src/core/dates';
import type { ActiveTimer, Priority, TaskStatus } from '../../src/core/types';

export { addDays, fromDateKey, toDateKey };

export const STATUS_LABEL: Record<TaskStatus, string> = { backlog: 'Backlog', todo: 'Todo', in_progress: 'In progress', done: 'Done' };
export const PRIORITY_LABEL: Record<Priority, string> = { none: 'No priority', low: 'Low', medium: 'Medium', high: 'High', urgent: 'Urgent' };

export function formatDuration(ms: number): string {
  const totalMin = Math.round(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

export function formatHours(ms: number): string {
  return (ms / 3_600_000).toFixed(1);
}

export function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

export function timerElapsed(t: ActiveTimer | null, now = Date.now()): number {
  if (!t) return 0;
  return t.accumulatedMs + (t.running && t.segmentStart ? now - new Date(t.segmentStart).getTime() : 0);
}

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Today", "Tomorrow", "Wed", "Dec 3". */
export function relDay(key: string, today = toDateKey()): string {
  if (key === today) return 'Today';
  if (key === addDays(today, 1)) return 'Tomorrow';
  if (key === addDays(today, -1)) return 'Yesterday';
  const d = fromDateKey(key);
  if (key > today && key <= addDays(today, 6)) return WD[d.getDay()];
  return `${MO[d.getMonth()]} ${d.getDate()}${d.getFullYear() !== fromDateKey(today).getFullYear() ? `, ${d.getFullYear()}` : ''}`;
}

export function longDate(key: string): string {
  return fromDateKey(key).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
}

export function weekdayShort(key: string) {
  return WD[fromDateKey(key).getDay()];
}

export function greeting(d = new Date()): string {
  const h = d.getHours();
  if (h < 5) return 'Burning the midnight oil';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export function entryMs(e: { start: string; end: string }) {
  return new Date(e.end).getTime() - new Date(e.start).getTime();
}

export function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

export function basename(p: string) {
  return p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;
}
