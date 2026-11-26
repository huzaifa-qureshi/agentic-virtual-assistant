import { useMemo, useRef } from 'react';
import { ArrowRight, CalendarDays, ChevronLeft, ChevronRight, Play, Square } from 'lucide-react';
import { useStore } from '../store';
import { navigate, useLocation } from '../router';
import { projectVars } from '../theme';
import { addDays, cx, entryMs, formatDuration, fromDateKey, longDate, relDay, toDateKey, weekdayShort } from '../util';
import { buildDailyPlan } from '../../../src/core/daily';
import { startOfWeek } from '../../../src/core/dates';
import type { Task } from '../api';
import { CheckCircle, DateChips } from '../components/Kanban';
import { PriorityIcon, ProjectChip } from '../components/ui';

function Reschedule({ task }: { task: Task }) {
  const s = useStore();
  const ref = useRef<HTMLInputElement>(null);
  return (
    <span className="resched" onClick={(e) => e.stopPropagation()}>
      <button className="icon-btn xs" title="Move to tomorrow" onClick={() => s.updateTask(task.id, { plannedDate: addDays(s.today, 1) })}>
        <ArrowRight size={13} />
      </button>
      <button
        className="icon-btn xs"
        title="Plan for another day"
        onClick={() => {
          const el = ref.current;
          if (!el) return;
          try {
            el.showPicker();
          } catch {
            el.focus();
          }
        }}
      >
        <CalendarDays size={13} />
      </button>
      <input ref={ref} type="date" className="hidden-date" value={task.plannedDate ?? ''} onChange={(e) => e.target.value && s.updateTask(task.id, { plannedDate: e.target.value })} />
    </span>
  );
}

function Row({ task }: { task: Task }) {
  const s = useStore();
  const p = s.project(task.projectId);
  const running = s.timer?.taskId === task.id;
  return (
    <div className={cx('brief-row', task.status === 'done' && 'done')} style={p ? projectVars(p.color, s.dark) : undefined} onClick={() => s.setUi({ taskId: task.id })}>
      <CheckCircle done={task.status === 'done'} onToggle={() => s.updateTask(task.id, { status: task.status === 'done' ? 'todo' : 'done' })} size={22} />
      <div className="brief-main">
        <div className="brief-title">{task.title}</div>
        <div className="brief-meta">
          <PriorityIcon p={task.priority} size={12} />
          <ProjectChip project={p} />
          <DateChips task={task} />
        </div>
      </div>
      {task.status !== 'done' && (
        <div className="brief-actions">
          <button
            className={cx('icon-btn xs', running && 'on')}
            title={running ? 'Stop timer' : 'Start timer'}
            onClick={(e) => {
              e.stopPropagation();
              running ? s.stopTimer() : s.startTimer(task.projectId, task.id);
            }}
          >
            {running ? <Square size={11} /> : <Play size={12} />}
          </button>
          <Reschedule task={task} />
        </div>
      )}
    </div>
  );
}

function Section({ title, kicker, tasks, empty }: { title: string; kicker?: string; tasks: Task[]; empty?: string }) {
  if (!tasks.length && !empty) return null;
  return (
    <section className="brief-section">
      <header>
        {kicker && <span className="pixel-label">{kicker}</span>}
        <h3>
          {title} <span className="count">{tasks.length}</span>
        </h3>
      </header>
      {tasks.map((t) => (
        <Row key={t.id} task={t} />
      ))}
      {!tasks.length && empty && <p className="muted small">{empty}</p>}
    </section>
  );
}

