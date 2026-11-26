import { useMemo } from 'react';
import { useStore } from '../store';
import { PixelBackdrop } from '../components/PixelBackdrop';
import { CommandBox } from '../components/CommandBox';
import { Link } from '../router';
import { buildDailyPlan } from '../../../src/core/daily';
import { startOfWeek } from '../../../src/core/dates';
import { entryMs, formatDuration, greeting, longDate, toDateKey } from '../util';

export function Home() {
  const s = useStore();
  const plan = useMemo(() => buildDailyPlan(s.tasks, s.today), [s.tasks, s.today]);
  const week = startOfWeek(s.today);
  const weekMs = s.recentEntries.filter((e) => toDateKey(new Date(e.start)) >= week).reduce((a, e) => a + entryMs(e), 0);
  const todayCount = plan.today.length + plan.overdue.length;

  return (
    <div className="stage home">
      <PixelBackdrop themeKey={`${s.settings.accent}-${s.dark}`} />
      <div className="home-center">
        <div className="home-greeting">
          <div className="pixel-label">{longDate(s.today)}</div>
          <h1 className="display">{greeting()}.</h1>
        </div>
        <CommandBox autoFocus />
        <div className="home-stats">
          <Link to="/today" className="stat-chip">
            <b>{todayCount}</b> for today
          </Link>
          {plan.overdue.length > 0 && (
            <Link to="/today" className="stat-chip warn">
              <b>{plan.overdue.length}</b> overdue
            </Link>
          )}
          <Link to="/timer" className="stat-chip">
            <b>{formatDuration(weekMs)}</b> this week
          </Link>
          <Link to="/projects" className="stat-chip">
            <b>{s.projects.filter((p) => p.status === 'active').length}</b> active projects
          </Link>
        </div>
      </div>
    </div>
  );
}
