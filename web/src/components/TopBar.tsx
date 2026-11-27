import { ArrowUpCircle, Pause, Play, Search, Settings, Square } from 'lucide-react';
import { updates, useUpdates } from '../updates';
import { SpaceSwitcher } from './SpaceSwitcher';
import { Link, useLocation } from '../router';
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
  { to: '/today', label: 'Today', match: 'today' },
  { to: '/timer', label: 'Timer', match: 'timer' },
];

export function TopBar() {
  const { app, timer, project, dark, setUi, pauseTimer, resumeTimer, stopTimer, tasks } = useStore();
  const { parts } = useLocation();
  useTick(!!timer?.running);
  const section = parts[0];
  const crumbProject = (section === 'projects' || section === 'tasks') && parts[1] ? project(parts[1]) : undefined;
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
            <Link to={`/projects/${crumbProject.id}`} className="crumb" style={projectVars(crumbProject.color, dark)}>
              <span className="crumb-dot project" />
              {crumbProject.name}
            </Link>
          </>
        )}
        <nav className="topnav">
          {NAV.map((n) => (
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
            <Link to="/timer" className="timer-pill-main" title={tt ? `${tt.id} ${tt.title}` : tp.name}>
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
