import type { DailyPlan, Priority, Task } from './types';
import { addDays } from './dates';

export const PRIORITY_RANK: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 };

export function compareTasks(a: Task, b: Task): number {
  return (
    PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
    (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999') ||
    (a.plannedDate ?? '9999').localeCompare(b.plannedDate ?? '9999') ||
    a.order - b.order
  );
}

/**
 * The daily brief for a date. Each open task lands in at most one section:
 * overdue (planned or due before the date) > today (planned or due on the date)
 * > in progress > due within the next 7 days.
 */
export function buildDailyPlan(tasks: Task[], date: string): DailyPlan {
  const plan: DailyPlan = { date, overdue: [], today: [], inProgress: [], dueSoon: [], completed: [] };
  const soon = addDays(date, 7);
  for (const t of tasks) {
    if (t.status === 'done') {
      if (t.completedAt && localDay(t.completedAt) === date) plan.completed.push(t);
      continue;
    }
    const planned = t.plannedDate;
    const due = t.deadline;
    if ((due && due < date) || (planned && planned < date)) plan.overdue.push(t);
    else if (planned === date || due === date) plan.today.push(t);
    else if (t.status === 'in_progress') plan.inProgress.push(t);
    else if (due && due > date && due <= soon && !(planned && planned > date)) plan.dueSoon.push(t);
  }
  plan.overdue.sort(compareTasks);
  plan.today.sort(compareTasks);
  plan.inProgress.sort(compareTasks);
  plan.dueSoon.sort((a, b) => (a.deadline ?? '').localeCompare(b.deadline ?? '') || compareTasks(a, b));
  plan.completed.sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
  return plan;
}

function localDay(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
