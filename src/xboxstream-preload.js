const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('stream', {
  onActive: cb => ipcRenderer.on('stream:active', (_e, active) => cb(active)),
  pad: state => ipcRenderer.send('stream:pad', state),
  connected: () => ipcRenderer.send('stream:connected'),
  open: () => ipcRenderer.invoke('stream:open'),
  offer: (sdp) => ipcRenderer.invoke('stream:offer', sdp),
  ice: (candidates) => ipcRenderer.invoke('stream:ice', candidates),
  retry: online => ipcRenderer.invoke('stream:retry', online),
  embeddedRemote: process.platform === 'darwin',
  web: () => ipcRenderer.invoke('stream:web'),
  close: () => ipcRenderer.invoke('stream:close'),
  onStep: (cb) => ipcRenderer.on('stream:step', (_e, step) => cb(step)),
});
