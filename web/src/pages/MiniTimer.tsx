import { useEffect, useMemo, useState } from 'react';
import { AppWindow, Minus, Pause, Pin, PinOff, Play, Square } from 'lucide-react';
import { useStore, useTick } from '../store';
import { useMiniTimer } from '../miniTimer';
import { projectVars } from '../theme';
import { cx, formatClock, timerElapsed } from '../util';

const LAST_PROJECT = 'va.mini.project';

/** The pop-out mini timer: its own small always-on-top window in the desktop app (served at /mini). */
export function MiniTimer() {
  const s = useStore();
  const mini = useMiniTimer();
  const t = s.timer;
  useTick(!!t?.running);
  useEffect(() => {
    document.title = 'Mini timer';
  }, []);

  // Projects to start on: active first, archived ones left out.
  const choices = useMemo(() => {
    const live = s.allProjects.filter((p) => p.status !== 'archived');
    return [...live.filter((p) => p.status === 'active'), ...live.filter((p) => p.status !== 'active')];
  }, [s.allProjects]);
  const [picked, setPicked] = useState(() => localStorage.getItem(LAST_PROJECT) ?? '');
  const latest = s.recentEntries.reduce<string | null>((a, e) => (!a || e.start > a ? e.start : a), null);
  const fallback = s.recentEntries.find((e) => e.start === latest)?.projectId;
  const projectId = [picked, fallback, choices[0]?.id].find((id) => id && choices.some((p) => p.id === id)) ?? '';

  const shown = s.project(t ? t.projectId : projectId);
  const task = t?.taskId ? s.tasks.find((x) => x.id === t.taskId) ?? null : null;

  const start = () => {
    if (!projectId) return;
    localStorage.setItem(LAST_PROJECT, projectId);
    s.startTimer(projectId, null);
  };

  const head = (label: string) => (
    <div className="mtimer-head">
      <span className="mtimer-dot" />
      <span className="pixel-label">{label}</span>
      {t && shown && (
        <button className="mtimer-name" onClick={() => window.vaDesktop?.openApp?.()} title="Open Personal VA">
          {shown.name}
        </button>
      )}
      <span className="grow" />
      {mini.available && (
        <>
          <button className={cx('icon-btn xs', mini.pinned && 'on')} onClick={() => mini.setPinned(!mini.pinned)} title={mini.pinned ? 'Keeping on top of other windows (click to stop)' : 'Keep on top of other windows'}>
            {mini.pinned ? <Pin size={13} /> : <PinOff size={13} />}
          </button>
          <button className="icon-btn xs" onClick={() => window.vaDesktop?.openApp?.()} title="Open Personal VA">
            <AppWindow size={13} />
          </button>
          <button className="icon-btn xs" onClick={mini.hide} title="Hide (bring it back from the tray icon or the Timer page)">
            <Minus size={14} />
          </button>
        </>
      )}
    </div>
  );

  if (s.status !== 'ready') {
    return (
      <div className="mtimer">
        {head(s.status === 'loading' ? '' : 'Timer')}
        <div className="mtimer-body muted small">
          {s.status === 'offline' ? "Can't reach Personal VA." : s.status === 'setup' ? 'Pick a workspace in Personal VA first.' : null}
        </div>
      </div>
    );
  }

  return (
    <div className={cx('mtimer', t?.running && 'running')} style={shown ? projectVars(shown.color, s.dark) : undefined}>
      {head(t ? (t.running ? 'Tracking' : 'Paused') : 'Ready')}
      {t ? (
        <>
          <div className="mtimer-body">
            <span className="mtimer-clock">{formatClock(timerElapsed(t))}</span>
            {t.running ? (
              <button className="mtimer-act" onClick={s.pauseTimer} title="Pause">
                <Pause size={16} />
              </button>
            ) : (
              <button className="mtimer-act" onClick={s.resumeTimer} title="Resume">
                <Play size={16} />
              </button>
            )}
            <button className="mtimer-act ghost" onClick={s.stopTimer} title="Stop and save">
              <Square size={13} />
            </button>
          </div>
          {task && (
            <div className="mtimer-task" title={`${task.id} ${task.title}`}>
              {task.title}
            </div>
          )}
        </>
      ) : (
        <div className="mtimer-body">
          {choices.length ? (
            <>
              <select className="select mtimer-select" value={projectId} onChange={(e) => setPicked(e.target.value)} title="Project">
                {choices.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button className="mtimer-act" onClick={start} disabled={!projectId} title="Start timer">
                <Play size={16} />
              </button>
            </>
          ) : (
            <span className="muted small">Create a project in Personal VA to track time.</span>
          )}
        </div>
      )}
    </div>
  );
}
