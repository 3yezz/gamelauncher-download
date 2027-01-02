// Navigateur intégré : Game Launcher peut être le navigateur par défaut de Windows. Les liens http/https cliqués
// ailleurs (jeux, apps, raccourcis) s'ouvrent dans sa fenêtre navigateur ; si le lanceur est déjà ouvert, le lien
// lui est passé (instance unique) au lieu de lancer une deuxième copie.
// Fenêtre : interface au style de Game Launcher (renderer/browser : onglets, barre d'adresse, favoris, menu) et une
// vue par onglet (WebContentsView). En mode bureau, vraie fenêtre (réduire, agrandir et fermer dans la barre des onglets) ; en
// mode console, ou quand le lanceur est en plein écran : plein écran, sans ces boutons. Données (favoris, historique, réglages) : <userData>/browser.json.
const { app, BrowserWindow, WebContentsView, ipcMain, shell, session, Menu, clipboard } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const i18n = require('./renderer/i18n.js');
const L = (s) => i18n.t(s); // libellés du menu contextuel (menu natif : pas de traduction de la page)

const isWeb = (u) => /^https?:\/\/\S+$/i.test(String(u || ''));
// le lien passé par Windows ("exe" "%1") ; les autres arguments (Chromium, --console…) sont ignorés
const urlFrom = (argv) => (argv || []).slice(1).find(isWeb) || null;

const NEWTAB = 'gl:newtab';
const SEARCH = {
  google: { name: 'Google', url: 'https://www.google.com/search?q=' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=' },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  qwant: { name: 'Qwant', url: 'https://www.qwant.com/?q=' },
};
const ZOOMS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const PAGE_SCROLLBAR = `::-webkit-scrollbar{width:12px;height:12px;background:transparent}::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:transparent}
::-webkit-scrollbar-thumb{background:rgba(128,128,128,.55);border:3px solid transparent;border-radius:8px;background-clip:padding-box;min-height:40px}
::-webkit-scrollbar-thumb:hover{background-color:rgba(128,128,128,.8)}::-webkit-scrollbar-button{display:none}`;
const TOP = 86; // hauteur de l'interface (onglets + barre d'outils), complétée par la barre de favoris et la recherche

let consoleMode = false;
// Game Launcher ouvert dans ce processus : { full(): plein écran ?, go(id): va à cette page }, et son menu de gauche
// ({ items: [{ id, icon, label, sep }], accent }), repris dans le navigateur. null : navigateur ouvert seul.
let launcher = null;
let menu = null;
const launcherFull = () => consoleMode || !!launcher?.full();
let bw = null;              // fenêtre du navigateur
let tabs = [];              // { id, view, title, url, favicon, loading, audible, zoom }
let active = null;
let seq = 0;
let top = TOP;
let left = 0; // largeur du menu de gauche
let kbH = 0; // hauteur du clavier à l'écran (manette), en bas de la fenêtre
let overlay = false;        // menu ou panneau ouvert : la page est cachée (capture affichée derrière)
let htmlFull = false;       // vidéo en plein écran dans la page
let downloads = [];         // { id, name, path, received, total, state, item }
let dseq = 0;
let data = null;
let uiReady = false;
let pending = [];
const dataFile = () => path.join(app.getPath('userData'), 'browser.json');

function load() {
  if (data) return data;
  try { data = JSON.parse(fs.readFileSync(dataFile(), 'utf8')); } catch { data = {}; }
  data.bookmarks = Array.isArray(data.bookmarks) ? data.bookmarks : [];
  data.history = Array.isArray(data.history) ? data.history : [];
  data.settings = { search: 'google', bar: true, ...(data.settings || {}) };
  return data;
}
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.writeFileSync(dataFile() + '.tmp', JSON.stringify(data)); fs.renameSync(dataFile() + '.tmp', dataFile()); } catch {}
  }, 400);
}

