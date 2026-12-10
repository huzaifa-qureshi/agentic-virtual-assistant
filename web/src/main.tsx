import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource/zilla-slab/500.css';
import '@fontsource/zilla-slab/600.css';
import '@fontsource/zilla-slab/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/silkscreen/400.css';
import './styles.css';
import { StoreProvider } from './store';
import { App } from './App';
import { MiniTimer } from './pages/MiniTimer';

// /mini is the desktop app's pop-out timer window: the same store, just the timer.
const mini = location.pathname === '/mini';
if (mini) document.documentElement.classList.add('mini-window');

createRoot(document.getElementById('root')!).render(<StoreProvider>{mini ? <MiniTimer /> : <App />}</StoreProvider>);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
