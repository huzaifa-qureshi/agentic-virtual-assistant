const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vaDesktop', {
  isDesktop: true,
  pickFolder: (title, startPath) => ipcRenderer.invoke('va:pick-folder', title, startPath),
  setTitleBarColors: (bg, fg) => ipcRenderer.send('va:titlebar', bg, fg),
});
