const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vaDesktop', {
  isDesktop: true,
  pickFolder: (title, startPath) => ipcRenderer.invoke('va:pick-folder', title, startPath),
  setTitleBarColors: (bg, fg) => ipcRenderer.send('va:titlebar', bg, fg),
  openApp: () => ipcRenderer.send('va:open-main'),
  miniTimer: {
    state: () => ipcRenderer.invoke('va:mini-state'),
    toggle: () => ipcRenderer.send('va:mini-toggle'),
    hide: () => ipcRenderer.send('va:mini-hide'),
    setPinned: (on) => ipcRenderer.invoke('va:mini-pin', !!on),
    onChange: (cb) => {
      const fn = (_e, s) => cb(s);
      ipcRenderer.on('va:mini', fn);
      return () => ipcRenderer.removeListener('va:mini', fn);
    },
  },
  updates: {
    state: () => ipcRenderer.invoke('va:update-state'),
    check: () => ipcRenderer.send('va:update-check'),
    install: () => ipcRenderer.send('va:update-install'),
    openDownloadPage: () => ipcRenderer.send('va:update-download-page'),
    onChange: (cb) => {
      const fn = (_e, s) => cb(s);
      ipcRenderer.on('va:update', fn);
      return () => ipcRenderer.removeListener('va:update', fn);
    },
  },
});
