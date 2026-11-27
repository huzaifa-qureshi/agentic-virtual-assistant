import { useEffect, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { useStore } from '../store';
import { navigate } from '../router';
import { projectVars } from '../theme';
import { cx } from '../util';
import { Kanban } from '../components/Kanban';
import { Empty } from '../components/ui';

export function Tasks({ projectId }: { projectId?: string }) {
  const s = useStore();
  const [search, setSearch] = useState('');
  const active = s.projects.filter((p) => p.status !== 'archived');
  const current = projectId ? s.project(projectId) : undefined;
  // A project's board shows that project's space.
  useEffect(() => {
    if (current && s.spaceId && s.spaceId !== (current.spaceId ?? null)) s.setSpace(current.spaceId ?? null);
  }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="stage tasks-stage" style={current ? projectVars(current.color, s.dark) : undefined}>
      <div className="tasks-head">
        <div className="project-tabs">
          <button className={cx('ptab', !projectId && 'on')} onClick={() => navigate('/tasks')}>
            All projects
          </button>
          {active.map((p) => (
            <button key={p.id} className={cx('ptab', projectId === p.id && 'on')} style={projectVars(p.color, s.dark)} onClick={() => navigate(`/tasks/${p.id}`)}>
              <span className="pchip-dot" />
              {p.name}
            </button>
          ))}
        </div>
        <div className="tasks-tools">
          <label className="search-field">
            <Search size={14} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter tasks" />
          </label>
          <button className="btn filled" onClick={() => s.setUi({ newTask: { projectId } })}>
            <Plus size={15} /> New task
          </button>
        </div>
      </div>
      {active.length ? (
        <Kanban projectId={projectId} search={search} />
      ) : (
        <Empty title="No projects yet">
          Tasks live inside projects.
          <div style={{ marginTop: 12 }}>
            <button className="btn filled" onClick={() => s.setUi({ newProject: true })}>
              <Plus size={14} /> New project
            </button>
          </div>
        </Empty>
      )}
    </div>
  );
}