export function Today() {
  const s = useStore();
  const { query } = useLocation();
  const date = query.get('date') || s.today;
  const isToday = date === s.today;
  const live = useMemo(() => new Set(s.projects.filter((p) => p.status !== 'archived').map((p) => p.id)), [s.projects]);
  const tasks = useMemo(() => s.tasks.filter((t) => live.has(t.projectId)), [s.tasks, live]);
  const plan = useMemo(() => buildDailyPlan(tasks, date), [tasks, date]);
  const setDate = (d: string) => navigate(d === s.today ? '/today' : `/today?date=${d}`, { replace: true });

  const lead = [...plan.overdue, ...plan.today].find((t) => t.priority === 'urgent' || t.priority === 'high') ?? plan.today[0] ?? plan.overdue[0];
  const leadProject = lead ? s.project(lead.projectId) : undefined;
  const rest = (list: Task[]) => list.filter((t) => t !== lead);

  const trackedMs = s.recentEntries.filter((e) => toDateKey(new Date(e.start)) === date).reduce((a, e) => a + entryMs(e), 0);
  const weekStart = startOfWeek(date);
  const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const countFor = (d: string) => tasks.filter((t) => t.status !== 'done' && (t.plannedDate === d || t.deadline === d)).length;
  const doneFor = (d: string) => tasks.filter((t) => t.completedAt && toDateKey(new Date(t.completedAt)) === d).length;
  const dayOfYear = Math.floor((fromDateKey(date).getTime() - new Date(fromDateKey(date).getFullYear(), 0, 0).getTime()) / 86400000);
  const openTotal = plan.overdue.length + plan.today.length;

  return (
    <div className="stage scroll paper">
      <div className="brief">
        <div className="masthead">
          <div className="masthead-top pixel-label">
            <span>Personal VA</span>
            <span>Daily brief · No. {dayOfYear}</span>
            <span>{isToday ? 'Today' : relDay(date, s.today)}</span>
          </div>
          <div className="masthead-title">
            <button className="icon-btn" onClick={() => setDate(addDays(date, -1))} title="Previous day">
              <ChevronLeft size={18} />
            </button>
            <h1 className="display">{longDate(date)}</h1>
            <button className="icon-btn" onClick={() => setDate(addDays(date, 1))} title="Next day">
              <ChevronRight size={18} />
            </button>
          </div>
          <div className="masthead-sub">
            {openTotal ? `${openTotal} on the page` : 'A clear page'}
            {plan.overdue.length ? ` · ${plan.overdue.length} carried over` : ''}
            {plan.dueSoon.length ? ` · ${plan.dueSoon.length} deadlines this week` : ''}
            {plan.completed.length ? ` · ${plan.completed.length} done` : ''}
            {trackedMs ? ` · ${formatDuration(trackedMs)} tracked` : ''}
          </div>
          <div className="weekstrip">
            {week.map((d) => {
              const n = countFor(d);
              const done = doneFor(d);
              return (
                <button key={d} className={cx('wday', d === date && 'on', d === s.today && 'today')} onClick={() => setDate(d)}>
                  <span className="wday-num">{fromDateKey(d).getDate()}</span>
                  <span className="wday-name">{weekdayShort(d)}</span>
                  <span className={cx('wday-ring', n === 0 && done > 0 && 'full', d < s.today && n > 0 && 'late')}>{n > 0 ? n : done > 0 ? '✓' : ''}</span>
                </button>
              );
            })}
          </div>
        </div>

        {lead && (
          <article className="lead" style={leadProject ? projectVars(leadProject.color, s.dark) : undefined} onClick={() => s.setUi({ taskId: lead.id })}>
            <div className="lead-kicker pixel-label">
              {plan.overdue.includes(lead) ? 'Carried over' : 'Top story'} · {leadProject?.name}
            </div>
            <h2 className="lead-title">{lead.title}</h2>
            {lead.description && <p className="lead-desc">{lead.description.slice(0, 260)}</p>}
            <div className="lead-actions" onClick={(e) => e.stopPropagation()}>
              <button className="pill" onClick={() => s.updateTask(lead.id, { status: 'done' })}>
                Mark done
              </button>
              {s.timer?.taskId === lead.id ? (
                <button className="pill ghost" onClick={s.stopTimer}>
                  <Square size={12} /> Stop timer
                </button>
              ) : (
                <button className="pill ghost" onClick={() => s.startTimer(lead.projectId, lead.id)}>
                  <Play size={13} /> Start timer
                </button>
              )}
              <span className="lead-meta">
                <PriorityIcon p={lead.priority} />
                <DateChips task={lead} />
              </span>
            </div>
          </article>
        )}

        <div className="brief-columns">
          <Section kicker="Needs attention" title="Carried over" tasks={rest(plan.overdue)} />
          <Section kicker={isToday ? "Today's plan" : 'Planned'} title={isToday ? 'On the page' : 'Planned that day'} tasks={rest(plan.today)} empty={lead ? undefined : 'Nothing planned. Pick something from a board, or tell your agent.'} />
          <Section kicker="Ongoing" title="In progress" tasks={plan.inProgress} />
          <Section kicker="Looking ahead" title="Deadlines this week" tasks={plan.dueSoon} />
          <Section kicker="Finished" title="Done" tasks={plan.completed} />
        </div>
      </div>
    </div>
  );
}