// texte de la barre d'adresse : adresse, nom de domaine, sinon recherche
function resolveInput(text) {
  const s = String(text || '').trim();
  if (!s) return NEWTAB;
  if (/^https?:\/\//i.test(s) || s === NEWTAB) return s;
  if (/^(about|chrome|file|javascript|data):/i.test(s)) return null;
  if (!/\s/.test(s) && (/^localhost(:\d+)?(\/|$)/i.test(s) || /^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(s) || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?/.test(s))) return 'https://' + s;
  return (SEARCH[load().settings.search] || SEARCH.google).url + encodeURIComponent(s);
}

const tabOf = (wc) => tabs.find((t) => t.view?.webContents === wc);
const cur = () => tabs.find((t) => t.id === active);
const homeUrl = () => (isWeb(load().settings.home) ? load().settings.home : NEWTAB);

function state() {
  const d = load();
  return {
    consoleMode, active, overlay, menu,
    tabs: tabs.map((t) => {
      const wc = t.view?.webContents;
      return { id: t.id, title: t.title, url: t.url, favicon: t.favicon, loading: t.loading, audible: t.audible, muted: !!wc?.isAudioMuted(),
        canBack: !!wc?.navigationHistory.canGoBack(), canForward: !!wc?.navigationHistory.canGoForward(), zoom: t.zoom || 1,
        bookmarked: d.bookmarks.some((b) => b.url === t.url) };
    }),
    bookmarks: d.bookmarks, settings: d.settings, searchName: (SEARCH[d.settings.search] || SEARCH.google).name,
    engines: Object.entries(SEARCH).map(([id, e]) => ({ id, name: e.name })),
    recent: d.history.slice(0, 8),
    downloads: downloads.map(({ item, ...x }) => x),
    maximized: !!bw?.isMaximized(), fullscreen: !!bw?.isFullScreen(),
  };
}
let pushTimer = null;
function push() {
  if (pushTimer) return;
  pushTimer = setTimeout(() => { pushTimer = null; if (bw && !bw.isDestroyed()) bw.webContents.send('bui:state', state()); }, 30);
}

function layout() {
  if (!bw || bw.isDestroyed()) return;
  const [w, h] = bw.getContentSize();
  for (const t of tabs) {
    if (!t.view) continue;
    const show = t.id === active && !overlay && t.url !== NEWTAB;
    t.view.setVisible(show);
    if (show) t.view.setBounds(htmlFull ? { x: 0, y: 0, width: w, height: h } : { x: left, y: top, width: Math.max(0, w - left), height: Math.max(0, h - top - kbH) });
  }
}

function addHistory(url, title) {
  if (!isWeb(url)) return;
  const d = load();
  // même adresse parmi les dernières visites (plusieurs onglets se chargent en même temps) : titre mis à jour
  const i = d.history.slice(0, 30).findIndex((h) => h.url === url);
  if (i >= 0 && Date.now() - d.history[i].t < 30 * 60000) {
    const [h] = d.history.splice(i, 1);
    if (title && title !== url) h.title = title;
    h.t = Date.now();
    d.history.unshift(h);
  } else d.history.unshift({ url, title: title || url, t: Date.now() });
  if (d.history.length > 1500) d.history.length = 1500;
  save();
}

function createTab(url = NEWTAB, { background = false, index } = {}) {
  const t = { id: ++seq, title: url === NEWTAB ? 'Nouvel onglet' : url, url, favicon: null, loading: false, audible: false, zoom: 1, view: null };
  const view = new WebContentsView({ webPreferences: { partition: 'persist:browser', preload: path.join(__dirname, 'browser-preload.js'), sandbox: true, contextIsolation: true } });
  view.setBackgroundColor('#ffffff');
  t.view = view;
  const wc = view.webContents;
  wc.setWindowOpenHandler(({ url: u, disposition }) => {
    if (isWeb(u)) createTab(u, { background: disposition === 'background-tab', index: tabs.indexOf(t) + 1 });
    return { action: 'deny' };
  });
  wc.on('did-start-loading', () => { t.loading = true; push(); });
  wc.on('did-stop-loading', () => { t.loading = false; push(); });
  // barres de défilement au style de Game Launcher, sauf sur les sites qui ont les leurs (feuille « user » : le site l'emporte)
  wc.on('dom-ready', () => { wc.insertCSS(PAGE_SCROLLBAR, { cssOrigin: 'user' }).catch(() => {}); });
  wc.on('page-title-updated', (e, title) => { t.title = title; if (t.id === active) bw?.setTitle(`${title} – Game Launcher`); addHistory(t.url, title); push(); });
  wc.on('page-favicon-updated', (e, icons) => { t.favicon = icons?.[0] || null; push(); });
  wc.on('did-navigate', (e, u) => {
    let same = false;
    try { same = new URL(u).host === new URL(t.url).host; } catch {}
    if (!same) t.favicon = null;
    t.url = u;
    addHistory(u, wc.getTitle());
    push();
  });
  wc.on('did-navigate-in-page', (e, u, main) => { if (main) { t.url = u; addHistory(u, wc.getTitle()); push(); } });
  wc.on('did-fail-load', (e, code, desc, u, main) => { if (main && code !== -3) { t.title = 'Page inaccessible'; push(); } });
  wc.on('audio-state-changed', (e) => { t.audible = e.audible; push(); });
  wc.on('found-in-page', (e, r) => bw?.webContents.send('bui:found', { active: r.activeMatchOrdinal, matches: r.matches }));
  wc.on('enter-html-full-screen', () => { htmlFull = true; layout(); bw?.webContents.send('bui:htmlfull', true); });
  wc.on('leave-html-full-screen', () => { htmlFull = false; layout(); bw?.webContents.send('bui:htmlfull', false); });
  wc.on('before-input-event', (e, i) => { if (shortcut(i)) e.preventDefault(); });
  wc.on('context-menu', (e, p) => contextMenu(t, p));
  wc.on('render-process-gone', () => { t.loading = false; t.title = 'Page plantée : actualisez'; push(); });
  bw.contentView.addChildView(view);
  if (index == null || index > tabs.length) tabs.push(t); else tabs.splice(index, 0, t);
  if (url !== NEWTAB) wc.loadURL(url).catch(() => {});
  if (!background || !active) activate(t.id); else { layout(); push(); }
  return t;
}

function activate(id) {
  const t = tabs.find((x) => x.id === id);
  if (!t || !bw) return;
  active = id;
  overlay = false;
  layout();
  bw.setTitle(`${t.url === NEWTAB ? 'Nouvel onglet' : t.title} – Game Launcher`);
  if (t.url !== NEWTAB) t.view.webContents.focus(); else bw.webContents.focus();
  bw.webContents.send('bui:focus', t.url === NEWTAB ? 'omnibox' : 'page');
  push();
}

function closeTab(id) {
  const i = tabs.findIndex((x) => x.id === id);
  if (i < 0) return;
  const [t] = tabs.splice(i, 1);
  try { bw.contentView.removeChildView(t.view); } catch {}
  try { t.view.webContents.close(); } catch {}
  if (!tabs.length) return bw.close();
  if (active === id) activate(tabs[Math.min(i, tabs.length - 1)].id); else push();
}

function navigate(t, url) {
  if (!url || !t) return;
  t.url = url;
  if (url === NEWTAB) { t.title = 'Nouvel onglet'; layout(); push(); return; }
  t.title = url;
  layout();
  t.view.webContents.loadURL(url).catch(() => {});
  t.view.webContents.focus();
  push();
}

function setZoom(t, dir) {
  const z = t.zoom || 1;
  let i = ZOOMS.findIndex((x) => x >= z - 0.001);
  if (i < 0) i = ZOOMS.indexOf(1);
  t.zoom = dir === 0 ? 1 : ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + dir))];
  t.view.webContents.setZoomFactor(t.zoom);
  push();
}

