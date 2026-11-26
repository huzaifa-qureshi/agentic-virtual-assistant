import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, Plus, Square, Trash2 } from 'lucide-react';
import { api, type TimeEntry } from '../api';
import { useStore, useTick } from '../store';
import { useLocation } from '../router';
import { projectTone, projectVars } from '../theme';
import { addDays, cx, entryMs, formatClock, formatDuration, fromDateKey, timerElapsed, toDateKey, weekdayShort } from '../util';
import { startOfWeek } from '../../../src/core/dates';
import { Dialog, Field, ProjectSelect } from '../components/ui';

function TimerCard() {
  const s = useStore();
  const { query } = useLocation();
  const t = s.timer;
  useTick(!!t?.running);
  const firstActive = s.projects.find((p) => p.status === 'active');
  const [projectId, setProjectId] = useState(query.get('project') || firstActive?.id || '');
  const [taskId, setTaskId] = useState('');
  useEffect(() => {
    if (!projectId && firstActive) setProjectId(firstActive.id);
  }, [firstActive, projectId]);

  const shownProject = s.project(t ? t.projectId : projectId);
  const openTasks = s.tasks.filter((x) => x.projectId === projectId && x.status !== 'done');
  const runningTask = t?.taskId ? s.tasks.find((x) => x.id === t.taskId) : undefined;

  return (
    <div className={cx('timer-card', t?.running && 'running')} style={shownProject ? projectVars(shownProject.color, s.dark) : undefined}>
      <div className="timer-card-head">
        <span className="pixel-label">{t ? (t.running ? 'Tracking' : 'Paused') : 'Ready'}</span>
        {t && <span className="small">{shownProject?.name}{runningTask ? ` · ${runningTask.title}` : ''}</span>}
      </div>
      <div className="clock mono">{formatClock(timerElapsed(t))}</div>
      {t ? (
        <div className="timer-actions">
          {t.running ? (
            <button className="pill" onClick={s.pauseTimer}>
              <Pause size={15} /> Pause
            </button>
          ) : (
            <button className="pill" onClick={s.resumeTimer}>
              <Play size={15} /> Resume
            </button>
          )}
          <button className="pill ghost" onClick={s.stopTimer}>
            <Square size={13} /> Stop & save
          </button>
        </div>
      ) : (
        <div className="timer-setup">
          <ProjectSelect
            value={projectId}
            onChange={(v) => {
              setProjectId(v);
              setTaskId('');
            }}
          />
          <select className="select" value={taskId} onChange={(e) => setTaskId(e.target.value)}>
            <option value="">No specific task</option>
            {openTasks.map((x) => (
              <option key={x.id} value={x.id}>
                {x.id} · {x.title}
              </option>
            ))}
          </select>
          <button className="pill" disabled={!projectId} onClick={() => s.startTimer(projectId, taskId || null)}>
            <Play size={15} /> Start
          </button>
        </div>
      )}
    </div>
  );
}

