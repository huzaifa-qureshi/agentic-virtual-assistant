import { RefreshCw } from 'lucide-react';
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

export function App() {
  const s = useStore();
  const desktop = !!window.vaDesktop;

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
          <h2 className="display">The Personal VA runtime isn't running</h2>
          <p className="muted">Open the Personal VA desktop app (or run “npm start”). This page reconnects automatically.</p>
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
