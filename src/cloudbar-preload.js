const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cloudbar', {
  action: (name) => ipcRenderer.send('cloudbar:action', name),
  onState: (cb) => ipcRenderer.on('cloudbar:state', (_e, s) => cb(s)),
  onDone: (cb) => ipcRenderer.on('cloudbar:done', (_e, name) => cb(name)),
});
