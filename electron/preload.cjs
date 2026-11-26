const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vaDesktop', {
  isDesktop: true,
  pickFolder: (title) => ipcRenderer.invoke('va:pick-folder', title),
  setTitleBarColors: (bg, fg) => ipcRenderer.send('va:titlebar', bg, fg),
});
