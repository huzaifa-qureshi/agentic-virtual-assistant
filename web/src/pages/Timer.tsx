import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Pause, PictureInPicture2, Play, Plus, Square, Trash2 } from 'lucide-react';
import { api, type TimeEntry } from '../api';
import { useStore, useTick } from '../store';
import { useMiniTimer } from '../miniTimer';
import { useLocation } from '../router';
import { projectTone, projectVars } from '../theme';
import { addDays, cx, entryMs, formatClock, formatDuration, fromDateKey, timerElapsed, toDateKey, weekdayShort } from '../util';
import { startOfWeek } from '../../../src/core/dates';
import { Dialog, Field, ProjectSelect, Segmented } from '../components/ui';

function TimerCard() {
  const s = useStore();
  const { query } = useLocation();
  const t = s.timer;
  useTick(!!t?.running);
  const mini = useMiniTimer();
  const firstActive = s.projects.find((p) => p.status === 'active');
  const focus = query.get('project');
  const [projectId, setProjectId] = useState(focus || firstActive?.id || '');
  const [taskId, setTaskId] = useState('');
  useEffect(() => {
    if (!projectId && firstActive) setProjectId(firstActive.id);
  }, [firstActive, projectId]);
  // Coming in from a project picks that project.
  useEffect(() => {
    if (focus) {
      setProjectId(focus);
      setTaskId('');
    }
  }, [focus]);

  const shownProject = s.project(t ? t.projectId : projectId);
  const openTasks = s.tasks.filter((x) => x.projectId === projectId && x.status !== 'done');
  const runningTask = t?.taskId ? s.tasks.find((x) => x.id === t.taskId) : undefined;

  return (
    <div className={cx('timer-card', t?.running && 'running')} style={shownProject ? projectVars(shownProject.color, s.dark) : undefined}>
      <div className="timer-card-head">
        <span className="pixel-label">{t ? (t.running ? 'Tracking' : 'Paused') : 'Ready'}</span>
        {t && <span className="small">{shownProject?.name}{runningTask ? ` · ${runningTask.title}` : ''}</span>}
        {mini.available && (
          <button className={cx('icon-btn timer-popout', mini.open && 'on')} onClick={mini.toggle} title={mini.open ? 'Hide the mini timer' : 'Pop out a mini timer'}>
            <PictureInPicture2 size={16} />
          </button>
        )}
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
  // The day the Add entry dialog opens on (false = closed).
  const [adding, setAdding] = useState<string | false>(false);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const weekEnd = days[6];

  const visible = useMemo(() => new Set(s.projects.map((p) => p.id)), [s.projects]);
  useEffect(() => {
    api.entries(weekStart, weekEnd).then(
      (list) => setEntries(s.spaceId ? list.filter((e) => visible.has(e.projectId)) : list),
      () => setEntries([]),
    );
  }, [weekStart, weekEnd, s.revision, s.timer, visible]); // eslint-disable-line react-hooks/exhaustive-deps

  // Include the live segment so the chart moves while the timer runs.
  useTick(!!s.timer?.running, 30_000);
  const all = useMemo(() => {
    const list = [...entries];
    const t = s.timer;
    if (t?.running && t.segmentStart) {
      const d = toDateKey(new Date(t.segmentStart));
      if (d >= weekStart && d <= weekEnd && (!s.spaceId || visible.has(t.projectId))) list.push({ id: 'live', projectId: t.projectId, taskId: t.taskId, start: t.segmentStart, end: new Date().toISOString(), note: '', source: 'live' });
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
            <button className="btn tonal small" onClick={() => setAdding(s.today)}>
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
                  <div
                    key={d}
                    className={cx('bar-col', hover === d && 'hover', d === s.today && 'today')}
                    onMouseEnter={() => setHover(d)}
                    onMouseLeave={() => setHover(null)}
                    onClick={() => setAdding(d)}
                    role="button"
                    title={`Add time on ${weekdayShort(d)} ${fromDateKey(d).getDate()}`}
                  >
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

        <Report color={color} />
      </div>
      {adding && <AddEntry day={adding} onClose={() => setAdding(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Report: time for a project (or all) over any date range, with CSV export.

type Preset = 'this-week' | 'last-week' | 'last-2-weeks' | 'last-4-weeks' | 'this-month' | 'last-month' | 'custom';

const PRESETS: Array<{ value: Preset; label: string }> = [
  { value: 'this-week', label: 'This week' },
  { value: 'last-week', label: 'Last week' },
  { value: 'last-2-weeks', label: 'Last 2 weeks' },
  { value: 'last-4-weeks', label: 'Last 4 weeks' },
  { value: 'this-month', label: 'This month' },
  { value: 'last-month', label: 'Last month' },
  { value: 'custom', label: 'Custom' },
];

function presetRange(p: Preset, today: string): [string, string] {
  const wk = startOfWeek(today);
  const d = fromDateKey(today);
  const monthStart = toDateKey(new Date(d.getFullYear(), d.getMonth(), 1));
  switch (p) {
    case 'last-week':
      return [addDays(wk, -7), addDays(wk, -1)];
    case 'last-2-weeks':
      return [addDays(today, -13), today];
    case 'last-4-weeks':
      return [addDays(today, -27), today];
    case 'this-month':
      return [monthStart, today];
    case 'last-month':
      return [toDateKey(new Date(d.getFullYear(), d.getMonth() - 1, 1)), addDays(monthStart, -1)];
    default:
      return [wk, today];
  }
}

const shortDate = (k: string) => fromDateKey(k).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** Entries logged as a number of hours for a day, without real clock times. */
const HOURS_SOURCE = 'hours';
const ENTRY_MODE_KEY = 'va.entry.mode';

/** "6", "4.5", "4,5", "3:30", "3h 30m", "90m" → milliseconds; null if it doesn't read as hours. */
function parseHours(raw: string): number | null {
  const t = raw.trim().toLowerCase().replace(',', '.');
  if (!t) return null;
  let m = t.match(/^(\d+):(\d{1,2})$/);
  if (m) return (Number(m[1]) * 60 + Number(m[2])) * 60_000;
  m = t.match(/^(?:(\d+(?:\.\d+)?)\s*h)?\s*(?:(\d+)\s*m(?:in)?)?$/);
  if (m && (m[1] || m[2])) return Math.round((Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 60_000);
  m = t.match(/^\d+(?:\.\d+)?$/);
  if (m) return Math.round(Number(t) * 3_600_000);
  return null;
}

function csvCell(v: string | number) {
  const t = String(v);
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

function Report({ color }: { color: (pid: string) => string }) {
  const s = useStore();
  const focus = useLocation().query.get('project') ?? '';
  const [projectId, setProjectId] = useState(focus);
  useEffect(() => setProjectId(focus), [focus]);
  const [preset, setPreset] = useState<Preset>('this-week');
  const [[from, to], setRange] = useState(() => presetRange('this-week', s.today));
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  useTick(!!s.timer?.running, 30_000);

  const choosePreset = (p: Preset) => {
    setPreset(p);
    if (p !== 'custom') setRange(presetRange(p, s.today));
  };
  const setDate = (which: 0 | 1, v: string) => {
    if (!v) return;
    setPreset('custom');
    setRange(([a, b]) => {
      const next: [string, string] = which === 0 ? [v, b] : [a, v];
      return next[0] > next[1] ? [next[1], next[0]] : next;
    });
  };

  const visible = useMemo(() => new Set(s.projects.map((p) => p.id)), [s.projects]);
  useEffect(() => {
    api.entries(from, to).then(setEntries, () => setEntries([]));
  }, [from, to, s.revision, s.timer]);

  const rows = useMemo(() => {
    const list = entries.filter((e) => (projectId ? e.projectId === projectId : !s.spaceId || visible.has(e.projectId)));
    const t = s.timer;
    if (t?.running && t.segmentStart) {
      const d = toDateKey(new Date(t.segmentStart));
      const match = projectId ? t.projectId === projectId : !s.spaceId || visible.has(t.projectId);
      if (d >= from && d <= to && match) list.push({ id: 'live', projectId: t.projectId, taskId: t.taskId, start: t.segmentStart, end: new Date().toISOString(), note: 'Running now', source: 'live' });
    }
    return list.sort((a, b) => b.start.localeCompare(a.start));
  }, [entries, projectId, s.spaceId, visible, s.timer, from, to, s.revision]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = rows.reduce((a, e) => a + entryMs(e), 0);
  const days = new Set(rows.map((e) => toDateKey(new Date(e.start)))).size;
  const byProject = new Map<string, number>();
  const byTask = new Map<string, number>();
  for (const e of rows) {
    byProject.set(e.projectId, (byProject.get(e.projectId) ?? 0) + entryMs(e));
    const key = e.taskId ?? '';
    byTask.set(key, (byTask.get(key) ?? 0) + entryMs(e));
  }
  const projects = [...byProject.entries()].sort((a, b) => b[1] - a[1]);
  const tasks = [...byTask.entries()].sort((a, b) => b[1] - a[1]);
  const project = s.project(projectId);
  const taskTitle = (id: string | null) => (id ? s.tasks.find((x) => x.id === id)?.title ?? id : '');

  const exportCsv = () => {
    const head = ['Date', 'Start', 'End', 'Hours', 'Project', 'Task ID', 'Task', 'Note'];
    const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const lines = [...rows]
      .filter((e) => e.id !== 'live')
      .reverse()
      .map((e) => {
        const st = new Date(e.start);
        const byHours = e.source === HOURS_SOURCE;
        return [toDateKey(st), byHours ? '' : hm(st), byHours ? '' : hm(new Date(e.end)), (entryMs(e) / 3_600_000).toFixed(2), s.project(e.projectId)?.name ?? e.projectId, e.taskId ?? '', taskTitle(e.taskId), e.note ?? '']
          .map(csvCell)
          .join(',');
      });
    const blob = new Blob(['\ufeff' + [head.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `time-${project?.id ?? 'all'}-${from}_to_${to}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <>
      <div className="sheet-card report">
        <div className="report-filters">
          <select className="select" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">All projects</option>
            {s.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select className="select" value={preset} onChange={(e) => choosePreset(e.target.value as Preset)}>
            {PRESETS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
          <div className="date-range">
            <input className="input" type="date" value={from} max={to} onChange={(e) => setDate(0, e.target.value)} />
            <span className="muted">–</span>
            <input className="input" type="date" value={to} min={from} onChange={(e) => setDate(1, e.target.value)} />
          </div>
          <div className="grow" />
          <button className="btn tonal small" disabled={!rows.some((e) => e.id !== 'live')} onClick={exportCsv}>
            <Download size={14} /> Export CSV
          </button>
        </div>
        <div className="report-total" style={project ? projectVars(project.color, s.dark) : undefined}>
          <span className="report-num">{formatDuration(total)}</span>
          <span className="muted">
            {project ? <b className="report-project">{project.name}</b> : 'All projects'} · {shortDate(from)} – {shortDate(to)}
            {rows.length > 0 && ` · ${days} day${days === 1 ? '' : 's'}`}
          </span>
        </div>
      </div>

      <div className="two-col">
        <div className="sheet-card">
          <h3 className="card-title">{projectId ? 'By task' : 'Where the time went'}</h3>
          {!rows.length && <p className="muted small">No time in this range.</p>}
          {(projectId ? tasks : projects).map(([key, ms]) => (
            <div key={key || 'none'} className="dist-row">
              <span className="dist-name">{projectId ? (key ? taskTitle(key) : 'No task') : s.project(key)?.name ?? 'Deleted project'}</span>
              <div className="dist-track">
                <span className="dist-fill" style={{ width: `${(ms / (total || 1)) * 100}%`, background: color(projectId || key) }} />
              </div>
              <span className="dist-val">{formatDuration(ms)}</span>
              <span className="dist-pct muted">{Math.round((ms / (total || 1)) * 100)}%</span>
            </div>
          ))}
        </div>
        <div className="sheet-card">
          <h3 className="card-title">Top tasks</h3>
          {!tasks.some(([k]) => k) && <p className="muted small">Start a timer from a task card to see per-task time.</p>}
          {tasks
            .filter(([k]) => k)
            .slice(0, 6)
            .map(([tid, ms]) => {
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
            {rows.slice(0, 300).map((e) => {
              const st = new Date(e.start);
              const en = new Date(e.end);
              const hm = (d: Date) => d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
              return (
                <tr key={e.id}>
                  <td>
                    {weekdayShort(toDateKey(st))} {shortDate(toDateKey(st))}
                  </td>
                  <td>
                    <span className="sw" style={{ background: color(e.projectId) }} /> {s.project(e.projectId)?.name ?? 'Deleted project'}
                  </td>
                  <td className="ellipsis">{taskTitle(e.taskId) || e.note || ''}</td>
                  <td className="mono small">
                    {e.source === HOURS_SOURCE ? (
                      <span className="muted">hours only</span>
                    ) : (
                      <>
                        {hm(st)}–{hm(en)}
                        {toDateKey(en) !== toDateKey(st) && <span className="muted" title="Ends the next day"> +1</span>}
                      </>
                    )}
                  </td>
                  <td className="num mono">{formatDuration(entryMs(e))}</td>
                  <td>
                    {e.id !== 'live' && (
                      <button className="icon-btn xs" title="Delete entry" onClick={() => api.deleteEntry(e.id).catch((err) => s.toast(err.message, 'error'))}>
                        <Trash2 size={13} />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td colSpan={6} className="muted small">
                  No entries in this range.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {rows.length > 300 && <p className="muted small">Showing the latest 300 of {rows.length}. Export CSV for all of them.</p>}
      </div>
    </>
  );
}

function AddEntry({ day, onClose }: { day: string; onClose: () => void }) {
  const s = useStore();
  const focus = useLocation().query.get('project');
  const [projectId, setProjectId] = useState((focus && s.project(focus) ? focus : '') || s.projects.find((p) => p.status === 'active')?.id || '');
  const [taskId, setTaskId] = useState('');
  const [date, setDate] = useState(day);
  const [mode, setMode] = useState<'range' | 'hours'>(() => (localStorage.getItem(ENTRY_MODE_KEY) === 'hours' ? 'hours' : 'range'));
  const [from, setFrom] = useState('09:00');
  const [to, setTo] = useState('10:00');
  const [hours, setHours] = useState('');
  const [note, setNote] = useState('');

  // "From – to": an end at or before the start means you worked past midnight.
  const overnight = !!from && !!to && to <= from;
  const rangeStart = new Date(`${date}T${from}`);
  const rangeEnd = new Date(`${overnight ? addDays(date, 1) : date}T${to}`);
  const rangeMs = rangeEnd.getTime() - rangeStart.getTime();
  const hoursMs = parseHours(hours);
  const ms = mode === 'range' ? rangeMs : hoursMs ?? 0;
  const valid = !!projectId && !!date && ms > 0 && ms <= 24 * 3_600_000;

  const pickMode = (m: 'range' | 'hours') => {
    setMode(m);
    localStorage.setItem(ENTRY_MODE_KEY, m);
  };
  const submit = async () => {
    if (!valid) return;
    try {
      if (mode === 'range') {
        await api.addEntry({ projectId, taskId: taskId || null, start: rangeStart.toISOString(), end: rangeEnd.toISOString(), note });
      } else {
        // Hours without clock times: saved as a block from 09:00 that day, marked so it shows as hours only.
        const start = new Date(`${date}T09:00`);
        await api.addEntry({ projectId, taskId: taskId || null, start: start.toISOString(), end: new Date(start.getTime() + ms).toISOString(), note, source: HOURS_SOURCE });
      }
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
        <Segmented
          value={mode}
          onChange={pickMode}
          options={[
            { value: 'range', label: 'From – to' },
            { value: 'hours', label: 'Total hours' },
          ]}
        />
        {mode === 'range' ? (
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
        ) : (
          <div className="field-row two">
            <Field label="Date">
              <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Hours worked">
              <input className="input" autoFocus inputMode="decimal" placeholder="e.g. 6, 4.5 or 3:30" value={hours} onChange={(e) => setHours(e.target.value)} />
            </Field>
          </div>
        )}
        {mode === 'hours' && (
          <div className="datefield">
            {[1, 2, 4, 6, 8].map((h) => (
              <button key={h} type="button" className={cx('chip', hoursMs === h * 3_600_000 && 'on')} onClick={() => setHours(String(h))}>
                {h}h
              </button>
            ))}
          </div>
        )}
        <div className={cx('entry-preview', ms > 24 * 3_600_000 && 'bad')}>
          {mode === 'range'
            ? rangeMs > 0
              ? `${formatDuration(rangeMs)}${overnight ? ` · ends next day (${shortDate(addDays(date, 1))}), counted on ${shortDate(date)}` : ''}`
              : 'Pick a start and end time'
            : hoursMs
              ? ms > 24 * 3_600_000
                ? 'At most 24 hours per entry'
                : `${formatDuration(hoursMs)} on ${shortDate(date)}`
              : 'Type hours like 6, 4.5 or 3:30'}
        </div>
        <Field label="Note">
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="dialog-actions">
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn filled" disabled={!valid}>
            Add entry
          </button>
        </div>
      </form>
    </Dialog>
  );
}
