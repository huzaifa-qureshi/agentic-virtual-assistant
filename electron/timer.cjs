// Timer controls outside the main window: the tray (icon, tooltip, menu) and the pop-out mini timer.
// Everything goes through the runtime's HTTP API, so it works the same whether the runtime runs in this
// process or in another one (`npm start`), and timers started by agents over MCP show up here too.
const { app, BrowserWindow, Notification, nativeImage, screen, shell } = require('electron');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const MINI_W = 300;
const MINI_H = 104;

function formatClock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

function formatDuration(ms) {
  const totalMin = Math.round(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

function elapsed(t, now = Date.now()) {
  if (!t) return 0;
  return t.accumulatedMs + (t.running && t.segmentStart ? now - new Date(t.segmentStart).getTime() : 0);
}

/** Windows menus read "&" as a mnemonic marker. */
const menuText = (s) => (process.platform === 'win32' ? String(s).replace(/&/g, '&&') : String(s));

/**
 * @param {object} o
 * @param {() => string} o.runtimeUrl  the runtime's base URL (http://localhost:PORT)
 * @param {Electron.NativeImage} o.baseIcon  the app icon, full size
 * @param {string} o.preload  preload script for the mini window
 * @param {() => boolean} o.isQuitting
 * @param {() => void} o.showMain  shows the main window
 * @param {() => void} o.onChange  called when the timer, projects or the mini window change
 */
function createTimerControls(o) {
  let timer = null;
  let projects = [];
  let taskTitle = null; // title of the running timer's task
  let lastProjectId = null;
  let connected = false;

  // ---------- runtime API ----------

  function request(method, url, body) {
    // 127.0.0.1 rather than "localhost": the runtime listens on IPv4 only.
    const base = new URL(o.runtimeUrl().replace('//localhost', '//127.0.0.1'));
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    return new Promise((resolve, reject) => {
      const req = http.request(
        { host: base.hostname, port: base.port, path: `/api${url}`, method, headers: { 'x-va-client': '1', ...(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}) } },
        (res) => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', (c) => (text += c));
          res.on('end', () => {
            let json = null;
            try {
              json = text ? JSON.parse(text) : null;
            } catch {}
            if (res.statusCode >= 200 && res.statusCode < 300) resolve(json);
            else reject(Object.assign(new Error((json && json.error) || `HTTP ${res.statusCode}`), { status: res.statusCode }));
          });
        },
      );
      req.on('error', reject);
      req.setTimeout(5000, () => req.destroy(new Error('The Personal VA runtime did not answer.')));
      if (data) req.write(data);
      req.end();
    });
  }

  let refreshing = null;
  let again = false;
  async function refresh() {
    if (refreshing) {
      again = true;
      return refreshing;
    }
    refreshing = (async () => {
      do {
        again = false;
        const [t, ps] = await Promise.all([request('GET', '/timer').catch(() => null), request('GET', '/projects').catch(() => [])]);
        if (timer && !t) lastProjectId = timer.projectId;
        if (t && (!timer || t.taskId !== timer.taskId || t.projectId !== timer.projectId)) taskTitle = null;
        timer = t;
        projects = Array.isArray(ps) ? ps.filter((p) => p.status !== 'archived') : [];
        if (t) lastProjectId = t.projectId;
        if (t && t.taskId && !taskTitle) {
          const tasks = await request('GET', `/tasks?project=${encodeURIComponent(t.projectId)}`).catch(() => []);
          taskTitle = (Array.isArray(tasks) && tasks.find((x) => x.id === t.taskId)?.title) || null;
        }
        if (!lastProjectId) {
          // First run: carry on with the project of the latest time entry.
          const today = new Date();
          const from = new Date(today.getTime() - 30 * 86_400_000);
          const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
          const entries = await request('GET', `/time/entries?from=${key(from)}&to=${key(today)}`).catch(() => []);
          const latest = Array.isArray(entries) ? entries.reduce((a, e) => (!a || e.start > a.start ? e : a), null) : null;
          if (latest) lastProjectId = latest.projectId;
        }
      } while (again);
    })().finally(() => {
      refreshing = null;
    });
    await refreshing;
    o.onChange();
  }

  // Live updates: the runtime's event stream fires on every change in the workspace folder.
  let debounce = null;
  let retry = null;
  const soon = () => {
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(() => refresh().catch(() => {}), 200);
  };
  function listen() {
    retry = null;
    const base = new URL(o.runtimeUrl().replace('//localhost', '//127.0.0.1'));
    const reconnect = () => {
      if (connected) {
        connected = false;
        soon();
      }
      if (!retry) retry = setTimeout(listen, 3000);
    };
    const req = http.get({ host: base.hostname, port: base.port, path: '/api/events', headers: { Accept: 'text/event-stream' } }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        return reconnect();
      }
      connected = true;
      res.setEncoding('utf8');
      let buf = '';
      res.on('data', (chunk) => {
        buf += chunk;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          if (/^event: (hello|change|workspace)$/m.test(block)) soon();
        }
      });
      res.on('end', reconnect);
      res.on('error', reconnect);
    });
    req.on('error', reconnect);
  }

  async function act(fn, done) {
    try {
      const r = await fn();
      if (done) done(r);
    } catch (err) {
      notify('Timer', String((err && err.message) || err));
    }
    await refresh().catch(() => {});
  }

  function notify(title, body) {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title, body, icon: o.baseIcon, silent: true });
    n.on('click', o.showMain);
    n.show();
  }

  const projectName = (id) => projects.find((p) => p.id === id)?.name ?? id;

  const actions = {
    start: (projectId) => act(() => request('POST', '/timer/start', { projectId })),
    pause: () => act(() => request('POST', '/timer/pause', {})),
    resume: () => act(() => request('POST', '/timer/resume', {})),
    stop: () =>
      act(
        () => request('POST', '/timer/stop', {}),
        (r) => r && r.totalMs > 0 && notify('Time saved', `${formatDuration(r.totalMs)} on ${projectName(r.timer.projectId)}`),
      ),
  };

  // ---------- tray ----------

  const images = new Map();
  /** The app icon, with a green (running) or amber (paused) dot in the corner. */
  function trayImage() {
    const state = !timer ? 'idle' : timer.running ? 'running' : 'paused';
    if (images.has(state)) return images.get(state);
    const size = 32;
    const bmp = Buffer.from(o.baseIcon.resize({ width: size, height: size, quality: 'best' }).toBitmap());
    if (state !== 'idle') {
      // Pixels are premultiplied, BGRA on little-endian machines.
      const le = os.endianness() === 'LE';
      const fill = state === 'running' ? [0x4c, 0xd9, 0x7b] : [0xf5, 0xb5, 0x3d];
      const ring = [0x12, 0x12, 0x16];
      const c = 24.5;
      for (let y = 16; y < size; y++) {
        for (let x = 16; x < size; x++) {
          const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
          const cover = Math.min(1, Math.max(0, 8.5 - d)); // outer edge, anti-aliased
          if (!cover) continue;
          const col = d < 6 ? fill : d < 7 ? fill.map((v, k) => v * (7 - d) + ring[k] * (d - 6)) : ring;
          const i = (y * size + x) * 4;
          const [r, g, b] = col;
          const px = le ? [b, g, r] : [r, g, b];
          for (let k = 0; k < 3; k++) bmp[i + k] = Math.round(px[k] * cover + bmp[i + k] * (1 - cover));
          bmp[i + 3] = Math.round(255 * cover + bmp[i + 3] * (1 - cover));
        }
      }
    }
    const img = nativeImage.createFromBitmap(bmp, { width: size, height: size, scaleFactor: 2 });
    images.set(state, img);
    return img;
  }

  function trayTooltip() {
    if (!timer) return 'Personal VA';
    return `Personal VA\n${timer.running ? 'Tracking' : 'Paused'}: ${projectName(timer.projectId)} · ${formatDuration(elapsed(timer))}`.slice(0, 127);
  }

  /** One item per project (active ones first) that starts a timer on it. */
  function projectItems(except) {
    const list = [...projects.filter((p) => p.status === 'active'), ...projects.filter((p) => p.status !== 'active')].filter((p) => p.id !== except);
    return list.map((p) => ({ label: menuText(p.name), click: () => actions.start(p.id) }));
  }

  /** The timer part of the tray menu. */
  function menuItems() {
    if (timer) {
      const others = projectItems(timer.projectId);
      return [
        { label: menuText(`${timer.running ? '●' : '❚❚'}  ${projectName(timer.projectId)}  ·  ${formatClock(elapsed(timer))}`), enabled: false },
        ...(taskTitle ? [{ label: menuText(`      ${taskTitle.length > 48 ? taskTitle.slice(0, 47) + '…' : taskTitle}`), enabled: false }] : []),
        timer.running ? { label: 'Pause timer', click: actions.pause } : { label: 'Resume timer', click: actions.resume },
        { label: 'Stop and save', click: actions.stop },
        ...(others.length ? [{ label: 'Switch project', submenu: others }] : []),
      ];
    }
    const all = projectItems(null);
    if (!all.length) return [{ label: connected ? 'Start timer (no projects yet)' : 'Start timer (runtime offline)', enabled: false }];
    const last = projects.find((p) => p.id === lastProjectId) || projects.find((p) => p.status === 'active');
    return [
      ...(last ? [{ label: menuText(`Start timer · ${last.name}`), click: () => actions.start(last.id) }] : []),
      { label: last ? 'Start timer on' : 'Start timer', submenu: all },
    ];
  }

  // ---------- mini timer window ----------

  let mini = null;
  const prefsFile = () => path.join(app.getPath('userData'), 'mini-timer.json');
  let prefs = { open: false, pinned: true, x: null, y: null };
  try {
    prefs = { ...prefs, ...JSON.parse(fs.readFileSync(prefsFile(), 'utf8')) };
  } catch {}
  const savePrefs = () => {
    try {
      fs.writeFileSync(prefsFile(), JSON.stringify(prefs));
    } catch {}
  };

  function miniState() {
    return { open: !!(mini && !mini.isDestroyed() && mini.isVisible()), pinned: !!prefs.pinned };
  }

  function broadcast() {
    const st = miniState();
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('va:mini', st);
    o.onChange();
  }

  /** Saved spot if it's still on a screen, else the bottom-right corner of the primary screen. */
  function miniPosition() {
    if (Number.isFinite(prefs.x) && Number.isFinite(prefs.y)) {
      const fits = screen.getAllDisplays().some(({ workArea: a }) => prefs.x >= a.x - 40 && prefs.y >= a.y - 10 && prefs.x + MINI_W <= a.x + a.width + 40 && prefs.y + MINI_H <= a.y + a.height + 10);
      if (fits) return { x: prefs.x, y: prefs.y };
    }
    const a = screen.getPrimaryDisplay().workArea;
    return { x: a.x + a.width - MINI_W - 20, y: a.y + a.height - MINI_H - 20 };
  }

  function createMini() {
    mini = new BrowserWindow({
      ...miniPosition(),
      width: MINI_W,
      height: MINI_H,
      useContentSize: true,
      frame: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: !!prefs.pinned,
      show: false,
      title: 'Mini timer',
      backgroundColor: '#121216',
      icon: o.baseIcon,
      webPreferences: { preload: o.preload, contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    mini.loadURL(`${o.runtimeUrl()}/mini`);
    mini.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    mini.webContents.on('will-navigate', (e) => e.preventDefault());
    // Closing (Alt+F4) only hides it; the tray and the Timer page bring it back.
    mini.on('close', (e) => {
      if (!o.isQuitting()) {
        e.preventDefault();
        hideMini();
      }
    });
    mini.on('moved', () => {
      const [x, y] = mini.getPosition();
      prefs = { ...prefs, x, y };
      savePrefs();
    });
    mini.on('show', broadcast);
    mini.on('hide', broadcast);
    mini.on('closed', () => {
      mini = null;
    });
  }

  function showMini() {
    if (!mini || mini.isDestroyed()) createMini();
    const reveal = () => {
      mini.showInactive();
      if (prefs.pinned) mini.setAlwaysOnTop(true, 'floating');
    };
    if (mini.webContents.isLoading()) mini.once('ready-to-show', reveal);
    else reveal();
    prefs = { ...prefs, open: true };
    savePrefs();
  }

  function hideMini() {
    if (mini && !mini.isDestroyed()) mini.hide();
    prefs = { ...prefs, open: false };
    savePrefs();
    broadcast();
  }

  function toggleMini() {
    if (miniState().open) hideMini();
    else showMini();
  }

  function setPinned(on) {
    prefs = { ...prefs, pinned: !!on };
    savePrefs();
    if (mini && !mini.isDestroyed()) mini.setAlwaysOnTop(!!on, 'floating');
    broadcast();
    return miniState();
  }

  return {
    start() {
      listen();
      refresh().catch(() => {});
      if (prefs.open) showMini();
    },
    refresh,
    trayImage,
    trayTooltip,
    menuItems,
    miniState,
    showMini,
    hideMini,
    toggleMini,
    setPinned,
    /** True for the mini window's own web contents. */
    isMini: (contents) => !!(mini && !mini.isDestroyed() && mini.webContents === contents),
  };
}

module.exports = { createTimerControls };
