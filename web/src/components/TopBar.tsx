import { useEffect } from 'react';
import { ArrowUpCircle, CalendarDays, Pause, Play, Search, Settings, Square } from 'lucide-react';
import { updates, useUpdates } from '../updates';
import { SpaceSwitcher } from './SpaceSwitcher';
import { ProjectSwitcher } from './ProjectSwitcher';
import { Link, useLocation } from '../router';
import { focusFromLocation, useFocusProject } from '../focus';
import { useStore, useTick } from '../store';
import { cx, formatClock, timerElapsed } from '../util';
import { projectVars } from '../theme';

export function PixelMark({ size = 22 }: { size?: number }) {
  // 8x8 pixel assistant face
  const px = [
    '.######.',
    '#......#',
    '#.##.##.',
    '#.##.##.',
    '#......#',
    '#..##..#',
    '#......#',
    '.######.',
  ];
  return (
    <svg width={size} height={size} viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true">
      {px.flatMap((row, y) =>
        [...row].map((c, x) => (c === '#' ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="currentColor" /> : null)),
      )}
    </svg>
  );
}

const NAV = [
  { to: '/projects', label: 'Projects', match: 'projects' },
  { to: '/tasks', label: 'Tasks', match: 'tasks' },
  { to: '/timer', label: 'Timer', match: 'timer' },
];

export function TopBar() {
  const { app, timer, project, dark, setUi, pauseTimer, resumeTimer, stopTimer, tasks, spaceId } = useStore();
  const { parts, query } = useLocation();
  useTick(!!timer?.running);
  const section = parts[0];
  const here = location.pathname + location.search;
  useEffect(() => focusFromLocation(parts, query), [here]); // eslint-disable-line react-hooks/exhaustive-deps
  const focusId = useFocusProject();
  // The project you're in, unless it's gone, archived, or outside the space in view.
  const fp = focusId ? project(focusId) : undefined;
  const crumbProject = fp && fp.status !== 'archived' && (!spaceId || fp.spaceId === spaceId) ? fp : undefined;
  const nav = NAV.map((n) => {
    if (!crumbProject) return n;
    const id = encodeURIComponent(crumbProject.id);
    if (n.match === 'projects') return { ...n, to: `/projects/${id}` };
    if (n.match === 'tasks') return { ...n, to: `/tasks/${id}` };
    if (n.match === 'timer') return { ...n, to: `/timer?project=${id}` };
    return n;
  });
  const tp = timer ? project(timer.projectId) : undefined;
  const tt = timer?.taskId ? tasks.find((t) => t.id === timer.taskId) : undefined;
  const update = useUpdates();

  return (
    <header className="topbar">
      <div className="topbar-left">
        <Link to="/" className="brand" title="Home">
          <PixelMark />
        </Link>
        <span className="crumb-sep" />
        <SpaceSwitcher />
        {crumbProject && (
          <>
            <span className="crumb-slash">/</span>
            <ProjectSwitcher current={crumbProject} />
          </>
        )}
        <nav className="topnav">
          {nav.map((n) => (
            <Link key={n.to} to={n.to} className={cx('topnav-item', section === n.match && 'active')}>
              {n.label}
            </Link>
          ))}
        </nav>
      </div>
      <div className="topbar-right">
        {update?.status === 'ready' && (
          <button className="update-pill" onClick={() => updates.install()} title={`Restart to update from v${update.current} to v${update.version}`}>
            <ArrowUpCircle size={14} /> Update ready · Restart
          </button>
        )}
        {timer && tp && (
          <div className={cx('timer-pill', timer.running && 'running')} style={projectVars(tp.color, dark)}>
            <Link to={crumbProject ? `/timer?project=${encodeURIComponent(crumbProject.id)}` : '/timer'} className="timer-pill-main" title={tt ? `${tt.id} ${tt.title}` : tp.name}>
              <span className="timer-pill-dot" />
              <span className="timer-pill-name">{tt ? tt.title : tp.name}</span>
              <span className="mono">{formatClock(timerElapsed(timer))}</span>
            </Link>
            <button className="icon-btn sm" onClick={timer.running ? pauseTimer : resumeTimer} title={timer.running ? 'Pause' : 'Resume'}>
              {timer.running ? <Pause size={14} /> : <Play size={14} />}
            </button>
            <button className="icon-btn sm" onClick={stopTimer} title="Stop and save">
              <Square size={13} />
            </button>
          </div>
        )}
        {/* Today always spans every project, so it sits apart from the project-scoped tabs. */}
        <Link to="/today" className={cx('topnav-item today-link', section === 'today' && 'active')} title="Everything planned or due today, across all projects">
          <CalendarDays size={14} />
          <span className="today-label">Today</span>
        </Link>
        <button className="search-btn" onClick={() => setUi({ command: true })}>
          <Search size={14} />
          <span>Search or run a command</span>
          <kbd>Ctrl K</kbd>
        </button>
        <Link to="/settings" className={cx('icon-btn', section === 'settings' && 'active')} title="Settings">
          <Settings size={16} />
        </Link>
      </div>
    </header>
  );
}
