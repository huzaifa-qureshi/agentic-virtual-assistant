/** Local-date helpers. All "dates" in the workspace are local YYYY-MM-DD strings. */

const pad = (n: number) => String(n).padStart(2, '0');

export function toDateKey(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(key: string, days: number): string {
  const d = fromDateKey(key);
  d.setDate(d.getDate() + days);
  return toDateKey(d);
}

export function isDateKey(s: unknown): boolean {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(fromDateKey(s).getTime());
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/**
 * Resolve human date phrases into YYYY-MM-DD.
 * Supports: today, tomorrow, yesterday, weekday names ("wed", "wednesday": the next one, today included),
 * "next wednesday" (strictly after today), "in 3 days", "+3d", "in 2 weeks", ISO dates and anything Date can parse.
 * Returns null for empty input; throws for input it cannot understand.
 */
export function resolveDate(input: string | null | undefined, base: Date = new Date()): string | null {
  if (input === null || input === undefined) return null;
  const raw = String(input).trim().toLowerCase();
  if (!raw || raw === 'none' || raw === 'null' || raw === 'clear') return null;
  const today = toDateKey(base);
  if (isDateKey(raw)) return raw;
  if (raw === 'today' || raw === 'tonight') return today;
  if (raw === 'tomorrow' || raw === 'tmr' || raw === 'tmrw') return addDays(today, 1);
  if (raw === 'yesterday') return addDays(today, -1);

  let m = raw.match(/^(?:in\s+)?\+?(\d+)\s*(d|day|days|w|wk|week|weeks)$/);
  if (m) {
    const n = Number(m[1]);
    return addDays(today, m[2].startsWith('w') ? n * 7 : n);
  }
  m = raw.match(/^(next|this)?\s*([a-z]+)$/);
  if (m) {
    const idx = WEEKDAYS.findIndex((w) => w === m![2] || w.slice(0, 3) === m![2] || (m![2].length >= 3 && w.startsWith(m![2])));
    if (idx >= 0) {
      const cur = base.getDay();
      let diff = (idx - cur + 7) % 7;
      if (m[1] === 'next' && diff === 0) diff = 7;
      return addDays(today, diff);
    }
    if (m[2] === 'week' && m[1] === 'next') return addDays(today, 7 - ((base.getDay() + 6) % 7));
  }
  const parsed = new Date(input);
  if (!Number.isNaN(parsed.getTime())) {
    // Date-only strings without a year default to this year in most engines; keep as-is.
    return toDateKey(parsed);
  }
  throw new Error(`Could not understand the date "${input}". Use YYYY-MM-DD, "today", "tomorrow" or a weekday.`);
}

export function startOfWeek(key: string): string {
  // Weeks start on Monday.
  const d = fromDateKey(key);
  const diff = (d.getDay() + 6) % 7;
  return addDays(key, -diff);
}

export function nowIso(): string {
  return new Date().toISOString();
}
