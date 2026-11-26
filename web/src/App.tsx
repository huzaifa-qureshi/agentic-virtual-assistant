import { Download, RefreshCw } from 'lucide-react';
import { BROWSER_SUPPORTED, MODE } from './api';
import { DOWNLOAD_URL } from './links';
import { useStore } from './store';
import { useLocation } from './router';
import { TopBar, PixelMark } from './components/TopBar';
import { CommandPalette } from './components/CommandBox';
import { TaskSheet } from './components/TaskSheet';
import { NewProjectDialog, NewTaskDialog } from './components/Dialogs';
import { Toasts } from './components/ui';
import { Setup } from './pages/Setup';
import { Home } from './pages/Home';
import { Projects } from './pages/Projects';
import { ProjectHub } from './pages/ProjectHub';
import { Tasks } from './pages/Tasks';
import { Today } from './pages/Today';
import { Timer } from './pages/Timer';
import { Settings } from './pages/Settings';

function Routes() {
  const { parts } = useLocation();
  const [a, b] = parts;
  switch (a) {
    case undefined:
      return <Home />;
    case 'projects':
      return b ? <ProjectHub id={b} /> : <Projects />;
    case 'tasks':
      return <Tasks projectId={b} />;
    case 'today':
      return <Today />;
    case 'timer':
      return <Timer />;
    case 'settings':
      return <Settings />;
    default:
      return <Home />;
  }
}

/** Firefox, Safari and mobile browsers can't open a local folder, which the web app needs. */
function OpenInChrome() {
  const copyLink = () => navigator.clipboard?.writeText(location.href).catch(() => {});
  return (
    <div className="shell">
      <div className="splash unsupported">
        <PixelMark size={44} />
        <h2 className="display">Open Personal VA in Chrome or Edge</h2>
        <p className="muted">
          Personal VA keeps your projects and tasks as files in a folder on your computer. Opening a local folder from a web page only works in Chrome and
          Microsoft Edge on a computer, so this browser can't run it.
        </p>
        <div className="unsupported-actions">
          <button className="btn filled" onClick={copyLink}>
            Copy this link
          </button>
          <a className="btn outline" href={DOWNLOAD_URL} target="_blank" rel="noopener">
            <Download size={14} /> Get the Windows app
          </a>
        </div>
        <p className="muted small">Paste the link into Chrome or Edge, or install the desktop app, which works with any browser.</p>
      </div>
    </div>
  );
}

export function App() {
  const s = useStore();
  const desktop = !!window.vaDesktop;

  if (MODE === 'browser' && !BROWSER_SUPPORTED) return <OpenInChrome />;

  if (s.status === 'loading') {
    return (
      <div className="splash">
        <PixelMark size={40} />
      </div>
    );
  }
  if (s.status === 'offline') {
    return (
      <div className={desktop ? 'shell desktop' : 'shell'}>
        <div className="drag-strip" />
        <div className="splash">
          <PixelMark size={40} />
          <h2 className="display">{MODE === 'browser' ? "Couldn't open your workspace folder" : "The Personal VA runtime isn't running"}</h2>
          <p className="muted">
            {MODE === 'browser'
              ? 'The folder may have been moved, or Chrome no longer allows access to it.'
              : 'Open the Personal VA desktop app (or run “npm start”). This page reconnects automatically.'}
          </p>
          <button className="btn tonal" onClick={() => s.reloadAll()}>
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      </div>
    );
  }
  if (s.status === 'setup') {
    return (
      <div className={desktop ? 'shell desktop' : 'shell'}>
        <div className="drag-strip" />
        <Setup />
        <Toasts />
      </div>
    );
  }
  return (
    <div className={desktop ? 'shell desktop' : 'shell'}>
      <TopBar />
      <main className="main">
        <Routes />
      </main>
      <CommandPalette />
      <TaskSheet />
      <NewProjectDialog />
      <NewTaskDialog />
      <Toasts />
    </div>
  );
}
