// Mode console : image du fond d'accueil et couleur du compte, pour l'écran d'ouverture de session de la console.
// Écrites à côté de la carte du joueur (--console-card=…\xbox\<compte>.json) : <compte>.jpg et <compte>.look.json
const fs = require('fs');
const path = require('path');
const W = 1920, H = 1080;

// Le fond (image, vidéo ou page HTML) est dessiné dans une fenêtre cachée, puis photographié
const DRAW = (src) => `(async () => {
  const { type, url } = ${JSON.stringify(src)};
  const el = document.createElement({ image: 'img', video: 'video', web: 'iframe' }[type]);
  if (type === 'video') Object.assign(el, { muted: true, playsInline: true });
  if (type === 'web') el.setAttribute('sandbox', 'allow-scripts allow-same-origin');
  const ready = new Promise((ok, ko) => { el.onload = el.onloadeddata = ok; el.onerror = () => ko(new Error('fond illisible')); });
  el.src = url;
  document.body.append(el);
  await ready;
  if (type === 'video') { await el.play().catch(() => {}); }
  await new Promise((r) => setTimeout(r, type === 'image' ? 300 : 2500));
})()`;

module.exports = function consoleLook({ card, BrowserWindow, wallpaper, settings }) {
  const jpg = card.replace(/\.json$/i, '.jpg'), look = card.replace(/\.json$/i, '.look.json');
  let busy = null, next = null;

  async function shoot(src) {
    const w = new BrowserWindow({ width: W, height: H, show: false, frame: false, skipTaskbar: true, webPreferences: { offscreen: true, sandbox: true, contextIsolation: true } });
    try {
      w.webContents.setAudioMuted(true);
      await w.loadFile(path.join(__dirname, 'renderer', 'wallshot.html'));
      await Promise.race([w.webContents.executeJavaScript(DRAW(src)), new Promise((_r, ko) => setTimeout(() => ko(new Error('fond trop long à charger')), 20000))]);
      const img = await w.webContents.capturePage();
      if (img.isEmpty()) throw new Error('image vide');
      return img.resize({ width: W, height: H }).toJPEG(82);
    } finally { w.destroy(); }
  }

  async function write(hero) {
    const st = settings(), now = wallpaper.current();
    const src = now?.url ? { type: now.type, url: now.url } : /^(https|file):/i.test(hero || '') ? { type: 'image', url: hero } : null;
    const key = now?.url ? `${st.wallpaper.path}|${fs.statSync(st.wallpaper.path).mtimeMs}` : src ? hero : null;
    const accent = [st.accent, st.avatarColor].find((c) => /^#[0-9a-f]{6}$/i.test(c || '')) || null;
    let old = {};
    try { old = JSON.parse(fs.readFileSync(look, 'utf8')); } catch {}
    const same = old.key === key && (!key || fs.existsSync(jpg));
    if (same && old.accent === accent) return;
    if (!same) {
      if (src) fs.writeFileSync(jpg, await shoot(src));
      else fs.rmSync(jpg, { force: true });
    }
    fs.writeFileSync(look, JSON.stringify({ key, accent }));
  }

  // hero : image du dernier jeu joué, utilisée sans fond choisi. Une seule écriture à la fois ; la dernière demande gagne
  return function save(hero) {
    next = { hero };
    busy ||= (async () => {
      while (next) { const n = next; next = null; try { await write(n.hero); } catch (e) { console.error('Fond de la console :', e.message); } }
    })().finally(() => { busy = null; });
    return busy;
  };
};
