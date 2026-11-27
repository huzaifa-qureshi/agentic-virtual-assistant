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
      <p className="pcard-summary">{project.summary || project.codebasePath || 'No summary yet'}</p>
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
        {project.codebases.length > 0 && (
          <span className="pcard-code" title={project.codebases.map((c) => c.path).join('\n')}>
            <Code2 size={14} />
            {project.codebases.length > 1 && project.codebases.length}
          </span>
        )}
      </div>
    </div>
  );
}

function ProjectGrid({ projects, onNew }: { projects: Project[]; onNew?: () => void }) {
  return (
    <div className="pgrid">
      {projects.map((p) => (
        <ProjectCard key={p.id} project={p} />
      ))}
      {onNew && (
        <button className="pcard new" onClick={onNew}>
          <Plus size={22} />
          <span>New project</span>
        </button>
      )}
    </div>
  );
}

export function Projects() {
  const s = useStore();
  const [filter, setFilter] = useState<'active' | 'paused' | 'archived'>('active');
  const list = s.projects.filter((p) => p.status === filter);
  const space = s.spaces.find((x) => x.id === s.spaceId);
  const newIn = (spaceId: string | null) => () => s.setUi({ newProject: { spaceId } });
  // With "All projects" selected and spaces in use, show each space as its own group.
  const groups =
    !s.spaceId && s.spaces.length
      ? [...s.spaces.map((sp) => ({ space: sp, items: list.filter((p) => p.spaceId === sp.id) })), { space: null, items: list.filter((p) => !p.spaceId || !s.spaces.some((x) => x.id === p.spaceId)) }].filter(
          (g) => g.items.length || filter === 'active',
        )
      : null;
  return (
    <div className="stage scroll dotgrid">
      <div className="page">
        <div className="page-head">
          <div>
            <h1 className="display">{space?.name ?? 'Projects'}</h1>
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
            <button className="btn filled" onClick={newIn(s.spaceId)}>
              <Plus size={15} /> New project
            </button>
          </div>
        </div>
        {groups ? (
          groups.map((g) => (
            <section key={g.space?.id ?? 'none'} className="pgroup">
              <button className="pgroup-head" onClick={() => g.space && s.setSpace(g.space.id)} disabled={!g.space}>
                {g.space ? <span className="space-dot" style={projectVars(g.space.color, s.dark)} /> : <span className="space-dot none" />}
                <h2>{g.space?.name ?? 'No space'}</h2>
                <span className="pgroup-count">{g.items.length}</span>
              </button>
              <ProjectGrid projects={g.items} onNew={filter === 'active' ? newIn(g.space?.id ?? null) : undefined} />
            </section>
          ))
        ) : (
          <ProjectGrid projects={list} onNew={filter === 'active' ? newIn(s.spaceId) : undefined} />
        )}
        {filter !== 'active' && !list.length && <p className="muted center">No {filter} projects.</p>}
      </div>
    </div>
  );
}
