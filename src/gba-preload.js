// Lecteur GBA intégré (renderer/gba/player.html) : ROM, sauvegardes et états passent par le processus principal
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gbaApi', {
  start: () => ipcRenderer.invoke('gba:start'),
  save: (data) => ipcRenderer.invoke('gba:save', data),
  state: (slot, data) => ipcRenderer.invoke('gba:state', slot, data),
  quit: () => ipcRenderer.invoke('gba:quit'),
  fullscreen: () => ipcRenderer.invoke('gba:fullscreen'),
});