// raccourcis clavier (pages et interface)
function shortcut(i) {
  if (i.type !== 'keyDown' || !bw) return false;
  const k = i.key, c = i.control || i.meta, t = cur();
  const wc = t && t.url !== NEWTAB ? t.view.webContents : null;
  const ui = (cmd) => { bw.webContents.focus(); bw.webContents.send('bui:cmd', cmd); };
  const lk = k.toLowerCase();
  if (c && lk === 't') { createTab(); return true; }
  if (c && lk === 'w') { if (t) closeTab(t.id); return true; }
  if (c && k === 'Tab') { if (tabs.length > 1) { const n = tabs.indexOf(t) + (i.shift ? -1 : 1); activate(tabs[(n + tabs.length) % tabs.length].id); } return true; }
  if (c && /^[1-8]$/.test(k)) { const x = tabs[+k - 1]; if (x) activate(x.id); return true; }
  if (c && k === '9') { activate(tabs[tabs.length - 1].id); return true; }
  if ((c && lk === 'l') || (i.alt && lk === 'd') || k === 'F6') { ui('omnibox'); return true; }
  if (c && lk === 'f') { ui('find'); return true; }
  if (c && lk === 'd') { toggleBookmark(); return true; }
  if (c && lk === 'h') { ui('history'); return true; }
  if (c && lk === 'j') { ui('downloads'); return true; }
  if (c && i.shift && lk === 'b') { load().settings.bar = !load().settings.bar; save(); push(); return true; }
  if (c && (k === '+' || k === '=')) { if (wc) setZoom(t, 1); return true; }
  if (c && k === '-') { if (wc) setZoom(t, -1); return true; }
  if (c && k === '0') { if (wc) setZoom(t, 0); return true; }
  if (c && lk === 'p') { wc?.print(); return true; }
  if ((i.alt && k === 'ArrowLeft') || k === 'BrowserBack') { if (wc?.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); return true; }
  if ((i.alt && k === 'ArrowRight') || k === 'BrowserForward') { if (wc?.navigationHistory.canGoForward()) wc.navigationHistory.goForward(); return true; }
  if (k === 'F5' || (c && lk === 'r')) { if (i.shift) wc?.reloadIgnoringCache(); else wc?.reload(); return true; }
  if (k === 'F11') { if (!consoleMode) bw.setFullScreen(!bw.isFullScreen()); return true; }
  if (k === 'F12' || (c && i.shift && lk === 'i')) { wc?.toggleDevTools(); return true; }
  if (i.alt && k === 'Home') { navigate(t, homeUrl()); return true; }
  return false;
}

