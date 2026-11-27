const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vaDesktop', {
  isDesktop: true,
  pickFolder: (title, startPath) => ipcRenderer.invoke('va:pick-folder', title, startPath),
  setTitleBarColors: (bg, fg) => ipcRenderer.send('va:titlebar', bg, fg),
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
