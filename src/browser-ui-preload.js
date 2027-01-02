// Interface du navigateur (renderer/browser) : commandes vers browser.js, état des onglets en retour
const { contextBridge, ipcRenderer } = require('electron');

const on = (ch) => (fn) => { const f = (_e, v) => fn(v); ipcRenderer.on(ch, f); return () => ipcRenderer.off(ch, f); };
contextBridge.exposeInMainWorld('bapi', {
  ready: () => ipcRenderer.invoke('bui:ready'),
  layout: (h, left) => ipcRenderer.send('bui:layout', h, left),
  go: (id) => ipcRenderer.send('bui:go', id),
  kbd: (h, page) => ipcRenderer.send('bui:kbd', h, !!page),
  type: (cmd, text) => ipcRenderer.send('bui:type', cmd, text),
  tab: (cmd, arg) => ipcRenderer.send('bui:tab', cmd, arg),
  overlay: (show) => ipcRenderer.invoke('bui:overlay', show),
  bookmark: (cmd, arg) => ipcRenderer.send('bui:bookmark', cmd, arg),
  history: (q) => ipcRenderer.invoke('bui:history', q),
  suggest: (q) => ipcRenderer.invoke('bui:suggest', q),
  historyClear: (what) => ipcRenderer.send('bui:historyClear', what),
  settings: (s) => ipcRenderer.send('bui:settings', s),
  download: (cmd, id) => ipcRenderer.send('bui:download', cmd, id),
  win: (cmd) => ipcRenderer.send('bui:window', cmd),
  onState: on('bui:state'),
  onCmd: on('bui:cmd'),
  onFocus: on('bui:focus'),
  onFound: on('bui:found'),
  onDownload: on('bui:download'),
  onHtmlFull: on('bui:htmlfull'),
});