export function Timer() {
  const s = useStore();
  const [weekStart, setWeekStart] = useState(startOfWeek(s.today));
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [hover, setHover] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const weekEnd = days[6];

  useEffect(() => {
    api.entries(weekStart, weekEnd).then(setEntries, () => setEntries([]));
  }, [weekStart, weekEnd, s.revision, s.timer]);

  // Include the live segment so the chart moves while the timer runs.
  useTick(!!s.timer?.running, 30_000);
  const all = useMemo(() => {
    const list = [...entries];
    const t = s.timer;
    if (t?.running && t.segmentStart) {
      const d = toDateKey(new Date(t.segmentStart));
      if (d >= weekStart && d <= weekEnd) list.push({ id: 'live', projectId: t.projectId, taskId: t.taskId, start: t.segmentStart, end: new Date().toISOString(), note: '', source: 'live' });
    }
    return list;
  }, [entries, s.timer, weekStart, weekEnd, s.revision]); // eslint-disable-line react-hooks/exhaustive-deps

  const byDay = useMemo(() => {
    const m = new Map<string, Map<string, number>>();
    for (const e of all) {
      const d = toDateKey(new Date(e.start));
      const pm = m.get(d) ?? new Map<string, number>();
      pm.set(e.projectId, (pm.get(e.projectId) ?? 0) + entryMs(e));
      m.set(d, pm);
    }
    return m;
  }, [all]);

  // Fixed project order (creation order) so colors follow the entity.
  const projectOrder = s.projects.map((p) => p.id);
  const totals = new Map<string, number>();
  for (const e of all) totals.set(e.projectId, (totals.get(e.projectId) ?? 0) + entryMs(e));
  const weekTotal = [...totals.values()].reduce((a, b) => a + b, 0);
  const dayTotal = (d: string) => [...(byDay.get(d)?.values() ?? [])].reduce((a, b) => a + b, 0);
  const maxDay = Math.max(4 * 3_600_000, ...days.map(dayTotal));
  const workedDays = days.filter((d) => dayTotal(d) > 0).length;
  const legendProjects = projectOrder.filter((id) => totals.get(id));

  const taskTotals = new Map<string, number>();
  for (const e of all) if (e.taskId) taskTotals.set(e.taskId, (taskTotals.get(e.taskId) ?? 0) + entryMs(e));
  const topTasks = [...taskTotals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);

  const color = (pid: string) => projectTone(s.project(pid)?.color ?? '#888', s.dark).accent;
  const gridHours = Math.ceil(maxDay / 3_600_000);
  const gridStep = gridHours > 8 ? 4 : 2;

  return (
    <div className="stage scroll dotgrid">
      <div className="page timer-page">
        <div className="timer-top">
          <TimerCard />
          <div className="hero-stats">
            <div className="hero">
              <span className="hero-num">{formatDuration(weekTotal)}</span>
              <span className="hero-label">This week</span>
            </div>
            <div className="hero">
              <span className="hero-num">{formatDuration(dayTotal(s.today))}</span>
              <span className="hero-label">Today</span>
            </div>
            <div className="hero">
              <span className="hero-num">{workedDays ? formatDuration(weekTotal / workedDays) : '0m'}</span>
              <span className="hero-label">Avg per worked day</span>
            </div>
          </div>
        </div>

        <div className="sheet-card">
          <div className="sheet-card-head">
            <h2 className="display small">Timesheet</h2>
            <div className="week-nav">
              <button className="icon-btn" onClick={() => setWeekStart(addDays(weekStart, -7))} title="Previous week">
                <ChevronLeft size={16} />
              </button>
              <span>
                {fromDateKey(weekStart).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} –{' '}
                {fromDateKey(weekEnd).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
              </span>
              <button className="icon-btn" onClick={() => setWeekStart(addDays(weekStart, 7))} title="Next week">
                <ChevronRight size={16} />
              </button>
              {weekStart !== startOfWeek(s.today) && (
                <button className="btn text small" onClick={() => setWeekStart(startOfWeek(s.today))}>
                  This week
                </button>
              )}
            </div>
            <button className="btn tonal small" onClick={() => setAdding(true)}>
              <Plus size={14} /> Add entry
            </button>
          </div>

          <div className="chart" role="img" aria-label="Hours per day, stacked by project">
            <div className="chart-grid">
              {Array.from({ length: Math.floor(gridHours / gridStep) + 1 }, (_, i) => i * gridStep).map((h) => (
                <div key={h} className="gridline" style={{ bottom: `${((h * 3_600_000) / maxDay) * 100}%` }}>
                  <span>{h}h</span>
                </div>
              ))}
            </div>
            <div className="bars">
              {days.map((d) => {
                const pm = byDay.get(d);
                const total = dayTotal(d);
                return (
                  <div key={d} className={cx('bar-col', hover === d && 'hover', d === s.today && 'today')} onMouseEnter={() => setHover(d)} onMouseLeave={() => setHover(null)}>
                    <div className="bar-area">
                      <div className="bar" style={{ height: `${(total / maxDay) * 100}%` }}>
                        {projectOrder
                          .filter((pid) => pm?.get(pid))
                          .map((pid) => (
                            <span key={pid} className="bar-seg" style={{ flexGrow: pm!.get(pid)!, background: color(pid) }} />
                          ))}
                      </div>
                      {hover === d && total > 0 && (
                        <div className="tooltip">
                          <b>
                            {weekdayShort(d)} {fromDateKey(d).getDate()} · {formatDuration(total)}
                          </b>
                          {projectOrder
                            .filter((pid) => pm?.get(pid))
                            .map((pid) => (
                              <div key={pid} className="tt-row">
                                <span className="sw" style={{ background: color(pid) }} />
                                {s.project(pid)?.name}
                                <span className="grow" />
                                {formatDuration(pm!.get(pid)!)}
                              </div>
                            ))}
                        </div>
                      )}
                    </div>
                    <div className="bar-label">
                      <span>{weekdayShort(d)}</span>
                      <span className="muted">{total ? formatDuration(total) : '–'}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          {legendProjects.length > 0 && (
            <div className="legend">
              {legendProjects.map((pid) => (
                <span key={pid} className="legend-item">
                  <span className="sw" style={{ background: color(pid) }} />
                  {s.project(pid)?.name}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="two-col">
          <div className="sheet-card">
            <h3 className="card-title">Where the time went</h3>
            {!legendProjects.length && <p className="muted small">No time tracked this week.</p>}
            {legendProjects
              .slice()
              .sort((a, b) => (totals.get(b) ?? 0) - (totals.get(a) ?? 0))
              .map((pid) => {
                const ms = totals.get(pid) ?? 0;
                return (
                  <div key={pid} className="dist-row">
                    <span className="dist-name">{s.project(pid)?.name}</span>
                    <div className="dist-track">
                      <span className="dist-fill" style={{ width: `${(ms / weekTotal) * 100}%`, background: color(pid) }} />
                    </div>
                    <span className="dist-val">{formatDuration(ms)}</span>
                    <span className="dist-pct muted">{Math.round((ms / weekTotal) * 100)}%</span>
                  </div>
                );
              })}
          </div>
          <div className="sheet-card">
            <h3 className="card-title">Top tasks</h3>
            {!topTasks.length && <p className="muted small">Start a timer from a task card to see per-task time.</p>}
            {topTasks.map(([tid, ms]) => {
              const t = s.tasks.find((x) => x.id === tid);
              return (
                <button key={tid} className="task-time-row" onClick={() => t && s.setUi({ taskId: tid })}>
                  <span className="sw" style={{ background: color(t?.projectId ?? '') }} />
                  <span className="ellipsis grow">{t?.title ?? tid}</span>
                  <span className="mono small">{formatDuration(ms)}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="sheet-card">
          <h3 className="card-title">Entries</h3>
          <table className="entries">
            <thead>
              <tr>
                <th>Day</th>
                <th>Project</th>
                <th>Task</th>
                <th>Time</th>
                <th className="num">Duration</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {[...entries].reverse().map((e) => {
                const t = e.taskId ? s.tasks.find((x) => x.id === e.taskId) : undefined;
                const st = new Date(e.start);
                const en = new Date(e.end);
                const hm = (d: Date) => d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
                return (
                  <tr key={e.id}>
                    <td>
                      {weekdayShort(toDateKey(st))} {st.getDate()}
                    </td>
                    <td>
                      <span className="sw" style={{ background: color(e.projectId) }} /> {s.project(e.projectId)?.name ?? e.projectId}
                    </td>
                    <td className="ellipsis">{t?.title ?? e.note ?? ''}</td>
                    <td className="mono small">
                      {hm(st)}–{hm(en)}
                    </td>
                    <td className="num mono">{formatDuration(entryMs(e))}</td>
                    <td>
                      <button className="icon-btn xs" title="Delete entry" onClick={() => api.deleteEntry(e.id).catch((err) => s.toast(err.message, 'error'))}>
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {!entries.length && (
                <tr>
                  <td colSpan={6} className="muted small">
                    No entries this week.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      {adding && <AddEntry onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddEntry({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const [projectId, setProjectId] = useState(s.projects.find((p) => p.status === 'active')?.id ?? '');
  const [taskId, setTaskId] = useState('');
  const [date, setDate] = useState(s.today);
  const [from, setFrom] = useState('09:00');
  const [to, setTo] = useState('10:00');
  const [note, setNote] = useState('');
  const submit = async () => {
    try {
      await api.addEntry({ projectId, taskId: taskId || null, start: new Date(`${date}T${from}`).toISOString(), end: new Date(`${date}T${to}`).toISOString(), note });
      onClose();
    } catch (e) {
      s.toast(e instanceof Error ? e.message : String(e), 'error');
    }
  };
  return (
    <Dialog title="Add time entry" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Project">
          <ProjectSelect value={projectId} onChange={setProjectId} />
        </Field>
        <Field label="Task">
          <select className="select" value={taskId} onChange={(e) => setTaskId(e.target.value)}>
            <option value="">No specific task</option>
            {s.tasks
              .filter((t) => t.projectId === projectId)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.id} · {t.title}
                </option>
              ))}
          </select>
        </Field>
        <div className="field-row three">
          <Field label="Date">
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="From">
            <input className="input" type="time" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="To">
            <input className="input" type="time" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        <Field label="Note">
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="dialog-actions">
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn filled" disabled={!projectId}>
            Add entry
          </button>
        </div>
      </form>
    </Dialog>
  );
}
