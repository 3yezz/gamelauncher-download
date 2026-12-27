// Barre flottante de la fenêtre de jeu (Cloud Gaming, Jouer à distance) : posée au-dessus de la page,
// elle apparaît quand la souris bouge et s'efface après quelques secondes.
const { BrowserWindow, WebContentsView, ipcMain, screen } = require('electron');
const path = require('path');

const TOP = 12;           // distance au haut de la fenêtre
const HIDE_AFTER = 2500;  // sans mouvement de souris
const EDGE = 6;           // mode discret : zone tout en haut de la fenêtre qui fait venir la barre
const FADE = 200;         // doit correspondre à la transition de cloudbar.html

const bars = new Map(); // webContents de la barre → traitement de ses boutons
ipcMain.on('cloudbar:action', (e, name) => bars.get(e.sender)?.(name));

// actions : { nom: () => … } ; state() : état des boutons ; discreet() : seulement au bord haut de l'écran
function attachBar(win, { actions, state, discreet }) {
  const view = new WebContentsView({
    webPreferences: { preload: path.join(__dirname, 'cloudbar-preload.js'), contextIsolation: true, sandbox: true },
  });
  const bar = view.webContents;
  const page = win.webContents;
  let size = { width: 0, height: 0 };
  let shown = false, until = 0, last = null, fade = null, status = 'loading';

  const place = () => {
    const { width } = win.getContentBounds();
    view.setBounds({ x: Math.max(0, Math.round((width - size.width) / 2)), y: TOP, ...size });
  };
  let lastFullscreen;
  const update = () => {
    if (bar.isDestroyed() || win.isDestroyed()) return;
    const current = state();
    lastFullscreen = current.fullscreen;
    bar.send('cloudbar:state', { ...current, shown, status });
  };
  const focusGame = () => {
    if (!win.isDestroyed() && win.isFocused() && !page.isDestroyed()) page.focus();
  };
  const show = (on) => {
    if (shown === on) return;
    shown = on;
    clearTimeout(fade);
    if (on) view.setVisible(true);
    else fade = setTimeout(() => { view.setVisible(false); focusGame(); }, FADE);
    update();
  };

  // La position de la souris est lue au niveau de Windows : la page du jeu peut capter ses mouvements
  const tick = () => {
    if (!size.width || win.isDestroyed()) return;
    // Sur Mac le changement d’état peut se terminer après le dernier resize.
    if (process.platform === 'darwin' && lastFullscreen !== (win.isFullScreen() || win.isSimpleFullScreen())) {
      place();
      update();
    }
    // plusieurs jeux côte à côte : la barre vient aussi sur une fenêtre inactive, si la souris est dessus
    if (win.isMinimized() || !BrowserWindow.getFocusedWindow()) return show(false);
    const c = screen.getCursorScreenPoint();
    const b = win.getContentBounds();
    const x = c.x - b.x, y = c.y - b.y;
    const inside = x >= 0 && y >= 0 && x < b.width && y < b.height;
    const v = view.getBounds();
    const over = shown && x >= v.x && x < v.x + v.width && y >= 0 && y < v.y + v.height;
    const moved = last && (last.x !== c.x || last.y !== c.y);
    last = c;
    if (over || (inside && (discreet() ? y < EDGE : moved))) until = Date.now() + HIDE_AFTER;
    show(Date.now() < until);
  };

  view.setBackgroundColor('#00000000');
  view.setVisible(false);
  win.contentView.addChildView(view);
  bars.set(bar, async (name) => {
    if (!Object.hasOwn(actions, name)) return;
    try {
      const done = await actions[name]();
      if (done && !bar.isDestroyed()) bar.send('cloudbar:done', name);
    } catch (e) {
      console.error('Barre de jeu :', e);
    }
    if (win.isDestroyed()) return;
    update();
    focusGame(); // la manette et le clavier restent au jeu
  });
  bar.once('did-finish-load', async () => {
    const s = await bar.executeJavaScript('(({ offsetWidth: width, offsetHeight: height }) => ({ width, height }))(document.querySelector("#bar"))');
    if (win.isDestroyed()) return;
    focusGame();
    size = s;
    place();
    until = Date.now() + 5000; // montrée à l'ouverture, pour savoir qu'elle existe
  });
  bar.loadFile(path.join(__dirname, 'renderer', 'cloudbar.html'));

  const setStatus = (s) => { status = s; update(); };
  page.on('did-start-loading', () => setStatus('loading'));
  page.on('did-stop-loading', () => { if (status === 'loading') setStatus('ok'); });
  page.on('did-fail-load', (_e, code, _d, _u, main) => { if (main && code !== -3) setStatus('error'); }); // -3 : navigation remplacée
  win.on('focus', () => setImmediate(focusGame));
  win.on('resize', place);
  for (const ev of ['enter-full-screen', 'leave-full-screen', 'enter-html-full-screen', 'leave-html-full-screen']) win.on(ev, () => { place(); update(); });
  const timer = setInterval(tick, 100);
  win.on('closed', () => {
    clearInterval(timer);
    clearTimeout(fade);
    bars.delete(bar);
    if (!bar.isDestroyed()) bar.close();
  });
  return { view, update };
}

module.exports = { attachBar };
