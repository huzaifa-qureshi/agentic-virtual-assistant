// Personal VA desktop shell: runs the local runtime in-process and shows the UI.
// The same runtime also serves Chrome (PWA) at http://localhost:4777 while the app is open.
const { app, BrowserWindow, Tray, Menu, dialog, ipcMain, nativeImage, shell } = require('electron');
const http = require('node:http');
const path = require('node:path');

const PORT = Number(process.env.VA_PORT) || 4777;
const ROOT = path.join(__dirname, '..');
let win = null;
let tray = null;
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
    const req = http.get(`${url}/api/state`, (res) => {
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
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(runtimeUrl)) {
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

function createTray() {
  tray = new Tray(icon(16));
  tray.setToolTip('Personal VA');
  tray.setContextMenu(
    Menu.buildFromTemplate([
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
        label: 'Quit',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on('click', showWindow);
}

async function boot() {
  Menu.setApplicationMenu(null);
  ipcMain.handle('va:pick-folder', async (_e, title, startPath) => {
    const opts = { title: title || 'Choose a folder', properties: ['openDirectory', 'createDirectory'] };
    if (typeof startPath === 'string' && startPath && require('node:fs').existsSync(startPath)) opts.defaultPath = startPath;
    const r = await dialog.showOpenDialog(win, opts);
    return r.canceled ? null : r.filePaths[0] || null;
  });
  ipcMain.on('va:titlebar', (_e, bg, fg) => {
    try {
      if (win && /^#[0-9a-f]{6}$/i.test(bg) && /^#[0-9a-f]{6}$/i.test(fg)) win.setTitleBarOverlay({ color: bg, symbolColor: fg });
    } catch {}
  });
  await startRuntime();
  createTray();
  if (!process.argv.includes('--hidden')) showWindow();
}

app.on('before-quit', () => {
  quitting = true;
});
app.on('window-all-closed', () => {
  // Stay in the tray.
});
