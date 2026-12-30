// Émulateur GBA intégré : mGBA compilé en WebAssembly (renderer/gba/mgba, licence MPL-2.0) joué dans une fenêtre de
// Game Launcher, avec son thème et la manette. La page est servie par le protocole gbaplay:// avec l'isolation
// cross-origin (COOP/COEP) que demandent les threads de mGBA. Sauvegardes et états : <userData>/gba (fichiers .sav et
// .ss1…), une sauvegarde .sav posée à côté de la ROM (VisualBoyAdvance-M) est reprise la première fois.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, 'renderer');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.wasm': 'application/wasm', '.data': 'application/octet-stream', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const SLOTS = [1, 2, 3];

module.exports = function gba({ app, ipcMain, BrowserWindow, protocol, getLibrary, saveLibrary, send, running, onEnded }) {
  const dir = (...p) => path.join(app.getPath('userData'), 'gba', ...p);
  const sessions = new Map(); // webContents.id -> { g, start }

  // fichiers de renderer/ seulement (page du lecteur, mGBA, i18n.js)
  protocol.handle('gbaplay', async (request) => {
    const url = new URL(request.url);
    const file = path.normalize(path.join(ROOT, decodeURIComponent(url.pathname)));
    if (url.hostname !== 'app' || !file.startsWith(ROOT + path.sep)) return new Response(null, { status: 403 });
    let body;
    try { body = fs.readFileSync(file); } catch { return new Response(null, { status: 404 }); }
    return new Response(body, { headers: {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': 'no-store',
    } });
  });

  const base = (g) => path.basename(g.romPath, path.extname(g.romPath)).replace(/[^\w\- ().,'&[\]]+/g, '_');
  const read = (f) => { try { return fs.readFileSync(f); } catch { return null; } };

  function open(g, { fullscreen }) {
    const w = new BrowserWindow({
      title: g.name, backgroundColor: '#0b0d12', show: false, fullscreen, autoHideMenuBar: true,
      width: 1280, height: 800, minWidth: 480, minHeight: 320,
      webPreferences: { preload: path.join(__dirname, 'gba-preload.js'), contextIsolation: true, sandbox: false, autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false },
    });
    w.setMenu(null);
    const id = w.webContents.id;
    sessions.set(id, { g, start: Date.now() });
    running.set(g.id, Date.now());
    send('game:status', { id: g.id, running: true });
    w.once('ready-to-show', () => { w.show(); w.focus(); });
    w.on('closed', () => {
      const s = sessions.get(id);
      sessions.delete(id);
      const start = running.get(g.id);
      running.delete(g.id);
      if (start) g.playtime = (g.playtime || 0) + Math.round((Date.now() - start) / 1000);
      saveLibrary(getLibrary());
      send('game:status', { id: g.id, running: false, playtime: g.playtime });
      onEnded?.(s?.g);
    });
    w.loadURL('gbaplay://app/gba/player.html');
    return w;
  }

  const sessionOf = (e) => sessions.get(e.sender.id);
  ipcMain.handle('gba:start', (e) => {
    const s = sessionOf(e);
    if (!s) throw new Error('Session inconnue');
    const { g } = s, b = base(g);
    fs.mkdirSync(dir('saves'), { recursive: true });
    fs.mkdirSync(dir('states'), { recursive: true });
    const rom = read(g.romPath);
    if (!rom) throw new Error('Fichier du jeu introuvable : ' + g.romPath);
    let save = read(dir('saves', b + '.sav'));
    if (!save) save = read(g.romPath.replace(/\.[^.\\/]+$/, '.sav')); // sauvegarde de VisualBoyAdvance-M
    const states = {};
    for (const n of SLOTS) { const st = read(dir('states', `${b}.ss${n}`)); if (st) states[n] = st; }
    return { name: g.name, file: b + path.extname(g.romPath).toLowerCase(), base: b, rom, save, states, lang: getLibrary().settings?.lang };
  });
  ipcMain.handle('gba:save', (e, data) => {
    const s = sessionOf(e);
    if (!s || !(data instanceof Uint8Array) || !data.length || data.length > 1 << 20) return false;
    const f = dir('saves', base(s.g) + '.sav');
    fs.writeFileSync(f + '.tmp', data);
    fs.renameSync(f + '.tmp', f);
    return true;
  });
  ipcMain.handle('gba:state', (e, slot, data) => {
    const s = sessionOf(e);
    if (!s || !SLOTS.includes(slot) || !(data instanceof Uint8Array) || !data.length || data.length > 8 << 20) return false;
    fs.writeFileSync(dir('states', `${base(s.g)}.ss${slot}`), data);
    return true;
  });
  ipcMain.handle('gba:quit', (e) => { BrowserWindow.fromWebContents(e.sender)?.close(); });
  ipcMain.handle('gba:fullscreen', (e) => { const w = BrowserWindow.fromWebContents(e.sender); if (w) w.setFullScreen(!w.isFullScreen()); });

  return { open };
};