function toggleBookmark(url, title) {
  const t = cur();
  url = url || t?.url;
  if (!isWeb(url)) return;
  const d = load();
  const i = d.bookmarks.findIndex((b) => b.url === url);
  if (i >= 0) d.bookmarks.splice(i, 1);
  else d.bookmarks.push({ url, title: String(title || (t?.url === url ? t.title : '') || url).slice(0, 200), favicon: t?.url === url ? t.favicon : null });
  save();
  push();
}

function contextMenu(t, p) {
  const wc = t.view.webContents;
  const items = [];
  if (p.linkURL && isWeb(p.linkURL)) {
    items.push({ label: L('Ouvrir le lien dans un nouvel onglet'), click: () => createTab(p.linkURL, { background: true, index: tabs.indexOf(t) + 1 }) },
      { label: L('Copier l’adresse du lien'), click: () => clipboard.writeText(p.linkURL) }, { type: 'separator' });
  }
  if (p.hasImageContents && isWeb(p.srcURL)) {
    items.push({ label: L('Ouvrir l’image dans un nouvel onglet'), click: () => createTab(p.srcURL, { index: tabs.indexOf(t) + 1 }) },
      { label: L('Enregistrer l’image'), click: () => wc.downloadURL(p.srcURL) }, { label: L('Copier l’image'), click: () => wc.copyImageAt(p.x, p.y) }, { type: 'separator' });
  }
  if (p.isEditable) items.push({ label: L('Annuler'), role: 'undo' }, { label: L('Couper'), role: 'cut' }, { label: L('Copier'), role: 'copy' }, { label: L('Coller'), role: 'paste' }, { label: L('Tout sélectionner'), role: 'selectAll' }, { type: 'separator' });
  else if (p.selectionText) {
    const q = p.selectionText.trim().replace(/\s+/g, ' ');
    items.push({ label: L('Copier'), role: 'copy' }, { label: L(`Rechercher « ${q.length > 30 ? q.slice(0, 30) + '…' : q} »`), click: () => createTab(resolveInput(q), { index: tabs.indexOf(t) + 1 }) }, { type: 'separator' });
  }
  items.push(
    { label: L('Précédent'), enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
    { label: L('Suivant'), enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() },
    { label: L('Actualiser'), click: () => wc.reload() },
    { type: 'separator' },
    { label: L('Imprimer…'), click: () => wc.print() },
    { label: L('Inspecter'), click: () => wc.inspectElement(p.x, p.y) },
  );
  Menu.buildFromTemplate(items).popup({ window: bw });
}

// téléchargements : dans le dossier Téléchargements, sans question ; suivis dans le panneau du navigateur
function watchDownloads() {
  const ses = session.fromPartition('persist:browser');
  if (ses.__glDownloads) return;
  ses.__glDownloads = true;
  ses.on('will-download', (e, item) => {
    const dir = app.getPath('downloads');
    const name = (item.getFilename() || 'fichier').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
    const ext = path.extname(name), stem = path.basename(name, ext);
    let file = path.join(dir, name);
    for (let n = 1; fs.existsSync(file); n++) file = path.join(dir, `${stem} (${n})${ext}`);
    item.setSavePath(file);
    const d = { id: ++dseq, name: path.basename(file), path: file, received: 0, total: item.getTotalBytes(), state: 'progressing', item, t: Date.now() };
    downloads.unshift(d);
    if (downloads.length > 50) downloads.length = 50;
    bw?.webContents.send('bui:download', d.name);
    item.on('updated', (_e, st) => { d.received = item.getReceivedBytes(); d.total = item.getTotalBytes(); d.state = st === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing'; push(); });
    item.once('done', (_e, st) => { d.received = item.getReceivedBytes(); d.state = st; d.item = null; push(); });
    push();
  });
}

function createWindow() {
  load();
  const full = launcherFull(); // lanceur en plein écran : le navigateur aussi, sans bouton de fermeture
  watchDownloads();
  bw = new BrowserWindow({
    width: 1360, height: 860, minWidth: 560, minHeight: 360, show: false, backgroundColor: '#12141b', title: 'Game Launcher',
    icon: path.join(__dirname, 'renderer', 'icons', 'app.png'),
    fullscreen: full,
    // pas de titleBarOverlay : Windows garde ces boutons (dont la croix) en plein écran ; l'interface dessine les siens
    ...(consoleMode ? { frame: false } : { titleBarStyle: 'hidden' }),
    webPreferences: { preload: path.join(__dirname, 'browser-ui-preload.js'), contextIsolation: true, sandbox: false },
  });
  bw.setMenu(null);
  bw.webContents.on('before-input-event', (e, i) => { if (shortcut(i)) e.preventDefault(); });
  bw.on('resize', layout);
  for (const ev of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) bw.on(ev, () => { layout(); push(); });
  bw.once('ready-to-show', () => { if (!full) bw.maximize(); bw.show(); });
  bw.on('closed', () => {
    bw = null; tabs = []; active = null; overlay = false; htmlFull = false; uiReady = false;
    BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.isVisible())?.focus(); // retour au lanceur
  });
  bw.loadFile(path.join(__dirname, 'renderer', 'browser', 'browser.html'));
}

function openBrowser(url) {
  if (url != null && !isWeb(url)) return;
  if (bw && !bw.isDestroyed()) {
    if (bw.isMinimized()) bw.restore();
    if (launcher && bw.isFullScreen() !== launcherFull()) bw.setFullScreen(launcherFull());
    bw.show();
    bw.focus();
    if (!url) return;
    if (!uiReady) { pending.push(url); return; }
    const t = cur();
    if (t && t.url === NEWTAB) navigate(t, url); else createTab(url);
    return;
  }
  uiReady = false;
  pending = url ? [url] : [];
  createWindow();
}

// ---------- interface (renderer/browser) ----------
const fromUi = (e) => !!bw && !bw.isDestroyed() && e.sender === bw.webContents;
ipcMain.handle('bui:ready', (e) => {
  if (!fromUi(e)) return null;
  if (!uiReady) {
    uiReady = true;
    const list = pending.length ? pending : [homeUrl()];
    pending = [];
    for (const u of list) createTab(u);
  }
  return state();
});
ipcMain.on('bui:layout', (e, h, x) => { if (!fromUi(e)) return; left = Math.max(0, Math.min(200, Math.round(Number(x) || 0))); top = Math.max(0, Math.min(400, Math.round(Number(h) || TOP))); layout(); });
ipcMain.on('bui:tab', (e, cmd, arg) => {
  if (!fromUi(e)) return;
  const t = cur();
  const wc = t && t.url !== NEWTAB ? t.view.webContents : null;
  switch (cmd) {
    case 'new': createTab(typeof arg === 'string' ? resolveInput(arg) || NEWTAB : NEWTAB); break;
    case 'close': closeTab(arg ?? active); break;
    case 'activate': activate(arg); break;
    case 'next': case 'prev': if (tabs.length > 1) { const n = tabs.indexOf(t) + (cmd === 'next' ? 1 : -1); activate(tabs[(n + tabs.length) % tabs.length].id); } break;
    case 'move': { const n = tabs.findIndex((x) => x.id === arg?.id); if (n >= 0) { const [x] = tabs.splice(n, 1); tabs.splice(Math.max(0, Math.min(tabs.length, arg.to)), 0, x); push(); } break; }
    case 'navigate': navigate(t, resolveInput(arg)); break;
    case 'back': if (wc?.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); break;
    case 'forward': if (wc?.navigationHistory.canGoForward()) wc.navigationHistory.goForward(); break;
    case 'reload': wc?.reload(); break;
    case 'stop': wc?.stop(); break;
    case 'home': navigate(t, homeUrl()); break;
    case 'zoom': if (wc) setZoom(t, arg); break;
    case 'mute': { const x = tabs.find((y) => y.id === arg) || t; if (x?.view) { x.view.webContents.setAudioMuted(!x.view.webContents.isAudioMuted()); push(); } break; }
    case 'find': if (wc && arg?.text) wc.findInPage(String(arg.text), { forward: arg.forward !== false, findNext: !!arg.next }); break;
    case 'findStop': wc?.stopFindInPage('clearSelection'); break;
    case 'print': wc?.print(); break;
    case 'devtools': wc?.toggleDevTools(); break;
    case 'focusPage': if (wc && !overlay) wc.focus(); break;
  }
});
// clavier à l'écran : la page laisse la place en bas ; le texte tapé va au champ actif de la page
ipcMain.on('bui:kbd', (e, h, page) => {
  if (!fromUi(e)) return;
  kbH = Math.max(0, Math.min(600, Math.round(Number(h) || 0)));
  layout();
  const t = cur();
  if (page && kbH && t?.view && t.url !== NEWTAB) setTimeout(() => !t.view.webContents.isDestroyed() && t.view.webContents.send('browser:type', 'reveal'), 60);
});
ipcMain.on('bui:type', (e, cmd, text) => {
  if (!fromUi(e) || !['text', 'del', 'enter'].includes(cmd)) return;
  const t = cur();
  if (t?.view && t.url !== NEWTAB) t.view.webContents.send('browser:type', cmd, String(text ?? '').slice(0, 64));
});
// menu ou panneau : capture de la page affichée derrière, puis page cachée le temps qu'il est ouvert
ipcMain.handle('bui:overlay', async (e, on) => {
  if (!fromUi(e)) return null;
  const t = cur();
  let shot = null;
  if (on && !overlay && t?.view && t.url !== NEWTAB) { try { shot = (await t.view.webContents.capturePage()).toDataURL(); } catch {} }
  overlay = !!on;
  layout();
  if (!on && t?.view && t.url !== NEWTAB) t.view.webContents.focus();
  return shot;
});
ipcMain.on('bui:bookmark', (e, cmd, arg) => {
  if (!fromUi(e)) return;
  const d = load();
  if (cmd === 'toggle') toggleBookmark(arg?.url, arg?.title);
  else if (cmd === 'remove') { d.bookmarks = d.bookmarks.filter((b) => b.url !== arg); save(); push(); }
});
ipcMain.handle('bui:history', (e, q) => {
  if (!fromUi(e)) return [];
  const s = String(q || '').toLowerCase();
  return load().history.filter((h) => !s || h.url.toLowerCase().includes(s) || (h.title || '').toLowerCase().includes(s)).slice(0, 300);
});
ipcMain.handle('bui:suggest', (e, q) => {
  if (!fromUi(e)) return [];
  const s = String(q || '').toLowerCase().trim();
  if (!s) return [];
  const d = load(), seen = new Set(), out = [];
  for (const b of d.bookmarks) if ((b.url.toLowerCase().includes(s) || b.title.toLowerCase().includes(s)) && !seen.has(b.url)) { seen.add(b.url); out.push({ ...b, kind: 'bookmark' }); }
  for (const h of d.history) { if (out.length >= 7) break; if ((h.url.toLowerCase().includes(s) || (h.title || '').toLowerCase().includes(s)) && !seen.has(h.url)) { seen.add(h.url); out.push({ ...h, kind: 'history' }); } }
  return out.slice(0, 7);
});
ipcMain.on('bui:historyClear', async (e, what) => {
  if (!fromUi(e)) return;
  load().history = [];
  save();
  if (what === 'all') { try { const ses = session.fromPartition('persist:browser'); await ses.clearStorageData(); await ses.clearCache(); } catch {} }
  push();
});
ipcMain.on('bui:settings', (e, s) => {
  if (!fromUi(e) || !s || typeof s !== 'object') return;
  const d = load();
  if (s.search && SEARCH[s.search]) d.settings.search = s.search;
  if (typeof s.bar === 'boolean') d.settings.bar = s.bar;
  if (typeof s.home === 'string') d.settings.home = isWeb(s.home) ? s.home : '';
  save();
  push();
});
ipcMain.on('bui:download', (e, cmd, id) => {
  if (!fromUi(e)) return;
  if (cmd === 'clear') { downloads = downloads.filter((x) => x.state === 'progressing' || x.state === 'paused'); return push(); }
  if (cmd === 'folder') { shell.openPath(app.getPath('downloads')); return; }
  const d = downloads.find((x) => x.id === id);
  if (!d) return;
  if (cmd === 'open' && d.state === 'completed') shell.openPath(d.path);
  else if (cmd === 'show') shell.showItemInFolder(d.path);
  else if (cmd === 'cancel') d.item?.cancel();
  else if (cmd === 'pause') { if (d.item?.isPaused()) d.item.resume(); else d.item?.pause(); }
  push();
});
// menu de gauche : retour à Game Launcher, sur la page choisie. Les onglets restent ouverts ; en plein écran la fenêtre
// est cachée (le lanceur n'a pas de barre des tâches) et ses vidéos mises en pause.
ipcMain.on('bui:go', (e, id) => {
  if (!fromUi(e) || !launcher || !menu?.items.some((m) => m.id === id)) return;
  if (bw.isFullScreen()) {
    for (const t of tabs) for (const f of t.view?.webContents.mainFrame.framesInSubtree || []) f.executeJavaScript("document.querySelectorAll('video,audio').forEach((m) => m.pause())").catch(() => {});
    bw.hide();
  }
  launcher.go(id);
});
ipcMain.on('bui:window', (e, cmd) => {
  if (!fromUi(e)) return;
  if (cmd === 'close') bw.close();
  else if (cmd === 'min') bw.minimize();
  else if (cmd === 'max') { if (bw.isMaximized()) bw.unmaximize(); else bw.maximize(); }
  else if (cmd === 'fullscreen' && !consoleMode) bw.setFullScreen(!bw.isFullScreen());
});

// ---------- pages (browser-preload.js : manette) ----------
const fromPage = (e) => tabOf(e.sender);
ipcMain.on('browser:back', (e) => {
  const t = fromPage(e);
  if (!t) return;
  const wc = t.view.webContents;
  if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
  else if (tabs.length > 1) closeTab(t.id);
  else bw?.close();
});
ipcMain.on('browser:close', (e) => { if (fromPage(e)) bw?.close(); });
ipcMain.on('browser:pad', (e, cmd) => {
  const t = fromPage(e);
  if (!t || !bw) return;
  if (cmd === 'next' || cmd === 'prev') { if (tabs.length > 1) { const n = tabs.indexOf(t) + (cmd === 'next' ? 1 : -1); activate(tabs[(n + tabs.length) % tabs.length].id); } }
  else if (['menu', 'omnibox', 'newtab', 'side'].includes(cmd) || /^keyboard:(text|password|email|url|number)$/.test(cmd)) {
    if (t.id !== active) return;
    bw.webContents.focus();
    bw.webContents.send('bui:cmd', 'pad:' + cmd); // vient de la manette : l'interface passe en mode manette
  }
});
// clic de la manette (curseur virtuel) : vrai clic de souris à cet endroit de la page
ipcMain.on('browser:click', (e, x, y) => {
  const t = fromPage(e);
  if (!t || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const wc = t.view.webContents;
  wc.sendInputEvent({ type: 'mouseMove', x, y });
  wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
  wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
});

// Inscription comme navigateur pour l'utilisateur (Windows, version installée). Windows interdit aux apps de se
// choisir elles-mêmes par défaut : l'utilisateur le fait dans Paramètres > Applications par défaut (openDefaultSettings).
const APP_KEY = 'Software\\Clients\\StartMenuInternet\\GameLauncher';
function registerBrowser() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  const exe = process.execPath;
  const q = (s) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const cmd = q(`"${exe}" "%1"`), icon = q(`${exe},0`);
  const reg = [
    'Windows Registry Editor Version 5.00', '',
    '[HKEY_CURRENT_USER\\Software\\Classes\\GameLauncherURL]', '@="Lien web (Game Launcher)"', '',
    '[HKEY_CURRENT_USER\\Software\\Classes\\GameLauncherURL\\DefaultIcon]', `@="${icon}"`, '',
    '[HKEY_CURRENT_USER\\Software\\Classes\\GameLauncherURL\\shell\\open\\command]', `@="${cmd}"`, '',
    `[HKEY_CURRENT_USER\\${APP_KEY}]`, '@="Game Launcher"', '',
    `[HKEY_CURRENT_USER\\${APP_KEY}\\DefaultIcon]`, `@="${icon}"`, '',
    `[HKEY_CURRENT_USER\\${APP_KEY}\\shell\\open\\command]`, `@="${q(`"${exe}"`)}"`, '',
    `[HKEY_CURRENT_USER\\${APP_KEY}\\Capabilities]`, '"ApplicationName"="Game Launcher"',
    '"ApplicationDescription"="Lanceur de jeux, avec un navigateur pour les liens web"', `"ApplicationIcon"="${icon}"`, '',
    `[HKEY_CURRENT_USER\\${APP_KEY}\\Capabilities\\StartMenu]`, '"StartMenuInternet"="GameLauncher"', '',
    `[HKEY_CURRENT_USER\\${APP_KEY}\\Capabilities\\URLAssociations]`, '"http"="GameLauncherURL"', '"https"="GameLauncherURL"', '',
    '[HKEY_CURRENT_USER\\Software\\RegisteredApplications]', `"Game Launcher"="${q(APP_KEY + '\\Capabilities')}"`, '',
  ].join('\r\n');
  const file = path.join(os.tmpdir(), `game-launcher-browser-${process.pid}.reg`);
  try { fs.writeFileSync(file, '\ufeff' + reg, 'utf16le'); } catch { return; }
  execFile('reg.exe', ['import', file], { windowsHide: true }, () => fs.rm(file, { force: true }, () => {}));
}
const openDefaultSettings = () => shell.openExternal('ms-settings:defaultapps?registeredAppUser=Game%20Launcher');
const setConsoleMode = (on) => { consoleMode = !!on; };
const setLauncher = (l) => { launcher = l; };
const setMenu = (m) => { menu = m; push(); };

module.exports = { urlFrom, openBrowser, registerBrowser, openDefaultSettings, setConsoleMode, setLauncher, setMenu, isWeb };
