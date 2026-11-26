import { useMemo, useState } from 'react';
import { Code2, Plus } from 'lucide-react';
import { useStore, useTasksByProject } from '../store';
import { navigate } from '../router';
import { projectVars } from '../theme';
import { addDays, entryMs, formatDuration, toDateKey, cx } from '../util';
import { startOfWeek } from '../../../src/core/dates';
import type { Project } from '../api';
import { Segmented } from '../components/ui';

/** 30-day activity grid (time tracked + tasks completed), like a habit tracker. */
function ActivityGrid({ project }: { project: Project }) {
  const { recentEntries, tasks, today } = useStore();
  const cells = useMemo(() => {
    const score = new Map<string, number>();
    for (const e of recentEntries) {
      if (e.projectId !== project.id) continue;
      const d = toDateKey(new Date(e.start));
      score.set(d, (score.get(d) ?? 0) + entryMs(e) / 3_600_000);
    }
    for (const t of tasks) {
      if (t.projectId !== project.id || !t.completedAt) continue;
      const d = toDateKey(new Date(t.completedAt));
      score.set(d, (score.get(d) ?? 0) + 0.75);
    }
    return Array.from({ length: 30 }, (_, i) => {
      const d = addDays(today, i - 29);
      const v = score.get(d) ?? 0;
      return { d, level: v === 0 ? 0 : v < 1 ? 1 : v < 3 ? 2 : 3 };
    });
  }, [recentEntries, tasks, today, project.id]);
  return (
    <div className="activity" aria-label="Last 30 days">
      {cells.map((c) => (
        <span key={c.d} className={`cell l${c.level}`} title={c.d} />
      ))}
    </div>
  );
}

export function ProjectCard({ project }: { project: Project }) {
  const s = useStore();
  const byProject = useTasksByProject();
  const tasks = byProject.get(project.id) ?? [];
  const open = tasks.filter((t) => t.status !== 'done');
  const today = open.filter((t) => (t.plannedDate && t.plannedDate <= s.today) || (t.deadline && t.deadline <= s.today)).length;
  const week = startOfWeek(s.today);
  const weekMs = s.recentEntries.filter((e) => e.projectId === project.id && toDateKey(new Date(e.start)) >= week).reduce((a, e) => a + entryMs(e), 0);

  return (
    <div className={cx('pcard', project.status !== 'active' && 'dim')} style={projectVars(project.color, s.dark)} onClick={() => navigate(`/projects/${project.id}`)}>
      <div className="pcard-head">
        <h3>{project.name}</h3>
        <span className="pcard-key mono">{project.key}</span>
      </div>
      <p className="pcard-summary">{project.summary || (project.codebasePath ? project.codebasePath : 'No summary yet')}</p>
      <div className="pcard-bottom">
        <button
          className="pill"
          onClick={(e) => {
            e.stopPropagation();
            navigate(`/tasks/${project.id}`);
          }}
        >
          Open board
        </button>
        <ActivityGrid project={project} />
      </div>
      <div className="pcard-foot">
        <span>{open.length} open</span>
        {today > 0 && <span>· {today} for today</span>}
        {weekMs > 0 && <span>· {formatDuration(weekMs)} this week</span>}
        <span className="grow" />
        {project.codebasePath && <Code2 size={14} />}
      </div>
    </div>
  );
}

export function Projects() {
  const s = useStore();
  const [filter, setFilter] = useState<'active' | 'paused' | 'archived'>('active');
  const list = s.projects.filter((p) => p.status === filter);
  return (
    <div className="stage scroll dotgrid">
      <div className="page">
        <div className="page-head">
          <div>
            <h1 className="display">Projects</h1>
            <p className="muted">Each project is a hub: code, Claude sessions, docs, tasks and time.</p>
          </div>
          <div className="page-head-actions">
            <Segmented
              size="sm"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'active', label: 'Active' },
                { value: 'paused', label: 'Paused' },
                { value: 'archived', label: 'Archived' },
              ]}
            />
            <button className="btn filled" onClick={() => s.setUi({ newProject: true })}>
              <Plus size={15} /> New project
            </button>
          </div>
        </div>
        <div className="pgrid">
          {list.map((p) => (
            <ProjectCard key={p.id} project={p} />
          ))}
          {filter === 'active' && (
            <button className="pcard new" onClick={() => s.setUi({ newProject: true })}>
              <Plus size={22} />
              <span>New project</span>
            </button>
          )}
        </div>
        {filter !== 'active' && !list.length && <p className="muted center">No {filter} projects.</p>}
      </div>
    </div>
  );
}
