// Personal VA desktop shell: runs the local runtime in-process and shows the UI.
// The same runtime also serves Chrome (PWA) at http://localhost:4777 while the app is open.
const { app, BrowserWindow, Tray, Menu, Notification, dialog, ipcMain, nativeImage, shell } = require('electron');
const http = require('node:http');
const path = require('node:path');
const { createTimerControls } = require('./timer.cjs');

const PORT = Number(process.env.VA_PORT) || 4777;
const ROOT = path.join(__dirname, '..');
let win = null;
let tray = null;
let timer = null; // tray + mini timer controls
let quitting = false;
let runtimeUrl = `http://localhost:${PORT}`;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
  app.whenReady().then(boot);
}

function ping(url) {
  return new Promise((resolve) => {
    const req = http.get(`${url}/api/state`, { headers: { 'x-va-client': '1' } }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function startRuntime() {
  try {
    const { startServer } = require(path.join(ROOT, 'dist', 'server.cjs'));
    const s = await startServer({ port: PORT, staticDir: path.join(ROOT, 'dist', 'web') });
    runtimeUrl = s.url;
  } catch (err) {
    // Another Personal VA runtime (e.g. `npm start`) already owns the port: just use it.
    if (err && err.code === 'EADDRINUSE' && (await ping(runtimeUrl))) return;
    dialog.showErrorBox('Personal VA could not start', String(err && err.stack ? err.stack : err));
    app.exit(1);
  }
}

function icon(size) {
  const img = nativeImage.createFromPath(path.join(ROOT, 'build', 'icon.png'));
  return size ? img.resize({ width: size, height: size }) : img;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: '#121216',
    title: 'Personal VA',
    icon: icon(),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#121216', symbolColor: '#c9c8d4', height: 50 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.once('ready-to-show', () => win.show());
  win.loadURL(runtimeUrl);

  // Links to other sites open in the default browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  // Compare origins, not prefixes: "http://localhost:4777@evil.example/" starts with the runtime URL.
  const sameApp = (url) => {
    try {
      return new URL(url).origin === new URL(runtimeUrl).origin;
    } catch {
      return false;
    }
  };
  win.webContents.on('will-navigate', (e, url) => {
    if (!sameApp(url)) {
      e.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });

  // Closing hides to the tray so the runtime keeps serving the browser and agents.
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
}

function showWindow() {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// ---------- updates (installed app only; new versions come from GitHub Releases) ----------

// The GitHub repo comes from package.json "repository", so a fork's build links to the fork's releases.
function repoUrl() {
  try {
    const r = require('../package.json').repository;
    const m = /github\.com[/:]([^/]+)\/([^/#]+?)(?:\.git)?(?:#.*)?$/.exec((typeof r === 'string' ? r : r && r.url) || '');
    return m ? `https://github.com/${m[1]}/${m[2]}` : null;
  } catch {
    return null;
  }
}
const REPO_URL = repoUrl();
const RELEASES_URL = REPO_URL ? `${REPO_URL}/releases/latest` : null;
const openReleases = () => RELEASES_URL && shell.openExternal(RELEASES_URL);
// The portable exe can't replace itself; dev runs have nothing to update.
const canAutoUpdate = app.isPackaged && !process.env.PORTABLE_EXECUTABLE_DIR;
let update = { status: canAutoUpdate ? 'idle' : app.isPackaged ? 'unsupported' : 'dev', current: app.getVersion(), version: null, progress: 0, error: null };
let updater = null;

function setUpdate(patch) {
  const statusChanged = patch.status && patch.status !== update.status;
  update = { ...update, ...patch };
  if (win && !win.isDestroyed()) win.webContents.send('va:update', update);
  if (statusChanged) refreshTray();
}

function checkForUpdates() {
  if (!updater || update.status === 'downloading' || update.status === 'ready') return;
  updater.checkForUpdates().catch(() => {});
}

function installUpdate() {
  if (!updater || update.status !== 'ready') return;
  quitting = true;
  // Silent install, then start the new version.
  updater.quitAndInstall(true, true);
}

function setupUpdates() {
  if (!canAutoUpdate) return;
  try {
    ({ autoUpdater: updater } = require('electron-updater'));
  } catch {
    return;
  }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true; // if you never click "Restart", it installs on the next quit
  updater.on('checking-for-update', () => setUpdate({ status: 'checking', error: null }));
  updater.on('update-not-available', () => setUpdate({ status: 'none' }));
  updater.on('update-available', (info) => setUpdate({ status: 'downloading', version: info.version, progress: 0 }));
  updater.on('download-progress', (p) => setUpdate({ status: 'downloading', progress: Math.round(p.percent || 0) }));
  updater.on('update-downloaded', (info) => {
    setUpdate({ status: 'ready', version: info.version, progress: 100 });
    if (Notification.isSupported()) {
      const n = new Notification({ title: 'Personal VA update ready', body: `Version ${info.version} is downloaded. Restart Personal VA to use it.`, icon: icon() });
      n.on('click', showWindow);
      n.show();
    }
  });
  // Offline, rate-limited, or no release yet: stay quiet and try again later.
  updater.on('error', (err) => setUpdate({ status: 'error', error: String((err && err.message) || err).split('\n')[0] }));
  setTimeout(checkForUpdates, 15_000);
  setInterval(checkForUpdates, 4 * 60 * 60 * 1000);
}

function trayTemplate() {
  const items = [];
  if (update.status === 'ready') items.push({ label: `Restart to update (v${update.version})`, click: installUpdate }, { type: 'separator' });
  return items;
}

// Windows builds the menu fresh on each right-click, so the timer line shows the current time.
const freshMenu = process.platform === 'win32';

function refreshTray() {
  if (!tray) return;
  tray.setImage(timer.trayImage());
  tray.setToolTip(timer.trayTooltip());
  if (!freshMenu) tray.setContextMenu(buildTrayMenu());
}

function createTray() {
  tray = new Tray(timer.trayImage());
  tray.setToolTip(timer.trayTooltip());
  if (freshMenu) tray.on('right-click', () => tray.popUpContextMenu(buildTrayMenu()));
  else tray.setContextMenu(buildTrayMenu());
  tray.on('click', showWindow);
  // Keep the hover text's elapsed time current.
  setInterval(() => tray.setToolTip(timer.trayTooltip()), 15_000);
}

function buildTrayMenu() {
  return Menu.buildFromTemplate([
      ...trayTemplate(),
      ...timer.menuItems(),
      { label: 'Mini timer', type: 'checkbox', checked: timer.miniState().open, click: () => timer.toggleMini() },
      { type: 'separator' },
      { label: 'Open Personal VA', click: showWindow },
      { label: 'Open in browser', click: () => shell.openExternal(runtimeUrl) },
      { type: 'separator' },
      {
        label: 'Start with Windows',
        type: 'checkbox',
        checked: app.getLoginItemSettings().openAtLogin,
        click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--hidden'] }),
      },
      { type: 'separator' },
      {
        label: canAutoUpdate ? 'Check for updates' : 'Download the latest version',
        click: () => (canAutoUpdate ? checkForUpdates() : openReleases()),
      },
      {
        label: 'Quit',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]);
}

async function boot() {
  Menu.setApplicationMenu(null);
  ipcMain.handle('va:pick-folder', async (_e, title, startPath) => {
    const opts = { title: title || 'Choose a folder', properties: ['openDirectory', 'createDirectory'] };
    if (typeof startPath === 'string' && startPath && require('node:fs').existsSync(startPath)) opts.defaultPath = startPath;
    const r = await dialog.showOpenDialog(win, opts);
    return r.canceled ? null : r.filePaths[0] || null;
  });
  ipcMain.handle('va:update-state', () => update);
  ipcMain.on('va:update-check', () => checkForUpdates());
  ipcMain.on('va:update-install', () => installUpdate());
  ipcMain.on('va:update-download-page', () => openReleases());
  ipcMain.on('va:titlebar', (e, bg, fg) => {
    try {
      // Only the main window has a title bar overlay.
      if (win && e.sender === win.webContents && /^#[0-9a-f]{6}$/i.test(bg) && /^#[0-9a-f]{6}$/i.test(fg)) win.setTitleBarOverlay({ color: bg, symbolColor: fg });
    } catch {}
  });
  ipcMain.handle('va:mini-state', () => timer.miniState());
  ipcMain.on('va:mini-toggle', () => timer.toggleMini());
  ipcMain.on('va:mini-hide', () => timer.hideMini());
  ipcMain.handle('va:mini-pin', (_e, on) => timer.setPinned(!!on));
  ipcMain.on('va:open-main', () => showWindow());
  await startRuntime();
  timer = createTimerControls({
    runtimeUrl: () => runtimeUrl,
    baseIcon: icon(),
    preload: path.join(__dirname, 'preload.cjs'),
    isQuitting: () => quitting,
    showMain: showWindow,
    onChange: refreshTray,
  });
  createTray();
  timer.start();
  setupUpdates();
  if (!process.argv.includes('--hidden')) showWindow();
}

app.on('before-quit', () => {
  quitting = true;
});
app.on('window-all-closed', () => {
  // Stay in the tray.
});
