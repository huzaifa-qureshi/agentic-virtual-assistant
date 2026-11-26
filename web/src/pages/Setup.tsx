import { useState } from 'react';
import { ArrowRight, FolderOpen, History } from 'lucide-react';
import { api } from '../api';
import { useStore } from '../store';
import { PixelBackdrop } from '../components/PixelBackdrop';
import { PixelMark } from '../components/TopBar';
import { browseFolder } from '../components/Dialogs';
import { basename } from '../util';

export function Setup() {
  const s = useStore();
  const [path, setPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choose = async (p: string) => {
    if (!p.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.selectWorkspace(p.trim());
      await s.reloadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="setup">
      <PixelBackdrop themeKey={`${s.settings.accent}-${s.dark}`} />
      <div className="setup-card">
        <div className="setup-mark">
          <PixelMark size={36} />
        </div>
        <h1 className="display">Choose your workspace</h1>
        <p className="muted">
          Pick a folder on this computer. Personal VA keeps everything there as plain files (projects, tasks, docs and timesheets) so you own it, and your
          coding agents can read it too. Nothing goes to the cloud.
        </p>
        <button
          className="setup-pick"
          disabled={busy}
          onClick={async () => {
            try {
              const p = await browseFolder('Choose a folder for your Personal VA workspace');
              if (p) {
                setPath(p);
                choose(p);
              }
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
            }
          }}
        >
          <FolderOpen size={18} />
          <span>
            <b>Select a folder</b>
            <small>An empty folder, or an existing Personal VA workspace</small>
          </span>
          <ArrowRight size={16} />
        </button>
        <div className="setup-or">or type a path</div>
        <form
          className="path-input"
          onSubmit={(e) => {
            e.preventDefault();
            choose(path);
          }}
        >
          <input className="input" value={path} onChange={(e) => setPath(e.target.value)} placeholder={'D:\\Work\\Personal VA'} spellCheck={false} />
          <button className="btn filled" disabled={!path.trim() || busy}>
            Use folder
          </button>
        </form>
        {error && <div className="error-text">{error}</div>}
        {!!s.app?.recent.length && (
          <div className="setup-recent">
            <div className="field-label">
              <History size={12} /> Recent
            </div>
            {s.app.recent.map((r) => (
              <button key={r} className="recent-item" onClick={() => choose(r)} disabled={busy}>
                <b>{basename(r)}</b>
                <span className="mono">{r}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
