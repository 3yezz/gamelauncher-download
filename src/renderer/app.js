const api = window.launcher;
const localPlatform = api.isMac ? 'Mac' : 'PC';
const localExtension = api.isMac ? '.app' : '.exe';
if (api.isMac) {
  api.onMacRefresh(() => { if (S.overlay === 'consoles') scanConsoles(); else if (!S.overlay) refreshAll(true); });
  const field = document.querySelector('[name="exePath"]');
  field.placeholder = '/Applications/Mon jeu.app';
  field.closest('label').firstChild.textContent = 'Application Mac';
  document.querySelector('.card.c4 small').textContent = 'Application, lien, dossier';
  document.querySelector('[name="link"]').closest('label').querySelector('small').textContent = 'Cloud Gaming, jeu web, Steam ou Epic Games';
}
const $ = (s) => document.querySelector(s);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const W = 230, D = 24; // boîtier (doit correspondre au CSS)
const DEFAULT_COLOR = '#e1251b';
// Couleur des boîtiers par plateforme (une couleur choisie à la main sur un jeu reste prioritaire)
const SOURCE_COLORS = {
  switch2: '#e1251b', // rouge
  manual: '#107c10',  // vert Xbox
  steam: '#1b6ac9',   // bleu
  epic: '#2b2b2e',    // noir Epic
  xbox: '#107c10',    // vert Xbox
  cloud: '#0e7a6e',   // vert-bleu Cloud Gaming
  gba: '#4b3a9e',     // violet
  gamecube: '#5b4a8c', // indigo
  wii: '#8c929b',     // gris argent
  ps2: '#1f2a6b',     // bleu nuit
  console: '#0b5d0b', // vert Xbox foncé
};
const SRC = { console: 'CONSOLE XBOX', steam: 'STEAM', epic: 'EPIC', manual: localPlatform, switch2: 'SWITCH 2', xbox: 'XBOX', cloud: 'CLOUD', gba: 'GBA', gamecube: 'GAMECUBE', wii: 'WII', ps2: 'PS2' };
// Sections (barre d'icônes à gauche)
const TABS = [
  { id: 'all', label: 'Accueil', icon: 'home' },
  { id: 'full', label: 'Bibliothèque complète', icon: 'books' },
  { id: 'lib', label: 'Jeux installés', icon: 'install' },
  { id: 'fav', label: 'Favoris', icon: 'star' },
  { id: 'hist', label: 'Historique de jeu', icon: 'clock' },
];
// Plateformes, à la suite dans la barre : seulement celles qui ont des jeux
const PLATS = [
  { id: 'steam', label: 'Steam', icon: 'steam' },
  { id: 'epic', label: 'Epic', icon: 'epic' },
  { id: 'xbox', label: 'Xbox', icon: 'xbox' },
  { id: 'gamepass', label: 'Game Pass', icon: 'gift' },
  { id: 'cloud', label: 'Cloud', icon: 'cloud' },
  { id: 'manual', label: localPlatform, icon: 'pc' },
  { id: 'switch2', label: 'Switch 2', icon: 'switch' },
  { id: 'ps2', label: 'PS2', icon: 'playstation' },
  { id: 'wii', label: 'Wii', icon: 'wii' },
  { id: 'gamecube', label: 'GameCube', icon: 'gamecube' },
  { id: 'gba', label: 'GBA', icon: 'gba' },
  { id: 'console', label: 'Sur console', icon: 'console' },
];
const SORTS = [['name', 'Trier de A à Z'], ['recent', 'Dernière session'], ['playtime', 'Temps de jeu'], ['added', "Date d'ajout"]];

const S = {
  games: [], list: [], sel: 0,
  running: new Set(), settings: {},
  tab: 0, sort: 0, plat: 'all', filter: 0, drop: null, // voir library.js
  zone: 'games', zi: 0, // zone active (games, top, et cards sur l'accueil ; side, tools, drop ailleurs) et bouton visé
  mode: 'shelf',      // shelf | closed | open | cart
  overlay: null,      // null | menu | booklet | modal
  focus: null, busy: false,
  store: [], // jeux non installés (Steam, Game Pass)
  input: 'kb',        // kb | pad
  art: {}, icons: {}, linkFor: [],
  menu: [], menuIdx: 0, editingId: null,
};

// ================= Utilitaires =================
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const current = () => S.list[S.sel];
const sourceColor = (g) => SOURCE_COLORS[g?.source] || DEFAULT_COLOR;
const colorOf = (g) => g?.caseColor || sourceColor(g);

function fmtPlaytime(sec = 0) {
  if (sec < 60) return sec ? '< 1 min' : 'Jamais lancé';
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`;
}
function fmtDate(ts) {
  if (!ts) return 'Jamais';
  const d = (Date.now() - ts) / 86400000;
  if (d < 1) return "Aujourd'hui";
  if (d < 2) return 'Hier';
  if (d < 7) return `Il y a ${Math.floor(d)} jours`;
  return new Date(ts).toLocaleDateString(I18N.locale());
}
const cleanErr = (e) => String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

let toastTimer;
function toast(msg, error = false, ms = 3000) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('error', error);
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}

// ================= Sons (synthétisés) =================
let AC;
function tone(f, d = 0.06, type = 'sine', v = 0.04, f2) {
  try {
    AC ||= new AudioContext();
    const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime;
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(AC.destination);
    o.start(t);
    o.stop(t + d);
  } catch {}
}
const sfx = {
  move: () => tone(1300, 0.025, 'triangle', 0.03),
  select: () => tone(640, 0.09, 'sine', 0.05, 980),
  back: () => tone(520, 0.09, 'sine', 0.04, 300),
  open: () => { tone(190, 0.05, 'square', 0.025); setTimeout(() => tone(130, 0.08, 'square', 0.02), 70); },
  close: () => { tone(140, 0.05, 'square', 0.025); setTimeout(() => tone(230, 0.05, 'square', 0.02), 80); },
  out: () => tone(320, 0.18, 'sawtooth', 0.015, 760),
  charge: () => tone(260, 0.9, 'triangle', 0.025, 900),
  insert: () => tone(900, 0.35, 'sine', 0.05, 160),
  launch: () => { tone(523, 0.12, 'sine', 0.05); setTimeout(() => tone(784, 0.3, 'sine', 0.05), 100); },
};

// ================= Images =================
// Renvoie la première image qui se charge, avec son ratio largeur/hauteur
function loadFirst(urls) {
  return new Promise((resolve) => {
    const tryAt = (i) => {
      if (i >= urls.length) return resolve(null);
      const img = new Image();
      img.onload = () => resolve({ url: urls[i], ratio: img.naturalWidth / img.naturalHeight });
      img.onerror = () => tryAt(i + 1);
      img.src = urls[i];
    };
    tryAt(0);
  });
}
function artFor(g) {
  if (!S.art[g.id]) {
    S.art[g.id] = Promise.all([
      loadFirst([g.cover, g.fallback].filter(Boolean)),
      loadFirst([g.hero, g.fallback, g.cover].filter(Boolean)),
    ]).then(([cover, hero]) => ({ cover, hero }));
  }
  return S.art[g.id];
}
function getIcon(exe) {
  if (!(exe in S.icons)) S.icons[exe] = api.icon(exe);
  return S.icons[exe];
}
function paintArt(root, g) {
  artFor(g).then((a) => {
    root.querySelectorAll('[data-art]').forEach((el) => {
      const img = a[el.dataset.art] || a.cover || a.hero;
      if (!img) return;
      const css = `url(${JSON.stringify(img.url)})`;
      // image carrée (icône Switch…) : affichée entière sur un fond flou plutôt que rognée
      const square = img.ratio > 0.8 && img.ratio < 1.25 && !el.closest('.cart-sticker');
      el.classList.toggle('sq', square);
      if (square) {
        el.style.backgroundImage = '';
        el.style.setProperty('--img', css);
      } else {
        el.style.backgroundImage = css;
      }
      el.classList.remove('none');
      el.innerHTML = '';
    });
    if (!a.cover && !a.hero && g.exePath) {
      getIcon(g.exePath).then((icon) => {
        if (!icon) return;
        root.querySelectorAll('.noart').forEach((n) => {
          if (!n.querySelector('img')) n.insertAdjacentHTML('afterbegin', `<img src="${icon}" alt="">`);
        });
      });
    }
  });
}
const noart = (g) => `<div class="noart"><span>${esc(g.name)}</span></div>`;

// ================= Construction du boîtier =================
function cartFace(g) {
  return `<div class="cart-face">
    <div class="cart-sticker">
      <div class="cart-strip">${SRC[g.source] || 'PC'}</div>
      <div class="art none" data-art="cover">${noart(g)}</div>
    </div>
    <div class="cart-pins"></div>
  </div>`;
}

function buildCase(g) {
  const el = document.createElement('div');
  el.className = 'case' + (g.source === 'cloud' ? ' cloud' : g.notInstalled ? ' dl' : '');
  el.dataset.id = g.id;
  el.style.setProperty('--c', colorOf(g));
  const src = SRC[g.source] || 'PC';
  el.innerHTML = `
    <div class="floor"></div>
    <div class="face back">
      <span class="tag">${src}</span>
      <div class="back-paper">
        <div class="back-hero art none" data-art="hero">${noart(g)}</div>
        <div class="back-text">
          <b>${esc(g.name)}</b>
          Temps de jeu : ${fmtPlaytime(g.playtime)}<br>
          Dernière session : ${fmtDate(g.lastPlayed)}<br>
          Plateforme : ${src}
          ${g.publisher ? `<br>Éditeur : ${esc(g.publisher)}` : ''}
          ${g.version ? `<br>Version : ${esc(g.version)}` : ''}
        </div>
        <div class="back-foot"><span>Ajouté le ${new Date(g.addedAt || Date.now()).toLocaleDateString(I18N.locale())}</span><span>${g.favorite ? `${ico('star-full')} Favori` : ''}</span></div>
      </div>
    </div>
    <div class="face spine"><span class="tag">${src}</span><span>${esc(g.name)}</span></div>
    <div class="face right"></div>
    <div class="face cap top"></div>
    <div class="face cap bottom"></div>
    <div class="tray"><div class="slot"><div class="mini">${cartFace(g)}</div></div></div>
    <div class="lid">
      <div class="face lid-front">
        <div class="band"><span class="tag">${src}</span></div>
        <div class="art none" data-art="cover">${noart(g)}</div>
        ${g.source === 'cloud' || /xbox\.com\/[^/]+\/play\//i.test(g.link || '') ? `<div class="dl-badge cloud-badge">${ico('cloud')} CLOUD GAMING</div>`
          : g.link ? `<div class="dl-badge">${ico('link')} LIEN</div>`
          : g.source === 'console' ? `<div class="dl-badge">${ico('gamepad')} SUR CONSOLE XBOX</div>`
          : g.notInstalled ? `<div class="dl-badge">${ico('download')} À TÉLÉCHARGER</div>` : ''}
      </div>
      <div class="face lid-inner">
        <div class="booklet-mini"><small>NOTICE</small><div class="art none" data-art="cover">${noart(g)}</div></div>
      </div>
    </div>`;
  paintArt(el, g);
  return el;
}

function buildCart(g) {
  const el = document.createElement('div');
  el.className = 'cart';
  el.style.setProperty('--c', colorOf(g));
  el.innerHTML = `
    <div class="cf cfront">${cartFace(g)}</div>
    <div class="cf cback"></div>
    <div class="cf cl"></div><div class="cf cr"></div>
    <div class="cf ct"></div><div class="cf cb"></div>`;
  paintArt(el, g);
  return el;
}

// ================= Tuiles des jeux =================
// Accueil : une rangée, la tuile choisie est plus grande. Autres onglets et recherche : une grille de jaquettes.
// Seules les tuiles proches de l'écran existent (les catalogues comptent des centaines de jeux).
const shelfEls = new Map();
const isHome = () => TABS[S.tab].id === 'all' && !(S.query || '').trim();
const BADGES = { cloud: 'cloud', console: 'console' };

function buildTile(g) {
  const el = document.createElement('div');
  el.className = 'tile' + (g.notInstalled && g.source !== 'cloud' ? ' off' : '');
  el.style.setProperty('--c', colorOf(g));
  const badge = BADGES[g.source] || (g.link ? 'link' : g.notInstalled ? 'download' : '');
  el.innerHTML = `<div class="art none" data-art="cover">${noart(g)}</div>
    ${S.running.has(g.id) ? '<span class="t-run"></span>' : ''}
    ${g.favorite ? `<span class="t-badge fav">${ico('star-full')}</span>` : ''}
    ${badge ? `<span class="t-badge">${ico(badge)}</span>` : ''}
    <span class="t-src">${g.origin === 'gamepass' ? 'GAME PASS' : SRC[g.source] || 'PC'}</span>
    <div class="t-label"><b>${esc(g.name)}</b><small>${esc(subText(g))}</small></div>`;
  paintArt(el, g);
  return el;
}

// Mesures à l'écran ; S.u : taille d'un pixel d'une maquette en 1920×1080 (--u dans le CSS)
function metrics() {
  const W = innerWidth, H = innerHeight, u = S.u;
  if (isHome()) {
    const step = 183 * u;
    return {
      home: true, big: 250 * u, small: 154 * u, step, x0: 110 * u, bottom: H - 64 - 246 * u,
      fit: Math.max(1, Math.floor((W - 220 * u - 96 * u) / step)),
    };
  }
  // mêmes mesures que --side et --from dans le CSS
  const x0 = Math.max(68, 150 * u) + 40 * u, y0 = searching() ? Math.max(98, 122 * u) : Math.max(146, 208 * u), gap = 24 * u;
  const room = W - x0 - 50 * u;
  const cols = Math.max(2, Math.floor((room + gap) / (Math.max(116, 190 * u) + gap)));
  const w = (room - gap * (cols - 1)) / cols, h = w * 1.5;
  return { home: false, x0, y0, gap, cols, w, h, fit: Math.max(1, Math.floor((H - y0 - 60 + gap) / (h + gap))) };
}

function renderShelf() {
  const m = metrics();
  document.body.classList.toggle('home', m.home);
  document.body.classList.toggle('lib-search', searching());
  syncWall();
  if (m.home ? !['games', 'top', 'cards'].includes(S.zone) : S.zone === 'cards') S.zone = 'games';
  let place, lo, hi;
  if (m.home) {
    const first = clamp(S.sel - 4, 0, Math.max(0, S.list.length - m.fit));
    lo = first - 1;
    hi = first + m.fit + 2;
    place = (i) => {
      const size = i === S.sel ? m.big : m.small;
      return { x: m.x0 + (i - first) * m.step + (i > S.sel ? m.big - m.small : 0), y: m.bottom - size, w: size, h: size, out: i < first };
    };
  } else {
    const row = Math.floor(S.sel / m.cols), rows = Math.ceil(S.list.length / m.cols);
    const osk = document.body.classList.contains('osk-on'); // le clavier virtuel cache le bas : jeu choisi en haut
    S.top = osk ? row : clamp(S.top || 0, row - m.fit + 1, row);
    S.top = clamp(S.top, 0, Math.max(0, osk ? rows - 1 : rows - m.fit));
    lo = (S.top - 1) * m.cols;
    hi = (S.top + m.fit + 2) * m.cols - 1;
    place = (i) => {
      const r = Math.floor(i / m.cols) - S.top;
      return { x: m.x0 + (i % m.cols) * (m.w + m.gap), y: m.y0 + r * (m.h + m.gap), w: m.w, h: m.h, out: r < 0 };
    };
  }
  const keep = new Set();
  for (let i = Math.max(0, lo); i <= Math.min(S.list.length - 1, hi); i++) {
    const g = S.list[i], p = place(i);
    keep.add(g.id);
    let el = shelfEls.get(g.id);
    if (!el) {
      el = buildTile(g);
      $('#shelf').append(el);
      shelfEls.set(g.id, el);
    }
    el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    el.style.width = p.w.toFixed(1) + 'px';
    el.style.height = p.h.toFixed(1) + 'px';
    el.dataset.idx = i;
    el.classList.toggle('sel', i === S.sel);
    el.classList.toggle('out', p.out);
    el.style.visibility = S.focus && S.focus.g.id === g.id ? 'hidden' : '';
  }
  for (const [id, el] of shelfEls) {
    if (!keep.has(id)) { el.remove(); shelfEls.delete(id); }
  }
  paintFocus();
  updateUI();
}

// ----- Zones : jeux, barre du haut, cartes, barre latérale -----
const ZONES = { top: '#topnav button, .status button', cards: '#cards button', side: '#tabs button', tools: '#lib-tools [data-tool]', drop: '.lib-drop button' };
// boutons visibles d'une zone
const zoneItems = (z = S.zone) => (ZONES[z] ? [...document.querySelectorAll(ZONES[z])].filter((b) => b.offsetParent) : []);
function paintFocus() {
  document.querySelectorAll('.foc:not(#set-nav .foc)').forEach((b) => b.classList.remove('foc'));
  if (S.cons) paintConsoleFocus();
  else if (S.apps) paintAppsFocus();
  else zoneItems()[S.zi]?.classList.add('foc');
  document.body.classList.toggle('in-games', S.zone === 'games');
}
// Barre du haut depuis une page (boutique, récap ; pas les pages qui ont la barre latérale, où elle est masquée) : Haut au bord de la page y monte, Bas ou B en redescend.
// S.topOver : bouton visé dans la barre, null quand la page a la main.
const topButtons = () => zoneItems('top').filter((b) => b.closest('#topnav'));
function paintTop() {
  const on = S.topOver != null;
  document.body.classList.toggle('in-topnav', on);
  if (S.overlay) document.querySelectorAll('#topnav button').forEach((b) => b.classList.remove('foc'));
  if (on) topButtons()[S.topOver]?.classList.add('foc');
}
function topEnter() {
  S.topOver = Math.max(0, topButtons().findIndex((b) => b.dataset.do === S.overlay));
  sfx.move();
  renderHints();
}
function topLeave() {
  if (S.topOver == null) return;
  S.topOver = null;
  sfx.move();
  renderHints();
}
function navTop(btn) {
  if (btn === 'DOWN') return topLeave();
  const i = clamp(S.topOver + (btn === 'LEFT' ? -1 : btn === 'RIGHT' ? 1 : 0), 0, topButtons().length - 1);
  if (i === S.topOver) return;
  S.topOver = i;
  sfx.move();
  paintTop();
}
function topOpen() {
  const b = topButtons()[S.topOver];
  if (!b || b.dataset.do === S.overlay) return topLeave(); // page déjà ouverte : on y redescend
  b.click();
}
function setZone(z, i = 0) {
  S.zone = z;
  S.zi = i;
  sfx.move();
  paintFocus();
  renderHints();
}
function enterSide() {
  S.zone = 'side';
  setZone('side', Math.max(0, zoneItems().findIndex((b) => b.classList.contains('on'))));
}
function nav(btn) {
  const n = S.list.length;
  if (S.zone !== 'games') {
    const last = zoneItems().length - 1;
    const [prev, next] = S.zone === 'side' || S.zone === 'drop' ? ['UP', 'DOWN'] : ['LEFT', 'RIGHT'];
    if (btn === prev || btn === next) {
      const i = clamp(S.zi + (btn === next ? 1 : -1), 0, last);
      if (i !== S.zi) setZone(S.zone, i);
      else if (btn === 'LEFT' && !isHome()) enterSide();
    } else if (S.zone === 'side') {
      if (btn === 'RIGHT') setZone(n ? 'games' : 'tools');
    } else if (S.zone === 'drop') {
      if (btn === 'LEFT' || btn === 'RIGHT') closeDrop();
    } else if (!isHome()) {
      libStep(btn === 'UP' ? -1 : 1);
    } else if (S.zone === 'top' && btn === 'DOWN') setZone(n ? 'games' : 'cards');
    else if (S.zone === 'cards' && btn === 'UP') setZone(n ? 'games' : 'top');
    return;
  }
  if (isHome()) {
    if (btn === 'LEFT') move(-1);
    if (btn === 'RIGHT') move(1);
    if (btn === 'UP') setZone('top');
    if (btn === 'DOWN') setZone('cards');
    return;
  }
  const { cols } = metrics(), col = S.sel % cols, row = Math.floor(S.sel / cols);
  if (btn === 'LEFT') { if (col) move(-1); else enterSide(); }
  if (btn === 'RIGHT' && col < cols - 1) move(1);
  if (btn === 'UP') { if (row) move(-cols); else libStep(-1); }
  if (btn === 'DOWN' && row < Math.floor((n - 1) / cols)) move(cols);
}

// Boutons de l'interface : <button data-do="…">
// id : une section, ou une plateforme (ouverte dans la bibliothèque complète)
function goTab(id) {
  const plat = !TABS.some((t) => t.id === id) && PLATS.some((p) => p.id === id) ? id : 'all';
  const i = TABS.findIndex((t) => t.id === (plat === 'all' ? id : 'full'));
  if (i < 0) return;
  Object.assign(S, { tab: i, plat, filter: 0, drop: null, zone: 'games', query: '', sel: 0, top: 0 }); // quitte aussi la recherche
  sfx.move();
  rebuildList();
}
const DO = {
  lib: () => goTab('full'),
  cloud: () => goTab('cloud'),
  search: () => openSearch(),
  refresh: () => refreshAll(true),
  menu: () => openMenu(),
  consoles: () => openConsoles(),
  recap: () => openRecap(),
  shop: () => openShop(),
  videos: () => openVideos(),
  apps: () => openApps(),
  web: () => api.browserOpen(),
  add: () => openMenu('add'),
  shuffle: () => { setZone('games'); shuffle(); },
};
function forceCloseOverlay() {
  if (!S.overlay) return;
  S.topOver = null;
  const o = S.overlay;
  if (o === 'search') { closeSearch(false); return; }
  if (o === 'consoles') { S.cons = null; S.overlay = null; document.body.classList.remove('consoles-on'); $('#consoles').classList.add('hidden'); renderTabs(); }
  if (o === 'apps') clearApps();
  if (o === 'shop') { S.shop = null; S.overlay = null; clearInterval(typeof shopTimer !== 'undefined' ? shopTimer : 0); document.body.classList.remove('shop-on'); $('#shop').classList.add('hidden'); }
  if (o === 'videos') { vidStop(); S.vid = null; S.overlay = null; clearInterval(typeof vidTimer !== 'undefined' ? vidTimer : 0); document.body.classList.remove('vid-on'); $('#videos').classList.add('hidden'); }
  if (o === 'recap') { if (typeof clearRecap === 'function') clearRecap(); S.overlay = null; document.body.classList.remove('recap-on'); $('#recap').classList.add('hidden'); $('#rc-player').innerHTML = ''; }
  updateUI();
}
const TOPNAV_ACTIONS = new Set(['lib', 'cloud', 'consoles', 'shop', 'videos', 'apps', 'recap', 'web', 'search', 'refresh', 'menu']);
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-do]');
  if (!b || S.busy) return;
  const act = b.dataset.do;
  b.blur(); // sinon Chromium l'entoure encore, en plus de l'élément visé
  if (S.overlay && S.overlay !== 'search' && TOPNAV_ACTIONS.has(act)) {
    const was = S.overlay;
    forceCloseOverlay();
    if (act === was) return;
  }
  if (S.mode !== 'shelf' && !TOPNAV_ACTIONS.has(act)) return;
  if (S.overlay === 'search') {
    closeSearch(act === 'search');
    if (act === 'search') return;
  }
  DO[act]();
});

// ----- Image de fond de l'accueil -----
let heroTimer = null, heroUrl = null;
function updateHero(g) {
  clearTimeout(heroTimer);
  // on attend que la sélection se pose : inutile de charger chaque image en défilant vite
  heroTimer = setTimeout(async () => {
    const a = g && isHome() ? await artFor(g) : null;
    if (a && current()?.id !== g.id) return;
    const img = a && (a.hero || a.cover);
    const url = img?.url || null;
    if (url === heroUrl) return;
    heroUrl = url;
    const [on, off] = [...document.querySelectorAll('#bg .hero')]
      .sort((x, y) => y.classList.contains('on') - x.classList.contains('on'));
    if (url) {
      off.style.backgroundImage = `url(${JSON.stringify(url)})`;
      off.classList.toggle('blur', img.ratio < 1.25); // jaquette seule : floutée plutôt qu'étirée
      off.classList.add('on');
    }
    on.classList.remove('on');
  }, 140);
}

function rebuildList(keepId) {
  const q = (S.query || '').trim();
  let l = [...S.games];
  // recherche : dans tous les jeux (installés, bibliothèques, Game Pass, Cloud, console), quel que soit l'onglet
  if (q) l = [...l, ...S.store.filter((g) => g.source === 'cloud' || g.source === 'console' || S.settings.showStore !== false)]
    .filter((g) => matchQuery(g.name, q));
  const key = SORTS[S.sort][0];
  const cmp = {
    name: byName,
    recent: byPlayed,
    playtime: (a, b) => (b.playtime || 0) - (a.playtime || 0) || byName(a, b),
    added: (a, b) => (b.addedAt || 0) - (a.addedAt || 0) || byName(a, b),
  }[key];
  // résultats de recherche : jeux installés, puis vos bibliothèques, puis le Game Pass
  const rank = (g) => (!g.notInstalled ? 0 : g.origin === 'gamepass' ? 2 : 1);
  S.list = q ? l.sort((a, b) => rank(a) - rank(b) || cmp(a, b)) : isHome() ? homeList() : libraryList(cmp);
  const i = keepId ? S.list.findIndex((g) => g.id === keepId) : -1;
  S.sel = i >= 0 ? i : clamp(S.sel, 0, Math.max(0, S.list.length - 1));
  for (const el of shelfEls.values()) el.remove();
  shelfEls.clear();
  $('#empty').classList.toggle('hidden', S.list.length > 0);
  $('#empty h2').textContent = q ? 'Aucun résultat' : 'Aucun jeu ici';
  $('#empty p').textContent = q ? `Aucun jeu ne correspond à « ${q} ».`
    : 'Ouvrez le menu pour ajouter un jeu ou scanner Steam / Epic / Xbox.';
  renderLibHead();
  renderShelf();
  renderTabs(); // nombre de jeux de chaque section
  renderSearch();
}

// ================= Recherche =================
// « gta » trouve « Grand Theft Auto », « forza5 » trouve « Forza Horizon 5 »…
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim();
function matchQuery(name, q) {
  const n = norm(name), k = norm(q);
  if (!k) return true;
  if (n.includes(k) || n.replace(/ /g, '').includes(k.replace(/ /g, ''))) return true;
  // initiales des mots (« gta », « gta v »)
  const words = n.split(' ');
  const initials = words.map((w) => w[0]).join('');
  if (k.replace(/ /g, '').length >= 2 && initials.includes(k.replace(/ /g, ''))) return true;
  // chaque mot recherché présent quelque part (« mario kart » ↔ « Mario Kart 8 Deluxe »)
  return k.split(' ').every((w) => words.some((x) => x.startsWith(w)) || initials.startsWith(w));
}

// Clavier virtuel AZERTY (manette)
const OSK_ROWS = [
  '1234567890'.split(''),
  'AZERTYUIOP'.split(''),
  'QSDFGHJKLM'.split(''),
  ['W', 'X', 'C', 'V', 'B', 'N', '-', "'", ':', '.'],
  [{ label: 'Espace', act: 'space', w: 4 }, { label: ico('backspace'), act: 'back', w: 2 }, { label: 'Effacer', act: 'clear', w: 2 }, { label: 'OK', act: 'ok', w: 2 }],
].map((row) => {
  let c = 0;
  return row.map((k) => {
    const key = typeof k === 'string' ? { label: k, act: 'char', w: 1 } : k;
    const out = { ...key, c };
    c += key.w;
    return out;
  });
});
const oskKeyAt = (r, c) => OSK_ROWS[r].find((k) => c >= k.c && c < k.c + k.w) || OSK_ROWS[r][0];

function openSearch() {
  if (S.mode !== 'shelf' || S.overlay) return;
  S.overlay = 'search';
  S.osk = S.osk || { r: 1, c: 0 };
  sfx.select();
  renderSearch();
  if (S.input !== 'pad') $('#search-input').focus();
  renderHints();
}
function closeSearch(keep) {
  S.overlay = null;
  $('#search-input').blur();
  if (!keep) S.query = '';
  rebuildList(current()?.id);
  updateUI();
}
function clearSearch() {
  if (!S.query) return;
  S.query = '';
  sfx.select();
  rebuildList(current()?.id);
  updateUI();
}
function setQuery(q) {
  S.query = q;
  S.sel = 0; // on se place sur le premier résultat
  rebuildList();
  updateUI();
}
function renderSearch() {
  const active = S.overlay === 'search';
  const box = $('#search');
  box.classList.toggle('hidden', !active && !S.query);
  box.classList.toggle('idle', !active);
  const input = $('#search-input');
  if (input.value !== (S.query || '')) input.value = S.query || '';
  const n = S.list.length;
  $('#search-count').textContent = S.query?.trim() ? `${n} jeu${n > 1 ? 'x' : ''}` : '';
  const osk = active && S.input === 'pad';
  $('#osk').classList.toggle('hidden', !osk);
  document.body.classList.toggle('osk-on', osk);
  if (osk !== !!S.oskWas) { S.oskWas = osk; renderShelf(); }
  if (osk) renderOsk();
}
function renderOsk() {
  const cur = oskKeyAt(S.osk.r, S.osk.c);
  $('#osk').innerHTML = OSK_ROWS.map((row, r) => row.map((k) =>
    `<button class="osk-key${k.w > 1 ? ' wide' : ''}${k === cur ? ' on' : ''}" style="grid-column: span ${k.w}" data-r="${r}" data-c="${k.c}">${k.label}</button>`
  ).join('')).join('');
}
function oskType(k) {
  const q = S.query || '';
  if (k.act === 'char') setQuery(q + k.label.toLowerCase());
  else if (k.act === 'space') { if (q && !q.endsWith(' ')) setQuery(q + ' '); }
  else if (k.act === 'back') setQuery(q.slice(0, -1));
  else if (k.act === 'clear') setQuery('');
  else if (k.act === 'ok') { sfx.select(); closeSearch(true); return; }
  sfx.move();
}
function searchPress(btn) {
  const o = S.osk;
  if (['LEFT', 'RIGHT', 'UP', 'DOWN'].includes(btn)) {
    const k = oskKeyAt(o.r, o.c), row = OSK_ROWS[o.r], last = row[row.length - 1];
    if (btn === 'LEFT') o.c = k.c === 0 ? last.c : oskKeyAt(o.r, k.c - 1).c;
    if (btn === 'RIGHT') o.c = k.c + k.w >= 10 ? 0 : k.c + k.w;
    if (btn === 'UP') o.r = (o.r - 1 + OSK_ROWS.length) % OSK_ROWS.length;
    if (btn === 'DOWN') o.r = (o.r + 1) % OSK_ROWS.length;
    sfx.move();
    renderOsk();
    return;
  }
  if (btn === 'A') return oskType(oskKeyAt(o.r, o.c));
  if (btn === 'X') return oskType({ act: 'space' });
  if (btn === 'Y') return oskType({ act: 'clear' });
  if (btn === 'B') return S.query ? oskType({ act: 'back' }) : closeSearch(false);
  if (btn === 'START' || btn === 'LT') { sfx.select(); return closeSearch(true); }
  // gâchettes LB / RB : parcourir les résultats sans quitter le clavier
  if (btn === 'LB') move(-1);
  if (btn === 'RB') move(1);
}
$('#search-input').addEventListener('input', (e) => setQuery(e.target.value));
$('#search-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); sfx.select(); closeSearch(true); }
  if (e.key === 'Escape') { e.preventDefault(); closeSearch(false); }
  // flèches haut / bas : parcourir les résultats sans quitter la saisie
  if (e.key === 'ArrowDown' || e.key === 'PageDown') { e.preventDefault(); move(1); }
  if (e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); move(-1); }
});
$('#search').addEventListener('click', () => { if (S.overlay !== 'search') openSearch(); });
$('#osk').addEventListener('click', (e) => {
  const b = e.target.closest('.osk-key');
  if (!b) return;
  S.osk = { r: +b.dataset.r, c: +b.dataset.c };
  oskType(oskKeyAt(S.osk.r, S.osk.c));
  if (S.overlay === 'search') renderOsk();
});

function move(d) {
  if (!S.list.length) return;
  const n = clamp(S.sel + d, 0, S.list.length - 1);
  if (n === S.sel) return;
  S.sel = n;
  sfx.move();
  renderShelf();
}

function cycleSort() {
  S.sort = (S.sort + 1) % SORTS.length;
  sfx.select();
  rebuildList(current()?.id);
}

async function shuffle() {
  if (S.list.length < 2) return;
  let target;
  do target = Math.floor(Math.random() * S.list.length); while (target === S.sel);
  S.busy = true;
  const dir = Math.sign(target - S.sel);
  const delay = clamp(700 / Math.abs(target - S.sel), 18, 90);
  while (S.sel !== target) {
    S.sel += dir;
    sfx.move();
    renderShelf();
    await wait(delay);
  }
  sfx.select();
  S.busy = false;
  updateUI();
}

// A, Entrée ou clic sur le jeu choisi : sa fiche s'ouvre, avec « Jouer » déjà sélectionné
function quickPlay() {
  const g = current();
  if (!g) return;
  const el = shelfEls.get(g.id);
  el?.animate(
    [{ transform: el.style.transform }, { transform: el.style.transform + ' scale(.94)' }, { transform: el.style.transform }],
    { duration: 260, easing: 'ease-out' }
  );
  openSheet(g);
}

// ================= Inspection =================
const START_T = 'translate3d(0px, 0px, -200px)'; // d'où vient le boîtier, et où il repart
function focusT() {
  const f = S.focus;
  const z = 230 + (f.zoom ? 150 : 0);
  if (S.mode === 'cart') return `translate3d(${W / 2}px, 60px, -260px)`;
  const x = S.mode === 'open' ? W / 2 : 0;
  return `translate3d(${x}px, -6px, ${z}px) rotateX(${f.rx}deg) rotateY(${f.ry}deg)`;
}
const slotT = () => `translate3d(${W / 2}px, -6px, ${230 + (S.focus.zoom ? 150 : 0) - D / 2}px) scale(.6)`;
const cartT = () => `translate3d(0px, -16px, ${290 + (S.focus.zoom ? 130 : 0)}px) rotateY(${S.focus.cry}deg)`;

function applyFocus() {
  const f = S.focus;
  if (!f) return;
  f.el.style.transform = focusT();
  f.el.classList.toggle('open', S.mode === 'open' || S.mode === 'cart');
  f.el.classList.toggle('away', S.mode === 'cart');
  if (f.cart) f.cart.style.transform = cartT();
  updateUI();
}

// Jeu non installé : ouvre Steam / l'app Xbox sur le jeu pour l'installer
let installAsked = false;
async function installCurrent(g = current()) {
  if (!g?.notInstalled) return;
  sfx.select();
  try {
    if (g.source === 'cloud') {
      if (api.isMac && cloudMode() === 'launcher' && S.settings.cloudDirect !== false && !(await api.xboxAccount()).signedIn) {
        openMenu('set:account');
        return xboxLogin([], g);
      }
      showLaunch(g);
    }
    await api.storeInstall(g.source, g.appId);
    if (g.source !== 'cloud') installAsked = true;
    else { S.store = await api.storeList(); refreshShelf(); } // ce jeu passe en tête de l'accueil
    if (g.source === 'cloud') {
      if (cloudMode() !== 'launcher') toast(cloudMode() === 'xboxapp'
        ? `« ${g.name} » s'ouvre dans l'application Xbox : choisissez Jouer (Cloud)`
        : cloudMode() === 'app'
        ? `« ${g.name} » : cliquez sur Jouer (F11 pour le plein écran, Ctrl+W pour revenir au lanceur)`
        : `« ${g.name} » se lance en Cloud Gaming dans votre navigateur`);
      return;
    }
    toast(g.source === 'console'
      ? `Jouer à distance : choisissez votre console, puis lancez « ${g.name} » depuis son accueil (console allumée ou en mode Prêt à l'emploi)`
      : g.source === 'steam'
      ? `Steam s'ouvre pour installer « ${g.name} »`
      : `L'app Xbox s'ouvre sur « ${g.name} » : cliquez sur Installer`);
  } catch (e) {
    hideLaunch();
    toast(cleanErr(e), true);
  }
}
// ---- Rafraîchir la liste des jeux (bouton ⟳ / F5, et automatiquement au retour sur le lanceur) ----
// Rescanne les jeux installés (Steam, Epic, Xbox, Switch 2) et relit les bibliothèques
// (Steam, Xbox, Game Pass, Cloud) : un jeu acheté, téléchargé ou installé apparaît tout de suite.
let refreshing = false, lastAutoRefresh = 0;
async function refreshAll(manual) {
  if (refreshing) return;
  refreshing = true;
  document.body.classList.add('refreshing');
  if (manual) { sfx.select(); toast('Actualisation de la liste des jeux…'); }
  try {
    const before = new Set(S.store.map((g) => g.id));
    const { added, games } = await api.scan();
    S.games = games;
    const { catalog, errors } = await api.storeRefresh(manual);
    S.store = catalog;
    refreshShelf();
    const fresh = catalog.filter((g) => !before.has(g.id)).length;
    const parts = [];
    if (added) parts.push(`${added} jeu(x) installé(s) ajouté(s) à l'étagère`);
    if (fresh && before.size) parts.push(`${fresh} nouveau(x) jeu(x) dans vos bibliothèques`);
    if (parts.length) toast(parts.join(' — '));
    else if (manual) toast(errors.length ? errors.join(' — ') : 'Liste des jeux à jour', !!errors.length);
    if (added) newGamesArt();
  } catch (e) {
    if (manual) toast(cleanErr(e), true);
  } finally {
    refreshing = false;
    document.body.classList.remove('refreshing');
  }
}
// fin d'une partie en Cloud Gaming : temps de jeu et « dernière session » à jour
api.onCloudClosed(async () => {
  lastAutoRefresh = Date.now(); // pas besoin de tout rescanner
  S.store = await api.storeList();
  refreshShelf();
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'F5') { e.preventDefault(); if (S.overlay === 'consoles') scanConsoles(); else if (!S.overlay) refreshAll(true); }
});
// Retour sur le lanceur (après un achat dans l'app Xbox, une installation Steam…) : rafraîchissement discret
window.addEventListener('focus', () => {
  if (S.busy || Date.now() - lastAutoRefresh < 20000) return;
  lastAutoRefresh = Date.now();
  refreshAll(installAsked);
  installAsked = false;
});

function enterInspect(g = current()) {
  if (g?.notInstalled) return installCurrent();
  if (!g || S.busy) return;
  const el = buildCase(g);
  el.style.transition = 'none';
  el.style.transform = START_T;
  $('#focus-world').append(el);
  shelfEls.get(g.id)?.style.setProperty('visibility', 'hidden');
  el.offsetWidth;
  el.style.transition = '';
  S.focus = { g, el, rx: -3, ry: -8, zoom: false, cart: null, cry: 0 };
  S.mode = 'closed';
  $('#dim').classList.add('on');
  document.body.classList.add('inspecting');
  sfx.select();
  applyFocus();
}

function exitInspect() {
  const f = S.focus;
  if (!f) return;
  S.mode = 'shelf';
  S.busy = true;
  f.el.classList.remove('open', 'away');
  f.el.style.transform = START_T;
  f.el.style.opacity = 0;
  $('#dim').classList.remove('on');
  document.body.classList.remove('inspecting');
  sfx.back();
  updateUI();
  setTimeout(() => {
    f.el.remove();
    f.cart?.remove();
    S.focus = null;
    S.busy = false;
    shelfEls.get(f.g.id)?.style.setProperty('visibility', '');
  }, 560);
}

function openCase() {
  const f = S.focus;
  S.mode = 'open';
  f.ry = Math.round(f.ry / 360) * 360;
  f.rx = 0;
  sfx.open();
  applyFocus();
}
function closeCase() {
  S.mode = 'closed';
  sfx.close();
  applyFocus();
}
function turnOver() {
  const f = S.focus;
  if (S.mode === 'cart') f.cry += 180;
  else f.ry += 180;
  sfx.move();
  applyFocus();
}
function toggleZoom() {
  S.focus.zoom = !S.focus.zoom;
  sfx.move();
  applyFocus();
}
function rotate(btn) {
  const f = S.focus;
  const dy = { LEFT: -30, RIGHT: 30 }[btn] || 0;
  const dx = { UP: 12, DOWN: -12 }[btn] || 0;
  if (S.mode === 'cart') f.cry += dy;
  else { f.ry += dy; f.rx = clamp(f.rx + dx, -45, 45); }
  applyFocus();
}

function takeOut() {
  const f = S.focus;
  const c = buildCart(f.g);
  c.style.transition = 'none';
  c.style.transform = slotT();
  $('#focus-world').append(c);
  f.el.classList.add('cart-out');
  c.offsetWidth;
  c.style.transition = '';
  f.cart = c;
  f.cry = 0;
  S.mode = 'cart';
  sfx.out();
  applyFocus();
}

function putBack() {
  const f = S.focus;
  const c = f.cart;
  f.cart = null;
  S.mode = 'open';
  applyFocus();
  c.style.transform = slotT();
  sfx.close();
  S.busy = true;
  setTimeout(() => {
    c.remove();
    f.el.classList.remove('cart-out');
    S.busy = false;
  }, 550);
}

// --- Maintenir pour jouer ---
let hold = null;
function setHold(p) {
  document.documentElement.style.setProperty('--hold', p);
  S.focus?.cart?.classList.toggle('charging', p > 0 && p < 1);
}
function holdStart() {
  if (S.mode !== 'cart' || hold || S.busy || S.overlay) return;
  const t0 = performance.now();
  sfx.charge();
  hold = {};
  $('#toast').classList.add('hidden');
  const step = () => {
    const p = Math.min(1, (performance.now() - t0) / 700);
    setHold(p);
    if (p >= 1) {
      hold = null;
      setHold(0);
      insertAndPlay();
      return;
    }
    hold.raf = requestAnimationFrame(step);
  };
  hold.raf = requestAnimationFrame(step);
}
function holdEnd() {
  if (!hold) return;
  cancelAnimationFrame(hold.raf);
  hold = null;
  setHold(0);
  // appui trop court : on explique quoi faire
  toast(`Maintenez ${S.input === 'pad' ? 'A' : 'Entrée (ou le clic)'} enfoncé pour lancer le jeu`);
}

async function insertAndPlay() {
  const f = S.focus, c = f.cart;
  S.busy = true;
  updateUI();
  const z = 290 + (f.zoom ? 130 : 0);
  c.style.transition = 'transform .35s ease';
  c.style.transform = `translate3d(0px, -16px, ${z}px) rotateY(90deg)`;
  await wait(380);
  sfx.insert();
  c.style.transition = 'transform .45s cubic-bezier(.6, 0, .9, .4)';
  c.style.transform = `translate3d(0px, 900px, ${z}px) rotateY(90deg)`;
  await wait(400);
  const fl = $('#flash');
  fl.classList.remove('go');
  fl.offsetWidth;
  fl.classList.add('go');
  await play(f.g.id);
  await wait(650);
  c.remove();
  f.cart = null;
  f.el.classList.remove('cart-out');
  S.busy = false;
  exitInspect();
}

async function play(id) {
  const game = S.games.find((x) => x.id === id);
  if (game) showLaunch(game);
  try {
    const g = await api.launch(id);
    const local = S.games.find((x) => x.id === id);
    if (local) local.lastPlayed = g.lastPlayed;
    sfx.launch();
    updateUI();
    refreshShelf(); // ce jeu passe en tête de l'accueil
    saveLook();
    return true;
  } catch (e) {
    hideLaunch();
    toast(cleanErr(e), true);
    return false;
  }
}

// ================= Notice =================
function openBooklet() {
  const g = S.focus?.g || current();
  if (!g) return;
  $('#bk-left').innerHTML = `
    <small>NOTICE</small>
    <div class="art none" data-art="hero">${noart(g)}</div>
    <h2>${esc(g.name)}</h2>
    <p style="font-size:13px;color:#555">Plateforme : ${SRC[g.source] || 'PC'}</p>`;
  $('#bk-right').innerHTML = `
    <small>INFORMATIONS</small>
    <dl>
      ${g.publisher ? `<dt>Éditeur</dt><dd>${esc(g.publisher)}</dd>` : ''}
      ${g.version ? `<dt>Version</dt><dd>${esc(g.version)}</dd>` : ''}
      <dt>Temps de jeu</dt><dd>${fmtPlaytime(g.playtime)}</dd>
      <dt>Dernière session</dt><dd>${fmtDate(g.lastPlayed)}</dd>
      <dt>Ajouté le</dt><dd>${new Date(g.addedAt || Date.now()).toLocaleDateString(I18N.locale())}</dd>
      ${g.exePath ? `<dt>Exécutable</dt><dd>${esc(g.exePath)}</dd>` : ''}
      ${g.romPath ? `<dt>Fichier</dt><dd>${esc(g.romPath)}</dd>` : ''}
      ${g.titleId ? `<dt>Title ID</dt><dd>${esc(g.titleId.toUpperCase())}</dd>` : ''}
      ${g.args ? `<dt>Arguments</dt><dd>${esc(g.args)}</dd>` : ''}
    </dl>
    <small style="margin-top:10px">COMMANDES DU LANCEUR</small>
    <ul>
      <li>${glyph('A')} Ouvrir / sortir la cartouche</li>
      <li>${glyph('A')} maintenu : jouer</li>
      <li>${glyph('X')} Retourner</li>
      <li>${glyph('B')} Retour</li>
    </ul>`;
  paintArt($('#booklet'), g);
  S.overlay = 'booklet';
  $('#booklet').classList.remove('hidden');
  sfx.open();
  updateUI();
}
function closeBooklet() {
  S.overlay = null;
  $('#booklet').classList.add('hidden');
  sfx.close();
  updateUI();
}

// ================= Menu =================
// Tout est dans la page Paramètres (settings.js) ; seuls les menus de la page des consoles restent sur le côté
// toggle : interrupteur affiché à droite ; keep : le menu reste ouvert après l'action
function menuItems() {
  if (S.menuPage === 'profile') return profileItems();
  if (S.menuPage?.startsWith('set:')) return settingsCatItems(S.menuPage.slice(4));
  if (S.menuPage === 'controls') return controlsItems();
  if (S.menuPage === 'ctl') return ctlItems();
  if (S.menuPage === 'padpair') return padPairItems();
  if (S.menuPage === 'add') return addItems();
  if (S.menuPage === 'art') return artItems();
  if (S.menuPage === 'accountConsoles') return accountConsoleItems();
  if (S.menuPage === 'consoles') return consolesItems();
  if (S.menuPage === 'addconsole') return addConsoleItems();
  if (S.menuPage === 'xboxlogin') return xboxLoginItems();
  if (S.menuPage === 'power') return [...powerItems(), { label: 'Retour', act: closeMenu, keep: true, back: true }];
  return [];
}
// Mode console (lancé par la console de Boot Selector) : alimentation et profils à la place du plein écran
function powerItems() {
  return [
    { icon: 'user', label: 'Changer de profil', desc: 'Retour à « Qui joue aujourd’hui ? »', act: () => api.consolePower('profiles') },
    { icon: 'refresh', label: 'Redémarrer', desc: 'Revient au menu de démarrage (Boot Selector)', act: () => api.consolePower('reboot') },
    { icon: 'power', label: 'Éteindre', danger: true, act: () => api.consolePower('off') },
  ];
}

// Réinitialisation de la console : deux confirmations (tous les profils et tous les jeux du PC sont effacés)
async function resetConsole() {
  if (!await askConfirm('Réinitialiser la console ?', 'Tous les profils seront supprimés, avec leurs sauvegardes, leurs captures et leurs comptes. Les jeux installés sur le disque de la console seront effacés. Les jeux placés sur un autre disque sont gardés.', 'Continuer')) return;
  if (!await askConfirm('Tout effacer ?', 'C’est définitif : rien ne pourra être récupéré. La console va redémarrer, puis proposer de créer un profil.', 'Tout effacer')) return;
  api.consolePower('reset');
}

// Bouton d'alimentation (mode console) : bandeau « Que voulez-vous faire ? », grandes tuiles et bouton Fermer
const POWER_TILES = [
  { icon: 'power', label: 'Éteindre la console', act: () => api.consolePower('off') },
  { icon: 'refresh', label: 'Redémarrer la console', act: () => api.consolePower('reboot') },
  { icon: 'user', label: 'Changer de profil', act: () => api.consolePower('profiles') },
  { icon: 'grid', label: 'Bureau Windows', act: () => api.consolePower('desktop') },
];
const POWER_COLS = 3;
function openPower() {
  let el = $('#power');
  if (!el) {
    el = document.createElement('div');
    el.id = 'power';
    el.innerHTML = `<div class="pw-band"><h2>Que voulez-vous faire ?</h2><div class="pw-grid">${POWER_TILES.map((t, i) =>
      `<button class="pw-tile" data-i="${i}">${ico(t.icon)}<span>${t.label}</span></button>`).join('')}</div>
      <button class="pw-close" data-i="${POWER_TILES.length}">FERMER</button></div>`;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-i]');
      if (b) return runPower(+b.dataset.i);
      if (!e.target.closest('.pw-band')) closePower();
    });
    el.addEventListener('mousemove', (e) => {
      const b = e.target.closest('[data-i]');
      if (b && +b.dataset.i !== S.powIdx) { S.powIdx = +b.dataset.i; renderPower(); }
    });
    document.body.appendChild(el);
  }
  S.overlay = 'power';
  S.powIdx = 0;
  renderPower();
  el.classList.remove('hidden');
  requestAnimationFrame(() => el.classList.add('on'));
  sfx.select();
  updateUI();
}
function renderPower() {
  document.querySelectorAll('#power [data-i]').forEach((b) => b.classList.toggle('foc', +b.dataset.i === S.powIdx));
}
function closePower() {
  if (S.overlay !== 'power') return;
  S.overlay = null;
  const el = $('#power');
  el.classList.remove('on');
  setTimeout(() => S.overlay !== 'power' && el.classList.add('hidden'), 220);
  sfx.back();
  updateUI();
}
function runPower(i) {
  if (i >= POWER_TILES.length) return closePower();
  sfx.select();
  POWER_TILES[i].act();
}
function navPower(btn) {
  const n = POWER_TILES.length, close = n, i = S.powIdx;
  const rows = Math.ceil(n / POWER_COLS);
  let j = i;
  if (i === close) { if (btn === 'UP') j = (rows - 1) * POWER_COLS; }
  else {
    const r = Math.floor(i / POWER_COLS), c = i % POWER_COLS;
    if (btn === 'LEFT' && c > 0) j = i - 1;
    if (btn === 'RIGHT' && c < POWER_COLS - 1 && i + 1 < n) j = i + 1;
    if (btn === 'UP' && r > 0) j = i - POWER_COLS;
    if (btn === 'DOWN') j = i + POWER_COLS < n ? i + POWER_COLS : r < rows - 1 ? n - 1 : close;
  }
  if (j !== i) { S.powIdx = j; sfx.move(); renderPower(); }
}
// Catégorie « Jeu sélectionné »
function gameItems() {
  const cur = current();
  const g = cur?.notInstalled ? null : cur;
  return [
    cur?.notInstalled && { icon: cur.source === 'cloud' ? 'cloud' : cur.source === 'console' ? 'gamepad' : 'download',
      label: cur.source === 'cloud' ? 'Jouer en Cloud Gaming' : cur.source === 'console' ? 'Jouer à distance sur ma console' : 'Télécharger',
      desc: cur.source === 'cloud' ? `Ouverture : ${CLOUD_MODES[cloudMode()]}` : cur.source === 'console' ? 'Xbox allumée ou en veille' : 'Depuis la boutique du jeu', act: installCurrent },
    cur?.source === 'console' && { icon: 'install', label: 'Installer sur ma console', desc: 'Page du jeu sur xbox.com', act: () => consoleOpen('install') },
    !api.isMac && cur?.source === 'console' && { icon: 'xbox', label: 'Voir dans l’application Xbox', act: () => consoleOpen('app') },
    g && { icon: g.favorite ? 'star-full' : 'star', label: g.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris', act: () => toggleFav(g.id), keep: true },
    g && { icon: 'edit', label: 'Modifier ce jeu', desc: g.link ? 'Nom, lien, images' : 'Nom, exécutable, arguments, images', act: () => openModal(g.id) },
    g && { icon: 'image', label: 'Choisir la jaquette', desc: 'Parmi les images trouvées en ligne', arrow: true, act: () => openPicker(g) },
    (g?.exePath || g?.romPath || g?.installDir) && { icon: 'folder-open', label: 'Ouvrir le dossier du jeu', act: () => api.openFolder(g.id), keep: true },
    cur && { icon: 'close', label: cur.notInstalled ? 'Masquer ce jeu' : 'Retirer de l’étagère', desc: 'Les fichiers du jeu ne sont pas supprimés', act: () => remove(cur.id), danger: true },
  ].filter(Boolean);
}
function libraryItems() {
  const removed = S.settings.removed?.length;
  return [
    { icon: 'plus', label: 'Ajouter des jeux', desc: 'Exécutable, lien, dossier à scanner, jeu console', arrow: true, act: () => setMenuPage('add'), keep: true },
    { icon: 'image', label: 'Jaquettes', desc: 'Récupérer ou refaire les jaquettes automatiques', arrow: true, act: () => setMenuPage('art'), keep: true },
    { icon: 'refresh', label: 'Rafraîchir la liste des jeux', desc: api.isMac ? 'Raccourci ⌘R' : 'Raccourci : F5', act: () => refreshAll(true) },
    removed && { icon: 'undo', label: 'Restaurer les jeux retirés', status: `${removed} jeu${removed > 1 ? 'x' : ''} retiré${removed > 1 ? 's' : ''}`, act: restoreRemoved },
  ].filter(Boolean);
}
// ---- Mise à jour de Game Launcher (updater.js) ----
S.update = { status: 'idle' };
api.updateGet().then((s) => { S.update = s || S.update; });
api.onUpdateState((s) => {
  S.update = s;
  if (S.overlay === 'menu' && S.menuPage === 'set:general') renderMenu();
});
function updateItem() {
  const u = S.update, cur = u.current ? `Version installée : ${u.current}` : '';
  const item = (label, desc, act, value) => ({ icon: 'refresh', label, desc, value, act: act || (() => {}), keep: true });
  switch (u.status) {
    case 'dev': return item('Mises à jour', 'Indisponibles en mode développement');
    case 'checking': return item('Recherche d’une mise à jour…', cur);
    case 'none': return item('Game Launcher est à jour', `${cur} · A pour vérifier à nouveau`, () => api.updateCheck());
    case 'available': return item(`Installer la version ${u.version}`, `${cur} · Téléchargée puis installée au redémarrage de Game Launcher`, () => api.updateDownload(), 'Nouveau');
    case 'downloading': return item(`Téléchargement de la version ${u.version}…`, u.percent != null ? `${u.percent} %` : cur);
    case 'ready': return item(`Redémarrer pour installer la version ${u.version}`, `${cur} · Game Launcher se ferme puis revient à jour`, () => api.updateInstall(), 'Prêt');
    case 'error': return item('Rechercher une mise à jour', `Échec : ${u.error || 'erreur inconnue'}`, () => api.updateCheck());
    default: return item('Rechercher une mise à jour', cur, () => api.updateCheck());
  }
}function launcherItems() {
  return [
    { icon: 'trophy', label: 'Le récap de votre année', desc: 'Vos jeux, votre temps de jeu, vos goûts', arrow: true, act: () => openRecap() },
    { icon: 'gamepad', label: 'Mes consoles Xbox', desc: 'Jouer à distance sur le réseau local', arrow: true, act: () => openConsoles() },
    { icon: 'joystick', label: 'Ouvrir l’émulateur Switch 2', act: openEmulator },
  ];
}
function addItems() {
  return [
    { icon: 'play', label: api.isMac ? 'Un jeu Mac (.app)' : 'Un jeu PC (.exe)', desc: api.isMac ? 'Choisir une application' : 'Choisir l’exécutable du jeu', act: () => openModal() },
    { icon: 'link', label: 'Un jeu par lien', desc: 'Cloud Gaming xbox.com, jeu web, steam://…', act: addLinkGame },
    { icon: 'folder', label: 'Scanner un dossier de jeux', desc: `Recherche les fichiers ${localExtension} dans les sous-dossiers`, act: addScanFolder },
    { icon: 'gamepad', label: 'Un jeu console Xbox', desc: api.isMac ? 'Copiez le lien Xbox du jeu (⌘V)' : 'Copiez d’abord le lien xbox.com du jeu (ou Ctrl+V)', act: addConsoleGame },
    { label: 'Retour', act: () => setMenuPage('set:library'), keep: true, back: true },
  ];
}
// ---------- Consoles Xbox du réseau local (Jouer à distance) ----------
// S.consoles : consoles connues ; S.consolesBusy : recherche en cours
// la page et ses menus sont dans consoles.js
// les streams s'ouvrent dans une fenêtre du lanceur (et non dans le navigateur)
const inLauncher = () => cloudMode() === 'launcher' || (S.xbox?.signedIn && S.xbox.direct);
// S.xbox : { signedIn, direct } ; S.login : { code } pendant que l'on relie le compte
async function toggleXboxDirect() {
  S.settings = await api.setSettings({ xboxDirect: !S.xbox.direct });
  S.xbox = await api.xboxAccount();
}
async function xboxLogout() {
  await api.xboxLogout();
  S.me = S.recent = null;
  S.xbox = await api.xboxAccount();
  S.menuIdx = 0;
  toast('Compte Microsoft déconnecté du lanceur');
}
// ids : consoles à ouvrir dès que le compte est relié
async function xboxLogin(ids = [], game = null, accountList = false) {
  S.loginAccountList = accountList;
  S.loginGame = game;
  S.loginFrom = accountList && !S.cons ? 'set:account' : S.menuPage === 'set:account' ? 'set:account' : 'consoles'; // page où revenir
  S.login = null;
  S.linkFor = ids;
  setMenuPage('xboxlogin');
  try {
    S.login = await api.xboxLogin();
    if (S.menuPage === 'xboxlogin') { S.menuIdx = S.menu.findIndex((m) => !m.note); renderMenu(); S.menuIdx = S.menu.findIndex((m) => !m.note); renderMenu(); }
  } catch (e) {
    if (cleanErr(e) === 'Annulé') return;
    toast(cleanErr(e), true, 9000);
    if (S.menuPage === 'xboxlogin') setMenuPage(S.loginFrom);
  }
}
function xboxLoginItems() {
  return [
    S.loginAccountList && { note: 'Reliez votre compte pour afficher vos consoles ou ouvrez le site Xbox séparément.' },
    S.loginGame && { note: 'Une fois le compte relié, votre jeu démarrera dans le lecteur Cloud.' },
    S.linkFor.length && { note: 'Une seule fois : reliez votre compte pour jouer dans le lanceur, sans passer par le site. La console s’ouvrira ensuite toute seule.' },
    { note: S.login ? 'Ouvrez la page Microsoft, saisissez ce code et connectez-vous avec le compte de votre console. Le lanceur ne voit jamais votre mot de passe.' : 'Demande d’un code à Microsoft…' },
    S.login && { code: S.login.code, note: 'Code à saisir' },
    S.login && api.isMac && { icon: 'link', label: 'Valider dans Safari', desc: 'Seule la page de connexion Microsoft s’ouvre dans Safari.', act: () => api.xboxLoginPage('safari').catch(() => toast('Ouvrez microsoft.com/link dans Safari.', true)), keep: true },
    S.login && { icon: 'link', label: api.isMac ? 'Valider avec macOS' : 'Ouvrir microsoft.com/link', desc: api.isMac ? 'Fenêtre système Microsoft, puis retour au lanceur. Vous pouvez aussi saisir le code sur microsoft.com/link depuis votre téléphone.' : 'Dans votre navigateur ou sur votre téléphone', act: () => api.xboxLoginPage().catch(() => toast('Validation indisponible. Utilisez microsoft.com/link sur votre téléphone.', true, 9000)), keep: true },
    { note: 'Connexion non officielle, la même que Greenlight et Veyra : elle utilise l’identifiant du lecteur web de xbox.com. Microsoft ne la prend pas en charge et peut la bloquer.' },
    S.loginAccountList && { ...xboxSiteItem(), act: () => { api.xboxLoginCancel(); return xboxSiteItem().act(); } },
    S.linkFor.length && { icon: 'monitor', label: 'Passer par le site cette fois', act: () => { api.xboxLoginCancel(); openOnSite(S.linkFor); } },
    { label: 'Annuler', act: () => { api.xboxLoginCancel(); setMenuPage(S.loginFrom); }, keep: true, back: true },
  ].filter(Boolean);
}
api.onXboxLogin(async (r) => {
  S.login = null;
  S.me = S.recent = null;
  S.xbox = await api.xboxAccount();
  if (r.error) toast(r.error, true, 9000);
  else toast(S.linkFor.length ? 'Compte Microsoft relié : connexion à la console…' : S.loginFrom === 'set:account' ? 'Compte Microsoft relié' : 'Compte Microsoft relié : choisissez une console');
  if (S.overlay === 'menu' && S.menuPage === 'xboxlogin') {
    if (r.error) return setMenuPage(S.loginFrom);
    if (S.loginAccountList) {
      S.loginAccountList = false;
      return listAccountConsoles();
    }
    if (S.loginGame) {
      const game = S.loginGame;
      S.loginGame = null;
      closeMenu();
      return installCurrent(game);
    }
    if (S.loginFrom === 'set:account') { setMenuPage('set:account'); return loadAccount(); }
    closeMenu();
    if (S.cons) {
      await scanConsoles(); // le compte donne le modèle et l'état des consoles
      openConsolesById(S.linkFor);
    }
  }
});
function artItems() {
  return [
    { note: 'Les jaquettes viennent de SteamGridDB.' },
    { icon: 'download', label: 'Récupérer les jaquettes manquantes', desc: 'Seulement les jeux sans vraie jaquette', act: () => autoArt(false) },
    { icon: 'refresh', label: 'Refaire les jaquettes automatiques', desc: 'Remplace les jaquettes trouvées automatiquement par la meilleure version (pas celles choisies à la main)', act: () => autoArt(true) },
    { label: 'Retour', act: () => setMenuPage('set:library'), keep: true, back: true },
  ];
}
// Paramètres : page entière, catégories à gauche et options à droite (voir settings.js).
// Chaque option a une courte explication (desc) ; les choix à plusieurs valeurs affichent la valeur à droite (value).
const SETTINGS_CATS = [
  { id: 'game', icon: 'play', label: 'Jeu sélectionné', desc: 'Favori, jaquette, modification' }, // seulement si un jeu est sélectionné
  { id: 'account', icon: 'user', label: 'Compte', desc: 'Compte Xbox, jeux récents' },
  { id: 'pads', icon: 'gamepad', label: 'Manettes', desc: 'Connecter une manette sans fil' },
  { id: 'wifi', icon: 'wifi', label: 'Wi-Fi', desc: 'Réseaux sans fil, connexion' }, // Windows seulement
  { id: 'library', icon: 'books', label: 'Bibliothèque', desc: 'Ajouter des jeux, jaquettes, onglets' },
  { id: 'wall', icon: 'image', label: 'Fond d’accueil', desc: 'Image, vidéo, page HTML, Wallpaper Engine' },
  { id: 'general', icon: 'sliders', label: 'Lanceur', desc: 'Récap, consoles, affichage' },
  { id: 'lang', icon: 'keyboard', label: 'Langue', desc: 'Français, English, Español' },
  { id: 'folders', icon: 'folder', label: 'Dossiers de jeux', desc: `Rechercher des jeux (${localExtension})` },
  { id: 'xbox', icon: 'cloud', label: 'Xbox et Cloud Gaming', desc: 'Ouverture du Cloud, jeux sur console' },
  { id: 'emu', icon: 'joystick', label: 'Émulateurs', desc: 'Switch 2, PS2, Wii, GameCube, GBA : écran, langue, commandes' },
  { id: 'keys', icon: 'key', label: 'Clés et services', desc: 'Clés Steam et SteamGridDB (jaquettes)' },
  { id: 'shop', icon: 'download', label: 'Boutique', desc: 'Catalogue de jeux à télécharger' },
  { id: 'videos', icon: 'film', label: 'Vidéos', desc: 'Catalogue vidéo depuis un serveur' },
];
const yesNo = (v) => (v ? 'Activé' : 'Désactivé');
function settingsCatItems(cat) {
  const st = S.settings;
  const pages = {
    game: gameItems(),
    wall: cat === 'wall' ? wallItems() : [],
    account: accountItems(),
    pads: cat === 'pads' ? padItems() : [],
    wifi: cat === 'wifi' ? wifiItems() : [],
    lang: Object.entries(LANGS).map(([code, name]) => ({ label: name, desc: S.consoleMode ? 'Game Launcher et Windows (Windows : à la prochaine ouverture du profil)' : 'Langue de Game Launcher', toggle: I18N.lang === code, act: () => setLanguage(code), keep: true })),
    general: [
      ...launcherItems(),
      // fenêtre des paramètres du bureau de la console : pas de mise à jour (faite par le lanceur de la console)
      !S.settingsOnly && { section: 'Mise à jour' },
      !S.settingsOnly && updateItem(),
      !S.settingsOnly && { section: 'Aide' },
      !S.settingsOnly && { icon: 'bug', label: 'Signaler un bug', desc: 'Envoie une capture de l’accueil. Pour un autre écran : F8, ou L3 + R3 à la manette, sur cet écran', arrow: true, act: () => setTimeout(openBug, 450) },
      { section: 'Affichage' },
      !S.consoleMode && { label: 'Plein écran', desc: 'Raccourci : F11', toggle: document.body.classList.contains('fullscreen'), act: toggleFullscreen, keep: true },
      !S.consoleMode && !api.isMac && { label: 'Navigateur par défaut', desc: 'Ouvrir les liens web dans Game Launcher (réglage Windows)', act: () => api.browserDefault() },
      { label: 'Couleur de l’interface', desc: 'Automatique : la couleur dominante de votre avatar Xbox', value: accentName(), cycle: true, act: cycleAccent, keep: true },
      { label: 'Réduire le lanceur pendant le jeu', desc: 'Le lanceur se met de côté quand un jeu démarre', toggle: st.minimizeOnLaunch !== false, act: toggleMinimize, keep: true },
      ...(S.consoleMode && !S.settingsOnly ? [{ section: 'Console' }, ...powerItems(), S.canReset && { icon: 'trash', label: 'Réinitialiser la console', desc: 'Efface tous les profils et tous les jeux, comme après l’installation', danger: true, act: resetConsole }] : [{ section: 'Fermer' }, { icon: 'power', label: S.settingsOnly ? 'Fermer les paramètres' : 'Quitter Game Launcher', act: () => window.close() }]),
    ],
    library: [
      ...libraryItems(),
      { section: 'Jeux et onglets affichés' },
      { note: 'Les jeux non installés apparaissent grisés ; A permet de les télécharger ou d’y jouer.' },
      { label: 'Jeux non installés', desc: api.isMac ? 'Dans Steam' : 'Steam et Xbox, dans la bibliothèque complète', toggle: st.showStore !== false, act: toggleStore, keep: true },
      !api.isMac && { label: 'Ma bibliothèque Xbox', desc: 'Les jeux achetés sur votre compte Xbox', toggle: st.showXboxLibrary !== false, act: toggleXboxLibrary, keep: true },
      { label: api.isMac ? 'Jeux Game Pass dans le Cloud' : 'Catalogue PC Game Pass', desc: 'Les jeux inclus dans l’abonnement', toggle: st.showGamePass !== false, act: toggleGamePass, keep: true },
      { label: 'Onglet Cloud', desc: 'Les jeux jouables en Cloud Gaming', toggle: st.showCloud !== false, act: toggleCloud, keep: true },
      { label: 'Onglet Sur console', desc: 'Vos jeux Xbox jouables seulement sur console', toggle: st.showConsole !== false, act: toggleConsole, keep: true },
    ],
    folders: [
      { note: api.isMac ? 'Choisissez un dossier de jeux Mac. Dans Applications, seuls les jeux déclarés comme tels sont ajoutés.' : 'Chaque sous-dossier est considéré comme un jeu ; le lanceur choisit son .exe principal. Les jeux trouvés vont dans l’onglet PC (modifiables ensuite).' },
      { icon: 'plus', label: 'Ajouter un dossier à scanner…', desc: api.isMac ? 'Ex. ~/Games' : 'Ex. D:\\Jeux', act: addScanFolder },
      (st.scanFolders || []).length > 0 && { icon: 'refresh', label: 'Rechercher de nouveaux jeux', desc: 'Scanner à nouveau ces dossiers', act: rescanFolders, keep: true },
      (st.scanFolders || []).length > 0 && { section: 'Dossiers scannés (A pour retirer)' },
      ...(st.scanFolders || []).map((d) => ({ icon: 'folder', label: d.split(/[\\/]/).filter(Boolean).pop() || d, desc: d, value: 'Retirer', act: () => removeScanFolder(d), keep: true })),
    ].filter(Boolean),
    xbox: [
      api.isMac && cloudMode() === 'launcher' && { label: 'Jouer avec le compte Xbox relié', desc: 'Accès direct au Cloud sans le site, si le compte est relié dans Compte. Mode expérimental.', toggle: st.cloudDirect !== false, keep: true,
        act: async () => { S.settings = await api.setSettings({ cloudDirect: st.cloudDirect === false }); } },
      { label: 'Ouvrir le Cloud Gaming dans', desc: 'A pour changer. Jouer à distance : fenêtre du lanceur, sinon navigateur', value: CLOUD_MODES[cloudMode()], cycle: true, act: cycleCloudMode, keep: true },
      { label: 'Ajouter un jeu console…', desc: api.isMac ? 'Copiez le lien Xbox du jeu (⌘V)' : 'Copiez d’abord le lien xbox.com du jeu (ou Ctrl+V)', act: addConsoleGame },
      !api.isMac && { label: 'Quitter l’aperçu de play.xbox.com…', desc: 'Ouvre play.xbox.com : profil › « Quitter l’aperçu ». Le choix reste ensuite mémorisé', arrow: true,
        act: () => { api.cloudOpenPreview(); toast('Cliquez sur votre profil (en haut à droite) › « Quitter l’aperçu », puis fermez la fenêtre (Ctrl+W)', false, 9000); } },
    ],
    emu: api.isMac ? [
      { note: 'Ouvrez un émulateur pour régler sa langue et ses commandes. Placez les jeux dans les dossiers indiqués, puis actualisez avec F5.' },
      ...[['dolphin', 'Dolphin', 'Dolphin'], ['ps2', 'PCSX2', 'PS2'], ['gba', 'VisualBoyAdvance-M', 'GBA']].flatMap(([id, name, folder]) => [
        { label: 'Ouvrir ' + name, desc: '~/Games/' + folder, act: () => macEmulator(id, false) },
        { label: 'Choisir ' + name + '…', desc: st.emus?.[id] || 'Sélectionner une application Mac', act: () => macEmulator(id, true), keep: true },
      ]),
      { label: 'Changer l’émulateur Switch 2…', desc: st.switch2Emu || '~/Games/Switch 2', act: pickEmulator },
      { label: 'Switch 2 en plein écran', toggle: st.switch2Fullscreen !== false, act: toggleSwitch2Fullscreen, keep: true },
      { label: 'PS2 / Wii / GameCube en plein écran', toggle: st.retroFullscreen !== false, act: toggleRetroFullscreen, keep: true },
    ] : [
      ...switch2Items(),
      ...ps2Items(),
      { section: 'Affichage' },
      { label: 'Switch 2 en plein écran', toggle: st.switch2Fullscreen !== false, act: toggleSwitch2Fullscreen, keep: true },
      { label: 'PS2 / Wii / GameCube / GBA en plein écran', toggle: st.retroFullscreen !== false, act: toggleRetroFullscreen, keep: true },
      { label: 'GBA : émulateur intégré', desc: st.gbaBuiltin !== false ? 'Les jeux GBA s’ouvrent dans Game Launcher (mGBA)' : 'Les jeux GBA s’ouvrent dans VisualBoyAdvance-M', toggle: st.gbaBuiltin !== false, keep: true,
        act: async () => { S.settings = await api.setSettings({ gbaBuiltin: st.gbaBuiltin === false }); } },
      { section: 'Langue' },
      { label: 'Dolphin en français', desc: 'Menus et jeux Wii / GameCube', toggle: st.dolphinFr === true, act: () => toggleEmuLang('dolphin'), keep: true },
      st.ps2Builtin === false && { label: 'PCSX2 en français', desc: 'Menus de l’émulateur', toggle: st.ps2Fr === true, act: () => toggleEmuLang('ps2'), keep: true },
      st.ps2Builtin === false && { label: 'Langue des jeux PS2…', desc: 'Se règle dans le BIOS de la PS2', arrow: true, act: openPs2Bios },
      { section: 'Commandes et réglages' },
      { label: 'Commandes des émulateurs', desc: 'Touches clavier et boutons de manette', arrow: true, act: openControls, keep: true },
      { label: 'Changer l’émulateur Switch 2…', desc: 'Choisir un autre programme', act: pickEmulator },
    ],
    shop: [
      { icon: 'download', label: 'Ouvrir la boutique', desc: 'Jeux à télécharger et installer', arrow: true, act: () => { closeMenu(); openShop(); } },
      { icon: 'globe', label: 'Serveur de la boutique', desc: (st.shopServer ?? 'https://e-d.cloud/') || 'Aucun : catalogue d’un dossier Google Drive', ok: true, value: (st.shopServer ?? 'x') ? 'Activé' : 'Désactivé', act: askShopServer, again: true },
      (st.shopServer ?? 'x') && { icon: 'check', label: 'Code de cette installation', desc: 'À donner au propriétaire de la boutique pour qu’il l’autorise (copié en le choisissant)', arrow: true, act: showShopCode, keep: true },
      !(st.shopServer ?? 'x') && { icon: 'link', label: 'Lien du catalogue', desc: st.shopUrl || 'Lien de partage Google Drive du dossier des jeux (ou du fichier catalog.json)', ok: st.shopUrl !== '', value: st.shopUrl ? 'Enregistré' : st.shopUrl === '' ? 'À saisir' : 'Par défaut', act: askShopUrl, again: true },
    ],
    videos: [
      { icon: 'film', label: 'Ouvrir les vidéos', desc: 'Catalogue vidéo depuis le serveur', arrow: true, act: () => { closeMenu(); openVideos(); } },
      { icon: 'globe', label: 'Serveur vidéo', desc: st.videoServer || 'Aucun serveur configuré', ok: !!st.videoServer, value: st.videoServer ? 'Activé' : 'Désactivé', act: askVideoServerSetting, again: true },
      st.videoServer && { icon: 'check', label: 'Code de cette installation', desc: 'Même code que la boutique', arrow: true, act: showShopCode, keep: true },
    ],
    keys: [
      { label: 'Clé API Steam', desc: 'Pour voir vos jeux Steam non installés', ok: !!st.steamApiKey, value: st.steamApiKey ? 'Enregistrée' : 'À saisir', act: askSteamKey, again: true },
      { label: 'Clé SteamGridDB', desc: 'Pour récupérer les vraies jaquettes : une clé est déjà intégrée, la vôtre passe avant', ok: true, value: st.sgdbKey ? 'Enregistrée' : 'Intégrée', act: askSgdbKey, again: true },
    ],
  };
  return (pages[cat] || []).filter(Boolean);
}
function setMenuPage(p) {
  // en revenant à une page parente, on se replace sur l'élément d'où l'on venait
  const from = S.menuPage;
  if (!p.startsWith('set:')) S.setNav = false;
  S.setCat = p.startsWith('set:') ? p.slice(4) : { add: 'library', art: 'library', profile: 'account', padpair: 'pads' }[p] || S.setCat;
  S.menuPage = p;
  S.menuIdx = 0;
  if (p === 'set:emu' && from === 'controls') S.menuIdx = settingsCatItems('emu').findIndex((m) => m.act === openControls);
  const fromLabel = { add: 'Ajouter des jeux', art: 'Jaquettes', }[from];
  if (p === 'set:library' && fromLabel && !S.setNav) S.menuIdx = menuItems().findIndex((m) => m.label === fromLabel);
  if (S.menuIdx < 0) S.menuIdx = 0;
  renderMenu();
}
function renderMenu() {
  const closed = catClosed();
  S.menu = closed ? [] : menuItems();
  if (S.menuIdx >= S.menu.length) S.menuIdx = S.menu.length - 1; // un élément a disparu (dossier retiré…)
  if (S.menuIdx < 0) S.menuIdx = 0; // liste restée vide un moment (recherche de réseaux…)
  // on ne s'arrête jamais sur un titre de section
  if (S.menu[S.menuIdx]?.section || S.menu[S.menuIdx]?.note) S.menuIdx = S.menu.findIndex((m) => !m.section && !m.note);
  const cat = SETTINGS_CATS.find((c) => 'set:' + c.id === S.menuPage);
  const page = isSettingsPage();
  $('#menu').classList.toggle('setpage', page);
  document.body.classList.toggle('settings-on', page);
  if (page) renderSettingsNav();
  $('#menu h3').textContent = closed ? '' : cat ? (cat.id === 'game' && current()?.name) || cat.label
    : { accountConsoles: 'Consoles de mon compte', profile: 'Récemment joués', add: 'Ajouter des jeux', art: 'Jaquettes', consoles: 'Consoles › Options', addconsole: 'Connecter une console', xboxlogin: 'Mon compte Microsoft', power: 'Alimentation', padpair: 'Connecter un appareil', controls: 'Commandes des émulateurs', ctl: S.ctl?.label || 'Commandes' }[S.menuPage] || 'Menu';
  $('#menu').classList.toggle('wide', S.menuPage === 'ctl');
  $('#menu').classList.toggle('settings', S.menuPage !== 'ctl' && S.menuPage !== 'controls');
  const chip = (cls, icon, v) => `<em class="chip ${cls} ${v ? '' : 'none'}">${icon} ${esc(v || '—')}</em>`;
  $('#menu-items').innerHTML = S.menu
    .map((m, i) => m.section
      ? `<div class="mi-section">${esc(m.section)}</div>`
      : m.hero
      ? `<div class="mi-hero"><b class="mi-hero-art">${ico(m.hero.icon || 'gamepad')}</b><h4>${esc(m.hero.title)}</h4><p>${esc(m.hero.text)}</p></div>`
      : m.note
      ? `<div class="mi-note">${esc(m.note)}${m.code ? `<b class="mi-code">${esc(m.code)}</b>` : ''}</div>`
      : `<button class="mi ${i === S.menuIdx && !(page && S.setNav) ? 'on' : ''} ${m.primary ? 'primary' : ''} ${m.danger ? 'danger' : ''} ${m.back ? 'mi-back' : ''} ${m.desc ? 'two' : ''}" data-i="${i}">${
          m.img !== undefined ? `<b class="mi-img"${m.img ? ` style="background-image:url(${esc(JSON.stringify(m.img))})"` : ''}></b>` : ''}${
          m.icon ? `<b class="mi-ico">${ico(m.icon)}</b>` : ''}<span>${m.back ? ico('back') + ' ' : ''}${esc(m.label)}${
          m.desc ? `<small>${esc(m.desc)}</small>` : ''}${
          m.status ? `<small class="mi-status">${esc(m.status)}</small>` : ''}</span>${
          m.progress ? `<span class="mi-prog">${ico('trophy')}<b>${esc(m.progress.text)}</b><i><u style="width:${m.progress.percent}%"></u></i><b>${m.progress.percent} %</b></span>` : ''}${
          m.value ? `<em class="mi-val ${m.cycle ? 'cycle' : ''}">${m.ok ? ico('check') + ' ' : ''}${esc(m.value)}</em>` : ''}${
          m.toggle !== undefined ? `<i class="sw ${m.toggle ? 'on' : ''}"></i>` : ''}${
          m.arrow ? '<i class="mi-arrow">›</i>' : m.ext ? `<i class="mi-ext">${ico('external')}</i>` : ''}${
          m.chips ? `<span class="chips">${chip('kb', ico('keyboard'), m.chips[0])}${chip('pad', ico('gamepad'), m.chips[1])}</span>` : ''}</button>`)
    .join('');
  if (S.menuIdx <= S.menu.findIndex((m) => !m.section && !m.note)) $('#menu-items').scrollTop = 0; // le titre du premier groupe reste visible
  $('#menu-items .mi.on')?.scrollIntoView({ block: 'nearest' });
}
// sans page : le jeu sélectionné, ou le compte s'il n'y en a pas
function openMenu(page) {
  S.overlay = 'menu';
  S.menuPage = null;
  S.engine = undefined; // fonds Wallpaper Engine relus à chaque ouverture
  S.setNav = !page && S.input === 'pad'; // à la manette, on commence par choisir une catégorie
  setMenuPage(page || (current() ? 'set:game' : 'set:account'));
  if (isSettingsPage()) loadAccount();
  const m = $('#menu');
  m.classList.remove('hidden');
  requestAnimationFrame(() => m.classList.add('on'));
  sfx.select();
  updateUI();
}
function closeMenu() {
  if (S.wifiSetup) return;
  if (S.settingsOnly) return window.close(); // fenêtre des paramètres (bureau de la console) : fermée avec eux
  S.overlay = S.cons ? 'consoles' : null;
  const m = $('#menu');
  m.classList.remove('on');
  document.body.classList.remove('settings-on');
  S.sw2 = null; // relu à la prochaine ouverture (l'émulateur a pu changer ses réglages)
  if (!S.ps2?.installing) S.ps2 = null;
  setTimeout(() => S.overlay !== 'menu' && m.classList.add('hidden'), 260);
  updateUI();
}
async function runMenu(i) {
  const m = S.menu[i];
  if (!m || m.section || m.note) return;
  S.setNav = false;
  if (!m.keep) {
    const page = S.menuPage;
    closeMenu();
    const r = await m.act();
    // clé saisie ou annulée : on revient à la page des paramètres
    if (m.again && !S.overlay && !S.busy) openMenu(page);
    return r;
  }
  S.menuIdx = i;
  sfx.select();
  await m.act();
  if (S.overlay !== 'menu') return;
  renderMenu();
  setTimeout(() => S.overlay === 'menu' && renderMenu(), 300); // le plein écran arrive un peu après
}
// B : depuis les Paramètres on revient au menu principal
function menuBack() {
  if (S.wifiSetup) return; // installation : on sort par « Continuer » ou « Passer »
  if (S.cons && ['consoles', 'addconsole'].includes(S.menuPage)) return closeMenu(); // retour à la page des consoles
  if (S.menuPage === 'xboxlogin') api.xboxLoginCancel();
  if (S.menuPage?.startsWith('set:')) {
    if (S.setNav) { sfx.back(); return closeMenu(); }
    S.setNav = true; // des options à la liste des catégories
    sfx.move();
    return renderMenu();
  }
  const up = { padpair: 'set:pads', accountConsoles: S.cons ? 'consoles' : 'set:account', profile: 'set:account', add: 'set:library', art: 'set:library', xboxlogin: S.loginFrom, controls: 'set:emu', ctl: 'controls' }[S.menuPage];
  if (up) { sfx.move(); setMenuPage(up); }
  else closeMenu();
}

// ================= Commandes des émulateurs =================
async function openControls() {
  S.ctlList = await api.controlsList();
  setMenuPage('controls');
}
function controlsItems() {
  return [
    { note: 'Choisissez un émulateur, puis une commande, et appuyez sur la touche ou le bouton de manette voulu.' },
    ...(S.ctlList || []).map((e) => ({ label: e.label + (e.available ? '' : ' — introuvable'), act: () => openCtl(e.id), keep: true })),
    { label: 'Retour', act: () => setMenuPage('set:emu'), keep: true, back: true },
  ];
}
async function openCtl(id) {
  S.ctl = await api.controlsGet(id);
  const idx = S.menuIdx;
  setMenuPage('ctl');
  S.ctlBack = idx;
}
function ctlItems() {
  const c = S.ctl;
  if (!c) return [];
  const back = { label: 'Retour', act: () => { setMenuPage('controls'); S.menuIdx = S.ctlBack || 0; renderMenu(); }, keep: true, back: true };
  if (c.error) return [{ note: c.error }, back];
  return [
    c.single && { note: 'Switch 2 : une seule commande par bouton (la dernière choisie, clavier ou manette).' },
    ...c.groups.flatMap((g) => [
      { section: g.name },
      ...g.actions.map((a) => ({ label: a.label, chips: [a.kb, a.pad], act: () => startCapture(a), keep: true })),
    ]),
    { section: 'Réinitialiser' },
    { icon: 'undo', label: 'Rétablir les commandes par défaut (manette Xbox + clavier)', act: resetCtl, keep: true },
    back,
  ].filter(Boolean);
}
async function resetCtl() {
  const ok = await askConfirm('Rétablir les commandes ?', `Toutes les commandes de ${S.ctl.label} seront remplacées par celles par défaut (manette Xbox + clavier).`, 'Rétablir');
  S.overlay = 'menu';
  if (!ok) return renderMenu();
  try {
    S.ctl = await api.controlsReset(S.ctl.id);
    toast('Commandes par défaut rétablies');
  } catch (e) { toast(cleanErr(e), true); }
}

// Fenêtre « appuyez sur une touche » : clavier (keydown) ou manette (pollPad)
const CAPTURE_MS = 8000;
function startCapture(a) {
  const pad = [...(navigator.getGamepads?.() || [])].find(Boolean);
  S.cap = {
    action: a,
    until: performance.now() + CAPTURE_MS,
    prev: pad ? pad.buttons.map((b) => b.pressed || b.value > 0.5) : [],
    axPrev: pad ? pad.axes.map((v, i) => Math.abs(v - (padRest[pad.id]?.[i] || 0)) > 0.5) : [],
  };
  S.overlay = 'capture';
  $('#capture-title').textContent = `${S.ctl.label.replace(/ \(.*/, '')} · ${a.label}`;
  $('#capture').classList.remove('hidden');
  tickCapture();
  S.cap.timer = setInterval(tickCapture, 200);
  sfx.select();
  updateUI();
}
function tickCapture() {
  if (!S.cap) return;
  const left = Math.max(0, S.cap.until - performance.now());
  $('#capture-bar').style.width = `${(left / CAPTURE_MS) * 100}%`;
  if (!left) endCapture();
}
function endCapture() {
  if (!S.cap) return;
  clearInterval(S.cap.timer);
  S.cap = null;
  S.overlay = 'menu';
  S.padMute = performance.now() + 400; // le bouton encore enfoncé ne doit pas agir dans le menu
  $('#capture').classList.add('hidden');
  renderMenu();
  updateUI();
}
async function finishCapture(bind, kind) {
  if (!S.cap || S.cap.done) return;
  S.cap.done = true;
  const a = S.cap.action;
  endCapture();
  try {
    S.ctl = await api.controlsSet(S.ctl.id, a.id, bind, kind);
    const now = S.ctl.groups?.flatMap((g) => g.actions).find((x) => x.id === a.id);
    toast(bind ? `${a.label} : ${(bind.key ? now?.kb : now?.pad) || 'enregistré'}` : `${a.label} : commande effacée`);
    sfx.select();
  } catch (e) { toast(cleanErr(e), true); }
  renderMenu();
}
function captureKey(e) {
  if (e.repeat) return;
  if (e.key === 'Escape') return endCapture();
  if (e.key === 'Delete') return finishCapture(null);
  let key = e.code;
  const m = /^(?:Key([A-Z])|Digit(\d)|Numpad(\d))$/.exec(e.code);
  if (/^[a-z0-9]$/i.test(e.key)) key = e.key.toUpperCase();
  else if (m) key = m[1] || m[2] || m[3];
  else if (e.code === 'NumpadEnter') key = 'Enter';
  finishCapture({ key, scan: e.code });
}
function capturePad(pad) {
  const c = S.cap;
  pad.buttons.forEach((b, i) => {
    const down = b.pressed || b.value > 0.5;
    if (down && !c.prev[i] && i <= 16) finishCapture({ b: i });
    c.prev[i] = down;
  });
  const rest = padRest[pad.id] || [];
  pad.axes.slice(0, 4).forEach((v, i) => {
    const d = v - (rest[i] || 0);
    const out = Math.abs(d) > 0.7;
    if (out && !c.axPrev[i] && Math.abs(rest[i] || 0) < 0.3) finishCapture({ a: i, d: d > 0 ? '+' : '-' });
    c.axPrev[i] = Math.abs(d) > 0.5;
  });
}
$('#menu-items').addEventListener('click', (e) => {
  const b = e.target.closest('.mi');
  if (b) runMenu(+b.dataset.i);
});

async function toggleFav(id) {
  const g = S.games.find((x) => x.id === id);
  S.games = await api.save({ id, favorite: !g.favorite });
  toast(g.favorite ? 'Retiré des favoris' : 'Ajouté aux favoris');
  rebuildList(id);
}
// ---- Fenêtre de confirmation (clavier, souris et manette) ----
// opts.html : texte en HTML (liens) ; opts.input : { value, placeholder } → renvoie le texte saisi
function askConfirm(title, text, okLabel, opts = {}) {
  return new Promise((resolve) => {
    S.overlay = 'confirm';
    const input = $('#confirm-input');
    S.confirm = (ok) => {
      S.overlay = null;
      S.confirm = null;
      $('#confirm').classList.add('hidden');
      input.classList.add('hidden');
      updateUI();
      resolve(ok && opts.input ? input.value.trim() : ok);
    };
    $('#confirm-title').textContent = title;
    $('#confirm-ok').className = 'btn ' + (opts.input ? 'primary' : 'danger');
    $('#confirm-text')[opts.html ? 'innerHTML' : 'textContent'] = text;
    input.classList.toggle('hidden', !opts.input);
    if (opts.input) {
      input.value = opts.input.value || '';
      input.placeholder = opts.input.placeholder || '';
      setTimeout(() => input.focus(), 50);
    }
    $('#confirm-ok').innerHTML = `${glyph('A')} ${esc(okLabel)}`;
    $('#confirm-cancel').innerHTML = `${glyph('B')} Annuler`;
    $('#confirm').classList.remove('hidden');
    sfx.select();
    updateUI();
  });
}
$('#confirm-ok').addEventListener('click', () => S.confirm?.(true));
$('#confirm-cancel').addEventListener('click', () => S.confirm?.(false));
$('#confirm-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); S.confirm?.(true); }
  if (e.key === 'Escape') { e.preventDefault(); S.confirm?.(false); }
});

// ================= Vraies jaquettes (SteamGridDB) =================
async function askSgdbKey() {
  const key = await askConfirm(
    'Clé SteamGridDB',
    `Les vraies jaquettes viennent de <b>SteamGridDB</b>, une base d'images gratuite.<br>
     1. Connectez-vous sur <a href="https://www.steamgriddb.com/profile/preferences/api" target="_blank">steamgriddb.com → Préférences → API</a> (compte Steam ou autre).<br>
     2. Cliquez sur « Generate API Key », copiez la clé et collez-la ici.<br>
     <small>Facultatif : une clé est déjà intégrée. La vôtre reste sur votre ordinateur, dans les réglages du lanceur ; videz le champ pour revenir à la clé intégrée.</small>`,
    'Enregistrer',
    { html: true, input: { value: S.settings.sgdbKey || '', placeholder: 'Clé API (32 caractères)' } }
  );
  if (key === false) return false;
  S.settings = await api.setSettings({ sgdbKey: key });
  toast(key ? 'Clé SteamGridDB enregistrée' : 'Clé intégrée de SteamGridDB utilisée');
  return !!key;
}
// --- Jeux non installés ---
async function askSteamKey() {
  const key = await askConfirm(
    'Clé Steam',
    `Pour afficher <b>tous vos jeux Steam</b>, y compris ceux qui ne sont pas installés, le lanceur demande la liste à Steam.<br>
     1. Ouvrez <a href="https://steamcommunity.com/dev/apikey" target="_blank">steamcommunity.com/dev/apikey</a> (connecté à votre compte Steam).<br>
     2. Dans « Nom de domaine », mettez par exemple <i>localhost</i>, acceptez les conditions, puis copiez la clé ici.<br>
     <small>La clé reste sur votre ordinateur. Le compte utilisé est celui connecté en dernier dans Steam sur cet ordinateur.</small>`,
    'Enregistrer',
    { html: true, input: { value: S.settings.steamApiKey || '', placeholder: 'Clé API Steam (32 caractères)' } }
  );
  if (key === false) return false;
  S.settings = await api.setSettings({ steamApiKey: key.trim() });
  toast(key ? 'Clé Steam enregistrée' : 'Clé Steam supprimée');
  if (key) refreshStore(true);
  else { S.store = await api.storeList(); refreshShelf(); }
  return !!key;
}
// Rafraîchit l'étagère si on y est (sinon au retour, comme pour les jaquettes)
function refreshShelf() {
  if (S.mode === 'shelf' && !S.overlay) rebuildList(current()?.id);
  else pendingGames = S.games; // appliqué dès le retour sur l'étagère
}
async function refreshStore(force) {
  if (force) toast('Recherche des jeux non installés…');
  try {
    const { catalog, errors } = await api.storeRefresh(force);
    S.store = catalog;
    refreshShelf();
    if (errors.length) toast(errors.join(' — '), true);
    else if (force) {
      const n = (f) => catalog.filter(f).length;
      toast(`À télécharger : ${n((g) => g.source === 'steam')} jeu(x) Steam, ${n((g) => g.source === 'xbox' && g.origin !== 'gamepass')} de votre bibliothèque Xbox, ${n((g) => g.origin === 'gamepass' && g.source === 'xbox')} du Game Pass — ${n((g) => g.source === 'cloud')} jeu(x) en Cloud Gaming`);
    }
  } catch (e) {
    if (force) toast(cleanErr(e), true);
  }
}
async function toggleStore() {
  S.settings = await api.setSettings({ showStore: S.settings.showStore === false });
  toast(S.settings.showStore ? 'Jeux non installés affichés dans la bibliothèque complète' : 'Jeux non installés masqués');
  rebuildList(current()?.id);
}
async function toggleConsole() {
  S.settings = await api.setSettings({ showConsole: S.settings.showConsole === false });
  S.store = await api.storeList();
  renderTabs();
  rebuildList(current()?.id);
  if (S.settings.showConsole) refreshStore(true);
}
// jeu console : installation sur la console (page Store) ou page dans l'app Xbox
async function consoleOpen(how) {
  const g = current();
  if (g?.source !== 'console') return;
  sfx.select();
  try {
    await api.consoleOpen(g.appId, how);
    toast(how === 'install'
      ? `xbox.com s'ouvre : cliquez sur « Installer sur » pour télécharger « ${g.name} » sur votre console`
      : api.isMac ? 'Ouverture de Xbox.com' : `L'app Xbox s'ouvre sur « ${g.name} »`, false, 6000);
  } catch (e) {
    toast(cleanErr(e), true);
  }
}
// jeu console ajouté depuis le lien de sa page Store (copié dans le presse-papiers)
async function addConsoleGame() {
  // un autre lien que xbox.com (Store / Cloud) : on propose d'en faire un jeu
  const t = String((await api.clipboardText().catch(() => '')) || '').trim();
  if (isLink(t) && !/xbox\.com\/[^/]+\/(games\/store|play\/launch)\//i.test(t)) return addLinkGame();
  try {
    const r = await api.consoleAddFromClipboard();
    if (r.opened) return toast(`Ouverture de « ${r.opened} » en Cloud Gaming…`);
    S.settings = r.settings;
    S.store = r.catalog;
    toast(`« ${r.name} » ajouté à l'onglet Sur console`);
    // on affiche les jeux « Sur console », sur le jeu ajouté
    if (S.mode === 'shelf') Object.assign(S, { tab: TABS.findIndex((x) => x.id === 'full'), plat: 'console', filter: 0 });
    rebuildList(`dl:console:${r.appId}`);
  } catch (e) {
    toast(cleanErr(e), true, 6000);
  }
}
async function toggleXboxLibrary() {
  S.settings = await api.setSettings({ showXboxLibrary: S.settings.showXboxLibrary === false });
  S.store = await api.storeList();
  rebuildList(current()?.id);
  if (S.settings.showXboxLibrary) refreshStore(true);
  else toast('Bibliothèque Xbox masquée');
}
const CLOUD_MODES = api.isMac ? { launcher: 'fenêtre du lanceur', browser: 'onglet du navigateur' } : {
  xboxapp: 'application Xbox',
  app: 'nouvelle fenêtre du navigateur',
  launcher: 'fenêtre du lanceur (expérimental)',
  browser: 'onglet du navigateur',
};
const cloudMode = () => {
  const mode = (S.settings.cloudModeV2 && S.settings.cloudMode) || 'xboxapp';
  if (!api.isMac) return mode;
  return mode === 'browser' || mode === 'app' ? 'browser' : 'launcher';
};
// Langue de l'interface : rechargée tout de suite ; en mode console, Windows suit aussi (compte du profil).
const LANGS = { fr: 'Français', en: 'English', es: 'Español' };
async function setLanguage(code) {
  if (code === I18N.lang) return;
  try { localStorage.setItem('console-lang', code); } catch {}
  try { await api.setLanguage(code); } catch (e) { console.error('Langue :', e); }
  // Windows ne change de langue qu'à l'ouverture de la session (et celle d'un profil reste ouverte en arrière-plan)
  if (S.consoleMode && !S.settingsOnly && await askConfirm('Langue de Windows', 'Windows passera dans la nouvelle langue à la prochaine ouverture de la session. La fermer et la rouvrir maintenant ?', 'Rouvrir la session')) return api.consolePower('relog');
  location.reload();
}
async function cycleCloudMode() {
  const keys = Object.keys(CLOUD_MODES);
  const next = keys[(keys.indexOf(cloudMode()) + 1) % keys.length];
  S.settings = await api.setSettings({ cloudMode: next, cloudModeV2: true });
  toast(`Cloud Gaming : ${CLOUD_MODES[next]}`);
}
async function toggleCloud() {
  S.settings = await api.setSettings({ showCloud: S.settings.showCloud === false });
  S.store = await api.storeList();
  rebuildList(current()?.id);
  if (S.settings.showCloud) refreshStore(true);
  else toast('Jeux Cloud Gaming masqués');
}
async function toggleGamePass() {
  S.settings = await api.setSettings({ showGamePass: S.settings.showGamePass === false });
  S.store = await api.storeList();
  rebuildList(current()?.id);
  if (S.settings.showGamePass) refreshStore(true);
  else toast('Catalogue Game Pass masqué');
}

// Exécute une action SteamGridDB ; demande la clé si besoin
async function withSgdb(fn) {
  try {
    return await fn();
  } catch (e) {
    const msg = cleanErr(e);
    if (msg === 'NO_KEY') return (await askSgdbKey()) && withSgdb(fn);
    toast(msg, true);
  }
}

function autoArt(redo = false) {
  return withSgdb(async () => {
    toast('Recherche des vraies jaquettes…');
    const r = await api.artAuto(redo);
    S.games = r.games;
    S.art = {};
    rebuildList(current()?.id);
    if (!r.total) return toast('Tous les jeux ont déjà une jaquette');
    toast(`${r.updated} jaquette(s) récupérée(s)${r.failed.length ? ` — introuvable : ${r.failed.join(', ')}` : ''}`, r.updated === 0);
  });
}
api.onArtProgress(({ done, total, name }) => toast(`Jaquettes ${done + 1}/${total} : ${name}…`));

// Recherche automatique des jaquettes des nouveaux jeux, en arrière-plan
function newGamesArt() {
  api.artAuto(false, true).catch(() => {});
}
// Une jaquette est arrivée : on rafraîchit l'étagère dès qu'on n'est pas en train d'inspecter un boîtier
let pendingGames = null;
function applyPendingArt() {
  if (!pendingGames || S.mode !== 'shelf' || S.overlay || S.busy) return;
  const old = new Map(S.games.map((g) => [g.id, g]));
  const games = pendingGames;
  pendingGames = null;
  const sameSet = games.length === old.size && games.every((g) => old.has(g.id));
  S.games = games;
  const changed = games.filter((g) => old.get(g.id)?.cover !== g.cover || old.get(g.id)?.hero !== g.hero);
  for (const g of changed) delete S.art[g.id];
  // des jeux ont été ajoutés ou retirés entre-temps, ou l'ordre des derniers jeux joués a changé
  if (!sameSet || (isHome() && homeList().some((g, i) => g.id !== S.list[i]?.id))) return rebuildList(current()?.id);
  // mise à jour sur place : seules les pochettes qui ont changé sont repeintes,
  // sans reconstruire l'étagère ni les onglets (sinon tout « clignote » à chaque pochette)
  const byId = new Map(games.map((g) => [g.id, g]));
  S.list = S.list.map((g) => byId.get(g.id) || g);
  for (const g of changed) {
    const el = shelfEls.get(g.id);
    if (el) paintArt(el, g);
  }
}
api.onArtUpdated((games) => { pendingGames = games; applyPendingArt(); });
setInterval(applyPendingArt, 1000);

// --- Choix manuel parmi les jaquettes proposées ---
// En haut : les fiches SteamGridDB qui correspondent (une par version du jeu, avec l'année) ;
// en dessous : les jaquettes de la fiche sélectionnée.
function openPicker(g, term) {
  return withSgdb(async () => {
    toast(`Recherche de « ${term || g.searchName || g.name} »…`);
    const games = await api.artCandidates(g.id, term);
    $('#toast').classList.add('hidden');
    S.pick = { g, games, gi: 0, list: [], heroes: [], idx: 0 };
    $('#picker-title').textContent = `Jaquette de « ${g.name} »`;
    S.overlay = 'picker';
    $('#picker').classList.remove('hidden');
    await loadPickerGame(0);
  });
}
async function loadPickerGame(gi) {
  const p = S.pick;
  p.gi = gi;
  p.list = [];
  p.idx = 0;
  $('#picker-games').innerHTML =
    p.games.map((c, i) => `<button data-gi="${i}" class="${i === gi ? 'on' : ''}">${esc(c.name)}${c.year ? `<small>${c.year}</small>` : ''}</button>`).join('') +
    `<button class="other" data-other="1">${ico('search')} Autre nom…</button>`;
  if (!p.games.length) {
    $('#picker-grid').innerHTML = `<div class="picker-empty">Aucun jeu trouvé sous ce nom.<br>Essayez « Autre nom… » avec le nom anglais du jeu.</div>`;
    return updateUI();
  }
  $('#picker-grid').innerHTML = `<div class="picker-empty">Chargement des jaquettes…</div>`;
  let art;
  try {
    art = await api.artOptions(p.g.id, p.games[gi].id);
  } catch (e) {
    art = { covers: [], heroes: [] };
    toast(cleanErr(e), true);
  }
  if (S.pick !== p || p.gi !== gi) return; // l'utilisateur a changé de fiche entre-temps
  p.list = art.covers;
  p.heroes = art.heroes;
  $('#picker-grid').innerHTML = art.covers.length
    ? art.covers.map((c, i) => `<img src="${esc(c.thumb)}" data-i="${i}" alt="" draggable="false">`).join('')
    : `<div class="picker-empty">Cette fiche n'a pas de jaquette.<br>Choisissez une autre version en haut (${glyph('LB')} ${glyph('RB')}).</div>`;
  renderPicker();
  updateUI();
}
function renderPicker() {
  document.querySelectorAll('#picker-grid img').forEach((im, i) => im.classList.toggle('on', i === S.pick.idx));
  document.querySelector('#picker-grid img.on')?.scrollIntoView({ block: 'nearest' });
}
async function pickerOtherName() {
  const g = S.pick.g;
  closePicker();
  const term = await askConfirm(
    'Chercher sous un autre nom',
    'Tapez le nom du jeu tel qu\'il est connu sur SteamGridDB (souvent le nom anglais), par exemple « Super Mario Galaxy Nintendo Switch ».',
    'Chercher',
    { input: { value: g.searchName || g.name } }
  );
  if (term) openPicker(g, term);
}
$('#picker-games').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.other) pickerOtherName();
  else loadPickerGame(+b.dataset.gi);
});
function closePicker() {
  S.overlay = null;
  S.pick = null;
  $('#picker').classList.add('hidden');
  updateUI();
}
async function choosePicked() {
  const { g, list, heroes, idx, games, gi } = S.pick;
  if (!list[idx]) return;
  closePicker();
  toast('Téléchargement de la jaquette…');
  S.games = await api.artApply(g.id, list[idx].url, heroes[0]?.url, games[gi]?.id);
  delete S.art[g.id];
  rebuildList(g.id);
  sfx.select();
  toast('Jaquette mise à jour');
}
$('#picker-grid').addEventListener('click', (e) => {
  const im = e.target.closest('img');
  if (!im) return;
  S.pick.idx = +im.dataset.i;
  choosePicked();
});
$('#picker').addEventListener('click', (e) => e.target.id === 'picker' && closePicker());

async function remove(id) {
  const g = S.games.find((x) => x.id === id) || S.store.find((x) => x.id === id);
  if (!g || S.busy) return;
  const auto = g.source !== 'manual';
  const ok = await askConfirm(
    g.notInstalled ? `Masquer « ${g.name} » ?` : `Retirer « ${g.name} » ?`,
    g.notInstalled
      ? "Ce jeu non installé ne sera plus proposé. Vous pourrez le remettre avec Paramètres → Bibliothèque → Restaurer les jeux retirés."
      : auto
      ? "Le jeu disparaît de l'étagère et ne sera plus ajouté par le scan. Les fichiers du jeu ne sont pas supprimés. Vous pourrez le remettre avec Paramètres → Bibliothèque → Restaurer les jeux retirés."
      : "Le jeu disparaît de l'étagère. Les fichiers du jeu ne sont pas supprimés.",
    g.notInstalled ? 'Masquer' : 'Retirer'
  );
  if (!ok) return;
  const i = S.sel;
  S.games = await api.remove(id);
  S.store = await api.storeList();
  S.settings = await api.getSettings();
  delete S.art[id];
  sfx.close();
  toast(`« ${g.name} » retiré de l'étagère`);
  rebuildList();
  S.sel = clamp(i, 0, Math.max(0, S.list.length - 1));
  renderShelf();
}
async function restoreRemoved() {
  const { added, games } = await api.restoreRemoved();
  S.games = games;
  S.store = await api.storeList();
  S.settings = await api.getSettings();
  rebuildList(current()?.id);
  toast(added ? `${added} jeu(x) remis sur l'étagère` : 'Aucun jeu à restaurer');
  if (added) newGamesArt();
}
async function scan() {
  toast('Recherche des jeux Steam, Epic et Switch 2…');
  const { added, games } = await api.scan();
  S.games = games;
  rebuildList(current()?.id);
  toast(added ? `${added} jeu(x) ajouté(s) à l'étagère !` : 'Aucun nouveau jeu trouvé.');
  if (added) newGamesArt();
}
// ---------- Dossiers de jeux à scanner ----------
// Écran de chargement pendant le scan (B / Échap : annuler)
function showScanLoading(dir) {
  let el = $('#scan-loading');
  if (!el) {
    el = document.createElement('div');
    el.id = 'scan-loading';
    el.className = 'scan-loading hidden';
    el.innerHTML = `<div class="sl-card">
      <div class="sl-spin"></div>
      <h4>Recherche de jeux…</h4>
      <p class="sl-dir"></p>
      <div class="sl-bar"><i></i></div>
      <p class="sl-now"></p>
      <p class="sl-found"></p>
      <button class="sl-cancel">Annuler</button>
    </div>`;
    document.body.appendChild(el);
    el.querySelector('.sl-cancel').addEventListener('click', cancelScan);
  }
  el.querySelector('.sl-dir').textContent = dir || '';
  el.querySelector('.sl-bar i').style.width = '0%';
  el.querySelector('.sl-bar').classList.add('indet');
  el.querySelector('.sl-now').textContent = 'Lecture du dossier…';
  el.querySelector('.sl-found').textContent = '';
  S.loadingPrev = S.overlay;
  S.overlay = 'loading';
  el.classList.remove('hidden');
  document.body.classList.add('scan-on');
  updateUI();
}
function hideScanLoading() {
  $('#scan-loading')?.classList.add('hidden');
  document.body.classList.remove('scan-on');
  if (S.overlay === 'loading') S.overlay = S.loadingPrev === 'menu' ? 'menu' : null;
  updateUI();
}
api.onFoldersProgress(({ root, i, total, name, found }) => {
  const el = $('#scan-loading');
  if (!el || S.overlay !== 'loading') return;
  el.querySelector('.sl-dir').textContent = root;
  el.querySelector('.sl-bar').classList.toggle('indet', !total);
  el.querySelector('.sl-bar i').style.width = total ? `${Math.round((i / total) * 100)}%` : '0%';
  el.querySelector('.sl-now').textContent = name ? `${Math.min(i + 1, total)} / ${total} · ${name}` : `${total} dossier(s) analysé(s)`;
  el.querySelector('.sl-found').textContent = found ? `${found} jeu(x) trouvé(s)` : '';
});
function cancelScan() {
  api.foldersCancel();
  $('#scan-loading .sl-now').textContent = 'Annulation…';
}
async function addScanFolder() {
  const dir = await api.foldersPick();
  if (!dir) return;
  showScanLoading(dir);
  let r;
  try { r = await api.foldersAdd(dir); } catch (e) { hideScanLoading(); return toast(cleanErr(e), true); }
  hideScanLoading();
  if (r.canceled) return toast('Scan annulé');
  S.games = r.games;
  S.settings = r.settings;
  const first = r.added ? S.games[S.games.length - 1] : null;
  if (first) goTab('manual');
  rebuildList(first?.id || current()?.id);
  if (S.overlay === 'menu') renderMenu();
  toast(r.added ? `${r.added} jeu(x) trouvé(s) dans ${r.dir} — ajoutés à l’onglet ${localPlatform} !`
    : r.found ? 'Ces jeux sont déjà sur l’étagère.' : `Aucun jeu (${localExtension}) trouvé dans ${r.dir}`);
  if (r.added) newGamesArt();
}
async function rescanFolders() {
  showScanLoading((S.settings.scanFolders || [])[0]);
  let r;
  try { r = await api.foldersRescan(); } finally { hideScanLoading(); }
  const { added, games } = r;
  S.games = games;
  rebuildList(current()?.id);
  toast(added ? `${added} nouveau(x) jeu(x) ajouté(s) !` : 'Aucun nouveau jeu trouvé.');
  if (added) newGamesArt();
}
async function removeScanFolder(d) {
  S.settings = await api.foldersRemove(d);
  toast(`Dossier retiré (les jeux déjà ajoutés restent sur l'étagère)`);
}
async function openEmulator() {
  try {
    if (api.isMac && !(await api.switch2Info()).exists && !(await pickEmulator())) return;
    await api.switch2Open();
    toast("Ouverture de l'émulateur Switch 2…");
  } catch (e) {
    toast(cleanErr(e), true);
  }
}
async function toggleSwitch2Fullscreen() {
  S.settings = await api.setSettings({ switch2Fullscreen: S.settings.switch2Fullscreen === false });
  toast(`Jeux Switch 2 en plein écran : ${S.settings.switch2Fullscreen ? 'Oui' : 'Non'}`);
}
async function toggleEmuLang(emu) {
  const key = emu === 'ps2' ? 'ps2Fr' : 'dolphinFr';
  const fr = S.settings[key] !== true;
  try {
    S.settings = await api.emuLangSet(emu, fr);
    toast(`${emu === 'ps2' ? 'PCSX2' : 'Dolphin'} : ${fr ? 'français' : 'langue par défaut'}`);
  } catch (e) { toast(cleanErr(e), true); }
}
async function openPs2Bios() {
  try {
    await api.ps2Bios();
    toast('BIOS PS2 : Configuration du système → Langue → Français, puis fermez PCSX2', false, 9000);
  } catch (e) { toast(cleanErr(e), true); }
}
async function toggleRetroFullscreen() {
  S.settings = await api.setSettings({ retroFullscreen: S.settings.retroFullscreen === false });
  toast(`Plein écran des émulateurs : ${S.settings.retroFullscreen ? 'Oui' : 'Non'}`);
}
async function macEmulator(id, choose) {
  try {
    const games = await api.macEmulator(id, choose);
    if (!games) return;
    S.games = games;
    S.settings = await api.getSettings();
    rebuildList(current()?.id);
    if (S.overlay === 'menu') renderMenu();
    toast('Émulateur enregistré');
  } catch (e) { toast(cleanErr(e), true); }
}
// Switch 2 : réglages de l'émulateur (Fritchii) faits ici, sans ouvrir son interface
const SW2_LABELS = {
  resolution_setup: { 3: '1x (720p / 1080p)', 5: '1,5x', 6: '2x', 7: '3x', 8: '4x' },
  use_docked_mode: { 1: 'TV', 0: 'Portable' },
  use_vsync: { 2: 'Activée', 1: 'Mailbox', 0: 'Désactivée' },
  language_index: { 2: 'Français', 1: 'English (US)', 5: 'Español', 12: 'English (UK)', 13: 'Français (Canada)', 14: 'Español (Latinoamérica)', 3: 'Deutsch', 4: 'Italiano', 0: '日本語' },
};
function loadSwitch2() {
  if (S.sw2Loading) return;
  S.sw2Loading = true;
  api.switch2Settings().then((r) => { S.sw2 = r; }, () => { S.sw2 = { exists: false }; }).finally(() => {
    S.sw2Loading = false;
    if (S.overlay === 'menu') renderMenu();
  });
}
// ---------- PS2 : émulateur intégré (PCSX2 installé et configuré par Game Launcher) ----------
const PS2_LABELS = {
  upscale: { 1: 'Native (PS2)', 2: '2x (720p)', 3: '3x (1080p)', 4: '4x (1440p)', 6: '6x (4K)' },
  aspect: { 'Auto 4:3/3:2': 'Auto (4:3)', '4:3': '4:3', '16:9': '16:9', Stretch: 'Étirer' },
  widescreen: { false: 'Non', true: 'Oui' },
  renderer: { '-1': 'Automatique', 14: 'Vulkan', 3: 'Direct3D 11', 15: 'Direct3D 12', 12: 'OpenGL' },
};
function loadPs2() {
  if (S.ps2Loading) return;
  S.ps2Loading = true;
  api.ps2emu('state').then((r) => { S.ps2 = r; }, () => { S.ps2 = { installed: false }; }).finally(() => {
    S.ps2Loading = false;
    if (S.overlay === 'menu') renderMenu();
  });
}
api.onPs2Progress((p) => {
  if (!S.ps2) return;
  S.ps2.installing = p;
  if (S.overlay === 'menu') renderMenu();
});
async function ps2Install() {
  if (S.ps2?.installing) return;
  S.ps2 = { ...S.ps2, installing: { got: 0, total: S.ps2?.size || 0 } };
  renderMenu();
  try {
    S.ps2 = await api.ps2emu('install');
    S.games = await api.list();
    rebuildList(current()?.id);
    toast(S.ps2.bios.length ? 'Émulateur PS2 installé' : 'Émulateur PS2 installé : ajoutez maintenant le BIOS de votre PS2');
  } catch (e) { S.ps2 = { ...S.ps2, installing: null }; toast(cleanErr(e), true); }
  if (S.overlay === 'menu') renderMenu();
}
async function ps2BiosLink() {
  const p = S.ps2 || {};
  const url = await askConfirm('Lien du BIOS PS2', 'Lien de partage Google Drive du dossier qui contient le BIOS de votre PS2 (partagé à « Tous les utilisateurs disposant du lien »). Il reste sur cette console.', 'Enregistrer',
    { input: { value: p.biosUrl || '', placeholder: 'https://drive.google.com/drive/folders/…' } });
  if (url === false || url == null) return updateUI();
  toast('BIOS PS2 : téléchargement…');
  try {
    const r = await api.ps2emu('biosUrl', url);
    S.ps2 = r.state;
    toast(!url ? 'Lien du BIOS retiré' : r.count ? (r.count > 1 ? `${r.count} BIOS téléchargés` : 'BIOS téléchargé') : 'Lien enregistré');
  } catch (e) { toast(cleanErr(e), true); S.ps2 = null; }
  updateUI();
}
async function ps2ImportBios(folder) {
  try {
    const r = await api.ps2emu('importBios', folder);
    if (r) { S.ps2 = r.state; toast(r.count > 1 ? `${r.count} BIOS importés` : 'BIOS importé'); }
  } catch (e) { toast(cleanErr(e), true); }
}
function ps2Items() {
  const st = S.settings;
  const head = { section: 'PS2 (intégré)' };
  const toggle = { label: 'PS2 : émulateur intégré', desc: st.ps2Builtin !== false ? 'PCSX2 installé et réglé par Game Launcher : seul le jeu s’affiche' : 'Les jeux PS2 s’ouvrent avec votre PCSX2', toggle: st.ps2Builtin !== false, keep: true,
    act: async () => { S.settings = await api.setSettings({ ps2Builtin: st.ps2Builtin === false }); S.ps2 = null; } };
  if (st.ps2Builtin === false) return [head, toggle];
  const p = S.ps2;
  if (!p) { loadPs2(); return [head, toggle, { note: 'Chargement…' }]; }
  if (p.installing) {
    const i = p.installing, pct = i.total ? Math.floor((i.got / i.total) * 100) : 0;
    return [head, toggle, { label: 'Installation de PCSX2…', desc: i.extract ? 'Décompression' : 'Téléchargement depuis pcsx2.net (GitHub)', value: i.extract ? '…' : pct + ' %', keep: true, act: () => {} }];
  }
  if (!p.installed) {
    return [head, toggle, { label: 'Installer l’émulateur PS2', desc: `PCSX2 ${p.version}, logiciel libre (${Math.round(p.size / 1e6)} Mo). Le BIOS et les sauvegardes d’un PCSX2 déjà présent sont repris`, arrow: true, keep: true, act: ps2Install }];
  }
  const cyc = (key, label, desc) => {
    const list = p.choices[key], cur = p.values[key];
    return { label, desc, value: PS2_LABELS[key][cur] ?? String(cur), cycle: true, keep: true,
      act: async () => {
        try { S.ps2 = await api.ps2emu('set', key, list[(list.indexOf(cur) + 1) % list.length]); } catch (e) { toast(cleanErr(e), true); }
      } };
  };
  const bios = p.bios || [];
  return [
    head, toggle,
    { label: 'BIOS PS2', desc: bios.length ? p.biosName || bios[0] : 'Indispensable : le fichier .bin du BIOS de votre propre PS2', ok: !!bios.length, value: bios.length ? 'Installé' : 'À importer', keep: true, act: () => ps2ImportBios(false) },
    { label: 'Importer un dossier de BIOS…', desc: 'Tous les BIOS d’un dossier', keep: true, act: () => ps2ImportBios(true) },
    { icon: 'link', label: 'Lien du BIOS PS2', desc: p.biosUrl || 'Dossier Google Drive de votre BIOS : téléchargé tout seul s’il manque', ok: !!p.biosUrl, value: p.biosUrl ? 'Enregistré' : 'À saisir', act: ps2BiosLink, again: true },
    bios.length > 1 && { label: 'BIOS utilisé', desc: 'Région de la console émulée', value: (p.biosName || bios[0]).replace(/\.bin$/i, ''), cycle: true, keep: true,
      act: async () => { try { S.ps2 = await api.ps2emu('setBios', bios[(bios.indexOf(p.biosName) + 1) % bios.length]); } catch (e) { toast(cleanErr(e), true); } } },
    cyc('upscale', 'Résolution', 'Plus haut = plus net, mais plus exigeant pour la carte graphique'),
    cyc('aspect', 'Format d’image', 'Auto : celui du jeu'),
    cyc('widescreen', 'Écran large (16:9)', 'Correctifs écran large, pour les jeux qui en ont'),
    cyc('renderer', 'Rendu graphique', 'Automatique convient presque toujours'),
    { label: 'Langue des jeux PS2…', desc: 'Se règle dans le BIOS de la PS2', arrow: true, act: openPs2Bios },
    { note: 'En jeu : bouton Xbox (ou Affichage + Menu) pour le menu de pause (sauvegarder, charger, quitter).' },
    { label: 'Réglages avancés de PCSX2…', desc: 'Ouvre l’interface de l’émulateur', arrow: true, act: () => api.ps2emu('open').catch((e) => toast(cleanErr(e), true)) },
  ].filter(Boolean);
}
function switch2Items() {
  const sw = S.sw2;
  if (!sw) { loadSwitch2(); return [{ section: 'Switch 2' }, { note: 'Chargement…' }]; }
  if (!sw.exists) return [{ section: 'Switch 2' }, { label: 'Choisir l’émulateur Switch 2…', desc: 'Fritchii (fritchii.exe)', act: pickEmulator }];
  const cyc = (key, label, desc) => {
    const list = sw.choices[key];
    const cur = sw.values[key];
    return { label, desc, value: SW2_LABELS[key][cur] ?? (cur === null ? 'Par défaut' : String(cur)), cycle: true, keep: true,
      act: async () => {
        const next = list[(list.indexOf(cur) + 1) % list.length];
        try { S.sw2 = await api.switch2Set(key, next); } catch (e) { toast(cleanErr(e), true); }
      } };
  };
  return [
    { section: 'Switch 2 (' + sw.name + ')' },
    !sw.config && { note: 'Lancez une fois un jeu Switch 2 pour que l’émulateur crée sa configuration.' },
    sw.config && cyc('resolution_setup', 'Résolution', 'Plus haut = plus net, mais plus exigeant pour la carte graphique'),
    sw.config && cyc('use_docked_mode', 'Mode de la console', 'TV : meilleure image ; Portable : plus léger'),
    sw.config && cyc('use_vsync', 'Synchronisation verticale', 'Évite les déchirures d’image'),
    sw.config && cyc('language_index', 'Langue des jeux', 'Langue de la console émulée'),
    { label: 'Clés de la console', desc: sw.keys ? 'prod.keys installé' : 'Choisir le fichier prod.keys de votre console', ok: sw.keys, value: sw.keys ? 'Installées' : 'À installer', keep: true,
      act: async () => { try { const r = await api.switch2Keys(); if (r) { S.sw2 = r; toast('Clés installées'); } } catch (e) { toast(cleanErr(e), true); } } },
    { label: 'Firmware', desc: sw.firmware ? 'Installé dans l’émulateur' : 'Facultatif, utile pour certains jeux : s’installe depuis l’émulateur (Outils › Installer le firmware)', ok: sw.firmware, value: sw.firmware ? 'Installé' : 'Absent', keep: true, act: () => (sw.firmware ? undefined : api.switch2Open().catch((e) => toast(cleanErr(e), true))) },
    { label: 'Réglages avancés de ' + sw.name + '…', desc: 'Ouvre l’émulateur (graphismes, mods, mises à jour)', arrow: true, act: () => api.switch2Open().catch((e) => toast(cleanErr(e), true)) },
  ].filter(Boolean);
}
async function pickEmulator() {
  const r = await api.switch2Pick().catch(e => { toast(cleanErr(e), true); });
  if (!r) return;
  S.games = r.games;
  S.settings = await api.getSettings();
  rebuildList(current()?.id);
  toast(`Émulateur : ${r.path}${r.added ? ` — ${r.added} jeu(x) ajouté(s)` : ''}`);
  return true;
}
async function toggleMinimize() {
  S.settings = await api.setSettings({ minimizeOnLaunch: S.settings.minimizeOnLaunch === false });
  toast(`Réduire au lancement : ${S.settings.minimizeOnLaunch ? 'Oui' : 'Non'}`);
}
// Plein écran de la fenêtre (géré par le processus principal, l'état est mémorisé)
async function toggleFullscreen() {
  const on = await api.toggleFullscreen();
  toast(on ? 'Plein écran activé (F11 pour quitter)' : 'Plein écran désactivé');
}
function setFullscreenUI(on) {
  document.body.classList.toggle('fullscreen', on);
  if (S.consoleMode) { $('#btn-fs').innerHTML = ico('power'); $('#btn-fs').title = 'Alimentation (profil, redémarrer, éteindre)'; return; }
  $('#btn-fs').innerHTML = ico(on ? 'shrink' : 'expand');
  $('#btn-fs').title = on ? 'Quitter le plein écran (F11)' : 'Plein écran (F11)';
}
api.onFullscreen(setFullscreenUI);
api.onUpdate((msg) => toast(msg, false, 6000));
$('#btn-fs').addEventListener('click', () => (S.consoleMode ? openPower() : toggleFullscreen()));

// ================= Fenêtre ajout / édition =================
function openModal(id = null, preset = {}) {
  S.editingId = id;
  S.overlay = 'modal';
  const form = $('#form');
  form.reset();
  const g = id ? S.games.find((x) => x.id === id) : null;
  $('#modal-title').textContent = g ? 'Modifier le jeu' : preset.link !== undefined ? 'Ajouter un jeu par lien' : 'Ajouter un jeu';
  const v = { ...preset, ...(g || {}) };
  for (const k of ['name', 'exePath', 'link', 'args', 'cover', 'hero']) form.elements[k].value = v[k] || '';
  form.elements.linkOpen.value = v.linkOpen || 'auto';
  form.elements.caseColor.value = colorOf(g || { source: 'manual' });
  syncLinkFields();
  $('#modal').classList.remove('hidden');
  (preset.link !== undefined && !preset.link ? form.elements.link : form.elements.name).focus();
}
// le choix « Ouvrir le lien dans » n'apparaît que s'il y a un lien web
function syncLinkFields() {
  const f = $('#form').elements;
  $('.link-open').classList.toggle('hidden', !/^https?:/i.test(f.link.value.trim()));
}
// Nom déduit du lien : slug Cloud xbox.com, sinon nom du site
function nameFromLink(url) {
  const cloud = url.match(/\/play\/(?:launch|games)\/([^/?#]+)\//i);
  if (cloud) return cloud[1].replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  try {
    const u = new URL(url);
    if (/^https?:$/.test(u.protocol)) return u.hostname.replace(/^www\./, '').split('.')[0].replace(/\b\w/g, (c) => c.toUpperCase());
  } catch {}
  return '';
}
const isLink = (s) => /^[a-z][a-z0-9+.-]+:\S+$/i.test(s) && !/^(javascript|vbscript|data|file|about|blob):/i.test(s) && !/^[a-z]:\\/i.test(s);
$('#form').elements.link.addEventListener('input', syncLinkFields);
$('#paste-link').onclick = async () => {
  const t = String((await api.clipboardText()) || '').trim();
  if (!isLink(t)) return toast('Le presse-papiers ne contient pas de lien', true);
  const f = $('#form').elements;
  f.link.value = t;
  if (!f.name.value.trim()) f.name.value = nameFromLink(t);
  syncLinkFields();
};
// Menu : « Ajouter un jeu par lien » (pré-rempli si un lien est copié)
async function addLinkGame() {
  const t = String((await api.clipboardText().catch(() => '')) || '').trim();
  const link = isLink(t) ? t : '';
  openModal(null, { link, name: link ? nameFromLink(link) : '' });
}
function closeModal() {
  S.overlay = null;
  $('#modal').classList.add('hidden');
  updateUI();
}
$('#form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  const data = {
    name: f.name.value.trim(),
    exePath: f.exePath.value.trim(),
    link: f.link.value.trim(),
    linkOpen: f.linkOpen.value,
    args: f.args.value.trim(),
    cover: f.cover.value.trim(),
    hero: f.hero.value.trim(),
    caseColor: f.caseColor.value,
  };
  // couleur identique à celle de la plateforme : on ne la fige pas sur le jeu
  const ref = S.games.find((x) => x.id === S.editingId) || { source: 'manual' };
  if (data.caseColor.toLowerCase() === sourceColor(ref).toLowerCase()) data.caseColor = '';
  if (data.link && !isLink(data.link)) return toast('Lien non valide (il doit commencer par https://, steam://…)', true);
  if (!data.name) data.name = nameFromLink(data.link);
  if (!data.name) return toast('Donnez un nom au jeu.', true);
  if (S.editingId) {
    data.id = S.editingId;
    delete S.art[S.editingId];
  } else if (!data.exePath && !data.link) {
    return toast('Choisissez un exécutable ou collez un lien.', true);
  }
  S.games = await api.save(data);
  const id = S.editingId || S.games[S.games.length - 1].id;
  closeModal();
  rebuildList(id);
  if (!data.cover) newGamesArt();
});
$('#modal-cancel').onclick = closeModal;
document.querySelectorAll('[data-pick]').forEach((btn) => {
  btn.onclick = async () => {
    const field = btn.dataset.pick;
    const file = field === 'exePath' ? await api.pickExe() : await api.pickImage();
    if (!file) return;
    const f = $('#form').elements;
    f[field].value = file;
    if (field === 'exePath' && !f.name.value) {
      f.name.value = file.split(/[\\/]/).pop().replace(/\.\w+$/, '').replace(/[_-]+/g, ' ');
    }
  };
});

// ================= Interface (légende, onglets, aide) =================
const KEYCAP = { DEL: 'Suppr', A: 'Entrée', B: 'Échap', X: 'X', Y: 'Y', LB: 'Q', RB: 'E', START: 'M', SELECT: 'S', RS: 'Z', LT: 'F', DPAD: ico('horizontal'), UPDOWN: ico('vertical') };
const PADCAP = { A: 'A', B: 'B', X: 'X', Y: 'Y', LB: 'LB', RB: 'RB', START: ico('list'), SELECT: ico('windows'), RS: 'R3', LT: 'LT', DPAD: ico('dpad'), UPDOWN: ico('dpad') };
function glyph(btn, extra = '') {
  const cap = (S.input === 'pad' ? PADCAP : KEYCAP)[btn] || btn;
  return `<span class="glyph g-${btn} ${extra}">${cap}</span>`;
}

const canSort = () => !isHome() && (searching() || section() !== 'hist');
const backAction = () => S.query ? { btn: 'B', label: 'Quitter la recherche', act: clearSearch } : !isHome() && { btn: 'B', label: 'Accueil', act: () => goTab('all') };

function actionsFor() {
  if (S.overlay === 'files') return filesActions();
  if (S.overlay === 'kbd') return keyboardActions();
  if (S.overlay === 'qr') return wifiScanActions();
  if (S.overlay === 'bug') return bugActions();
  if (S.overlay === 'power') return [{ btn: 'A', label: 'Valider', act: () => runPower(S.powIdx) }, { btn: 'B', label: 'Fermer', act: closePower }, { btn: 'START', act: closePower }];
  if (S.overlay === 'menu' && isSettingsPage() && S.setNav) return [{ btn: 'A', label: 'Ouvrir', act: enterSettings }, { btn: 'B', label: 'Fermer', act: menuBack }];
  if (S.overlay === 'menu' && S.wifiSetup) return [{ btn: 'A', label: 'Valider', act: () => runMenu(S.menuIdx) }];
  if (S.overlay === 'menu') return [{ btn: 'A', label: 'Valider', act: () => runMenu(S.menuIdx) }, { btn: 'B', label: 'Retour', act: menuBack }];
  if (S.overlay === 'sheet') return sheetActions();
  if (S.topOver != null) return [{ btn: 'A', label: 'Ouvrir', act: topOpen }, { btn: 'B', label: 'Revenir à la page', act: topLeave }];
  if (S.overlay === 'consoles') return consolesActions();
  if (S.overlay === 'apps') return appsActions();
  if (S.overlay === 'shop') return shopActions();
  if (S.overlay === 'videos') return videosActions();
  if (S.overlay === 'recap') return recapActions();
  if (S.overlay === 'launch') return [{ btn: 'B', label: 'Masquer', act: hideLaunch }];
  if (S.overlay === 'booklet') return [{ btn: 'B', label: 'Fermer la notice', act: closeBooklet }];
  if (S.overlay === 'loading') return [{ btn: 'B', label: 'Annuler', act: cancelScan }];
  if (S.overlay === 'picker') {
    const n = S.pick?.games.length || 0;
    return [
      { btn: 'A', label: 'Choisir', act: choosePicked },
      { btn: 'LB', act: () => n > 1 && loadPickerGame((S.pick.gi - 1 + n) % n) },
      { btn: 'RB', glyphs: ['LB', 'RB'], label: 'Version du jeu', act: () => n > 1 && loadPickerGame((S.pick.gi + 1) % n) },
      { btn: 'Y', label: 'Autre nom', act: pickerOtherName },
      { btn: 'B', label: 'Annuler', act: closePicker },
    ];
  }
  if (S.overlay === 'confirm') return [{ btn: 'A', label: 'Confirmer', act: () => S.confirm(true) }, { btn: 'B', label: 'Annuler', act: () => S.confirm(false) }];
  if (S.overlay === 'search') return S.input === 'pad'
    ? [
      { btn: 'A', label: 'Écrire', act: () => searchPress('A') },
      { btn: 'B', label: 'Effacer', act: () => searchPress('B') },
      { btn: 'X', label: 'Espace', act: () => searchPress('X') },
      { btn: 'LB', act: () => searchPress('LB') },
      { btn: 'RB', glyphs: ['LB', 'RB'], label: 'Résultats', act: () => searchPress('RB') },
      { btn: 'START', label: 'Valider', act: () => searchPress('START') },
    ]
    : [
      { btn: 'UPDOWN', label: 'Résultats' },
      { btn: 'A', label: 'Valider', act: () => closeSearch(true) },
      { btn: 'B', label: 'Annuler', act: () => closeSearch(false) },
    ];
  if (S.overlay) return [];
  if (S.mode === 'shelf' && S.zone === 'drop') return [
    { btn: 'A', label: 'Choisir', act: () => zoneItems()[S.zi]?.click() },
    { btn: 'B', label: 'Fermer', act: closeDrop },
  ];
  if (S.mode === 'shelf' && S.zone !== 'games') return [
    { btn: 'A', label: 'Ouvrir', act: () => zoneItems()[S.zi]?.click() },
    { btn: 'B', label: 'Revenir aux jeux', act: () => setZone('games') },
    { btn: 'LB', act: () => cyclePlat(-1) },
    { btn: 'RB', glyphs: ['LB', 'RB'], label: 'Catégorie', act: () => cyclePlat(1) },
    { btn: 'START', label: 'Paramètres', act: () => openMenu() },
  ];
  const has = S.list.length > 0;
  switch (S.mode) {
    case 'shelf':
      if (current()?.notInstalled) return [
        { btn: 'A', label: 'Ouvrir', act: quickPlay },
        current().source === 'console' && { btn: 'X', label: 'Installer sur la console', act: () => consoleOpen('install') },
        backAction(),
        { btn: 'LT', label: 'Rechercher', act: openSearch },
        S.list.length > 1 && { btn: 'Y', label: 'Mélanger', act: shuffle },
        { btn: 'LB', act: () => cyclePlat(-1) },
        { btn: 'RB', glyphs: ['LB', 'RB'], label: 'Catégorie', act: () => cyclePlat(1) },
        canSort() && { btn: 'SELECT', label: 'Trier', act: cycleSort },
        { btn: 'DEL', label: 'Masquer', act: () => remove(current().id), kbOnly: true },
        { btn: 'START', label: 'Paramètres', act: () => openMenu() },
      ].filter(Boolean);
      return [
        has && { btn: 'A', label: 'Ouvrir', act: quickPlay },
        has && { btn: 'X', label: 'Voir le boîtier', act: enterInspect },
        backAction(),
        { btn: 'LT', label: 'Rechercher', act: openSearch },
        S.list.length > 1 && { btn: 'Y', label: 'Mélanger', act: shuffle },
        { btn: 'LB', act: () => cyclePlat(-1) },
        { btn: 'RB', glyphs: ['LB', 'RB'], label: 'Catégorie', act: () => cyclePlat(1) },
        has && canSort() && { btn: 'SELECT', label: 'Trier', act: cycleSort },
        has && { btn: 'DEL', label: 'Retirer', act: () => remove(current().id), kbOnly: true },
        { btn: 'START', label: 'Paramètres', act: () => openMenu() },
      ].filter(Boolean);
    case 'closed':
      return [
        { btn: 'A', label: 'Ouvrir le boîtier', act: openCase },
        { btn: 'X', label: 'Retourner', act: turnOver },
        { btn: 'RS', label: 'Zoom', act: toggleZoom },
        { btn: 'B', label: 'Fermer', act: exitInspect },
      ];
    case 'open':
      return [
        { btn: 'A', label: 'Sortir la cartouche', act: takeOut },
        { btn: 'Y', label: 'Lire la notice', act: openBooklet },
        { btn: 'X', label: 'Retourner', act: turnOver },
        { btn: 'RS', label: 'Zoom', act: toggleZoom },
        { btn: 'B', label: 'Refermer', act: closeCase },
      ];
    case 'cart':
      return [
        { btn: 'A', label: 'Maintenir pour jouer', hold: true },
        { btn: 'X', label: 'Retourner', act: turnOver },
        { btn: 'Y', label: 'Lire la notice', act: openBooklet },
        { btn: 'RS', label: 'Zoom', act: toggleZoom },
        { btn: 'B', label: 'Remettre', act: putBack },
      ];
  }
  return [];
}

function renderHints() {
  paintTop();
  let html = '';
  if (S.overlay === 'sheet') html += `<div class="hint">${glyph('DPAD')}<span>${S.sheet.view ? 'Image suivante' : 'Choisir'}</span></div>`;
  else if (S.overlay === 'recap') html += S.recap.opening ? '' : `<div class="hint">${glyph('DPAD')}<span>Chapitre</span></div>`;
  else if (S.overlay === 'consoles' || S.overlay === 'apps' || S.overlay === 'shop' || (S.overlay === 'videos' && !S.vid.player)) html += `<div class="hint">${glyph('DPAD')}<span>Choisir</span></div>`;
  else if (S.overlay === 'kbd') html += `<div class="hint">${glyph('DPAD')}<span>Lettre</span></div>`;
  else if (S.overlay === 'files') html += `<div class="hint">${glyph('DPAD')}<span>Naviguer</span></div>`;
  else if (S.overlay === 'menu') html += `<div class="hint">${glyph('UPDOWN')}<span>Choisir</span></div>`;
  else if (S.overlay === 'search' && S.input === 'pad') html += `<div class="hint">${glyph('DPAD')}<span>Lettre</span></div>`;
  else if (!S.overlay && S.list.length) html += `<div class="hint">${glyph('DPAD')}<span>${S.mode === 'shelf' ? 'Naviguer' : 'Tourner'}</span></div>`;
  html += actionsFor()
    .filter((a) => a.label && !(a.kbOnly && S.input === 'pad'))
    .map((a) => `<div class="hint" data-btn="${a.btn}">${(a.glyphs || [a.btn]).map((b) => glyph(b, a.hold ? 'hold' : '')).join('')}<span>${a.label}</span></div>`)
    .join('');
  $('#hints').innerHTML = html;
}

// même menu dans le navigateur (fenêtre à part) : envoyé quand il change, le choix revient par api.onGo
function sendBrowserMenu() {
  const items = [{ id: 'search', icon: 'search', label: 'Rechercher' }, ...[...TABS, ...shownPlats()].map(({ id, icon, label }) => ({ id: 'tab:' + id, icon, label })),
    { id: 'consoles', icon: 'tv', label: 'Mes consoles Xbox', sep: true }, { id: 'shop', icon: 'download', label: 'Boutique' }, { id: 'videos', icon: 'film', label: 'Vidéos' },
    { id: 'apps', icon: 'grid', label: 'Applications' }, { id: 'web', icon: 'globe', label: 'Navigateur' }, { id: 'refresh', icon: 'refresh', label: 'Rafraîchir la liste des jeux' }, { id: 'menu', icon: 'gear', label: 'Paramètres' }];
  const menu = { items, accent: [S.settings?.accent, S.settings?.avatarColor].find((x) => /^#[0-9a-f]{6}$/i.test(x || '')) || null };
  const key = JSON.stringify(menu);
  if (key === sendBrowserMenu.last) return;
  sendBrowserMenu.last = key;
  api.browserMenu(menu);
}
api.onGo((id) => {
  if (S.overlay === id || S.busy) return; // page déjà ouverte
  if (S.overlay === 'menu') closeMenu();
  document.querySelector(id.startsWith('tab:') ? `#tabs [data-tab="${id.slice(4)}"]` : `#tabs [data-do="${id}"]`)?.click();
});
function renderTabs() {
  const item = (attrs, icon, label) => `<button ${attrs} title="${label}" aria-label="${label}">${ico(icon)}</button>`;
  sendBrowserMenu();
  const html = item('data-do="search"', 'search', 'Rechercher (F)')
    + [...TABS, ...shownPlats()].map((t) => item(`class="${!S.cons && !S.apps && !searching() && t.id === place() ? 'on' : ''}" data-tab="${t.id}"`, t.icon, t.label)).join('')
    + '<hr>' + item(S.cons ? 'data-do="consoles" class="on" aria-current="page"' : 'data-do="consoles"', 'tv', 'Mes consoles Xbox') + item('data-do="shop"', 'download', 'Boutique') + item('data-do="videos"', 'film', 'Vidéos') + item(S.apps ? 'data-do="apps" class="on" aria-current="page"' : 'data-do="apps"', 'grid', 'Applications') + item('data-do="web"', 'globe', 'Navigateur') + item('data-do="refresh"', 'refresh', api.isMac ? 'Rafraîchir (⌘R)' : 'Rafraîchir (F5)')
    + item('data-do="menu"', 'gear', 'Paramètres (M)');
  // inchangé : on ne touche à rien (sinon l'animation se rejoue)
  if (html !== renderTabs.last) { $('#tabs').innerHTML = renderTabs.last = html; paintFocus(); }
  const n = S.games.length, fav = S.games.filter((g) => g.favorite).length;
  $('#count').textContent = `${n} jeu${n > 1 ? 'x' : ''}${fav ? ` · ${fav} favori${fav > 1 ? 's' : ''}` : ''}`;
}
$('#tabs').addEventListener('click', (e) => {
  const t = e.target.closest('[data-tab]');
  if (!t || S.busy) return;
  if (S.overlay) forceCloseOverlay();
  if (S.mode !== 'shelf') return;
  goTab(t.dataset.tab);
});

function subText(g) {
  return !g ? ''
    : g.source === 'cloud'
    ? `Cloud Gaming · ${g.origin === 'owned' ? 'votre bibliothèque Xbox' : 'Game Pass Ultimate'}`
    : g.source === 'console'
    ? 'Sur console Xbox · non jouable sur cet ordinateur'
    : g.notInstalled
    ? `Non installé · ${g.origin === 'gamepass' ? 'Game Pass' : g.source === 'xbox' ? 'votre bibliothèque Xbox' : 'votre bibliothèque Steam'}${g.playtime ? ' · ' + fmtPlaytime(g.playtime) : ''}`
    : g.link
    ? `Lien · ${(g.link.match(/^https?:\/\/([^/]+)/i)?.[1] || g.link.split(':')[0] + '://').replace(/^www\./, '')}`
    : `${S.running.has(g.id) ? 'En cours · ' : ''}${SRC[g.source] || 'PC'} · ${fmtPlaytime(g.playtime)}`;
}

function updateUI() {
  const g = S.focus?.g || current();
  const states = { shelf: '', closed: 'FERMÉ', open: 'OUVERT', cart: 'CARTOUCHE SORTIE' };
  $('#cap-state').textContent = states[S.mode];
  $('#cap-title').textContent = g ? g.name : '';
  $('#cap-sub').textContent = subText(g);
  const n = S.list.length;
  $('#section').innerHTML = searching() ? `Recherche<small>${n} jeu${n > 1 ? 'x' : ''}</small>` : placeLabel();
  if (S.cons) consoleHeading();
  if (S.apps) appsHeading();
  if (S.mode === 'shelf') updateHero(g);
  renderHints();
}

function setInput(m) {
  if (S.input === m) return;
  S.input = m;
  renderTabs();
  if (S.overlay === 'menu' && isSettingsPage() && S.setNav) renderMenu();
  renderHints();
  // recherche ouverte : clavier virtuel à la manette, saisie directe au clavier
  if (S.overlay === 'search') {
    renderSearch();
    if (m === 'kb') $('#search-input').focus(); else $('#search-input').blur();
  }
}

// ================= Entrées =================
function press(btn) {
  if (S.overlay === 'modal') return;
  if (S.overlay === 'loading') { if (btn === 'B') cancelScan(); return; }
  if (S.overlay === 'search') {
    if (S.input === 'pad') searchPress(btn);
    else actionsFor().find((x) => x.btn === btn)?.act?.();
    return;
  }
  if (S.overlay === 'files' && ['LEFT', 'RIGHT', 'UP', 'DOWN', 'LB', 'RB'].includes(btn)) return navFiles(btn);
  if (S.overlay === 'kbd' && ['LEFT', 'RIGHT', 'UP', 'DOWN'].includes(btn)) return navKbd(btn);
  if (S.overlay === 'power' && ['LEFT', 'RIGHT', 'UP', 'DOWN'].includes(btn)) return navPower(btn);
  if (S.overlay === 'menu' && isSettingsPage() && btn === 'START') { if (S.menuPage === 'xboxlogin') api.xboxLoginCancel(); sfx.back(); return closeMenu(); }
  if (S.overlay === 'menu' && isSettingsPage() && navSettings(btn)) return;
  if (S.overlay === 'menu' && (btn === 'UP' || btn === 'DOWN')) {
    const n = S.menu.length;
    do S.menuIdx = (S.menuIdx + (btn === 'UP' ? -1 : 1) + n) % n;
    while (S.menu[S.menuIdx]?.section || S.menu[S.menuIdx]?.note);
    sfx.move();
    renderMenu();
    return;
  }
  if (S.overlay === 'sheet' && ['LEFT', 'RIGHT', 'UP', 'DOWN'].includes(btn)) return navSheet(btn);
  if (S.topOver != null) {
    if (['LEFT', 'RIGHT', 'UP', 'DOWN'].includes(btn)) return navTop(btn);
    if (btn !== 'A' && btn !== 'B') topLeave(); // les autres boutons agissent sur la page
  }
  if (S.overlay === 'consoles' && ['LEFT', 'RIGHT', 'UP', 'DOWN'].includes(btn)) return navConsoles(btn);
  if (S.overlay === 'apps' && ['LEFT', 'RIGHT', 'UP', 'DOWN'].includes(btn)) return navApps(btn);
  if (S.overlay === 'shop' && ['LEFT', 'RIGHT', 'UP', 'DOWN'].includes(btn)) return navShop(btn);
  if (S.overlay === 'videos' && S.vid.player && ['LEFT', 'RIGHT', 'UP', 'DOWN'].includes(btn)) return vidPlayerMove(btn);
  if (S.overlay === 'videos' && ['LEFT', 'RIGHT', 'UP', 'DOWN'].includes(btn)) return vidMove(btn);
  if (S.overlay === 'recap' && btn === 'UP') return topEnter();
  if (S.overlay === 'recap' && ['LEFT', 'RIGHT', 'UP', 'DOWN', 'LB', 'RB'].includes(btn)) return stepSlide(['LEFT', 'UP', 'LB'].includes(btn) ? -1 : 1);
  if (S.overlay === 'picker' && ['LEFT', 'RIGHT', 'UP', 'DOWN'].includes(btn)) {
    const n = S.pick.list.length, cols = 6;
    const d = { LEFT: -1, RIGHT: 1, UP: -cols, DOWN: cols }[btn];
    if (n) S.pick.idx = clamp(S.pick.idx + d, 0, n - 1);
    sfx.move();
    renderPicker();
    return;
  }
  if (S.busy && !S.overlay) return;
  const a = actionsFor().find((x) => x.btn === btn);
  if (a) {
    if (a.hold) holdStart();
    else a.act();
    return;
  }
  if (S.overlay) return;
  if (S.mode === 'shelf') {
    if (['LEFT', 'RIGHT', 'UP', 'DOWN'].includes(btn)) nav(btn);
  } else if (['LEFT', 'RIGHT', 'UP', 'DOWN'].includes(btn)) {
    rotate(btn);
  }
}
function release(btn) {
  if (btn === 'A') holdEnd();
}

// Clavier
const KEYMAP = {
  Enter: 'A', ' ': 'A', Escape: 'B', Backspace: 'B',
  x: 'X', y: 'Y', q: 'LB', e: 'RB', PageUp: 'LB', PageDown: 'RB',
  m: 'START', s: 'SELECT', z: 'RS', Delete: 'DEL', f: 'LT', '/': 'LT',
  ArrowLeft: 'LEFT', ArrowRight: 'RIGHT', ArrowUp: 'UP', ArrowDown: 'DOWN',
};
document.addEventListener('keydown', (e) => {
  if (S.overlay === 'capture') { e.preventDefault(); captureKey(e); return; }
  if (api.isMac && e.metaKey && e.ctrlKey && e.key.toLowerCase() === 'f') return;
  if (e.key === 'F11'){ e.preventDefault(); if (!S.consoleMode) toggleFullscreen(); return; }
  if (e.key === 'F8') { e.preventDefault(); if (!e.repeat) openBug(); return; }
  if (S.overlay === 'modal') { if (e.key === 'Escape') closeModal(); return; }
  if (e.target.matches?.('input')) return;
  // Ctrl+F : recherche
  if ((e.ctrlKey || (api.isMac && e.metaKey)) && e.key.toLowerCase() === 'f') { e.preventDefault(); setInput('kb'); openSearch(); return; }
  // recherche ouverte au clavier virtuel : une touche du clavier repasse en saisie directe
  if (S.overlay === 'search' && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) { setInput('kb'); return; }
  // Ctrl+V sur l'étagère : ajoute le jeu console dont le lien xbox.com est copié
  if ((e.ctrlKey || (api.isMac && e.metaKey)) && e.key.toLowerCase() === 'v' && !S.overlay) { e.preventDefault(); addConsoleGame(); return; }
  if (api.isMac && (e.metaKey || e.ctrlKey || e.altKey)) return;
  const btn = e.key === 'Tab' ? (e.shiftKey ? 'LB' : 'RB') : KEYMAP[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (!btn) return;
  e.preventDefault();
  setInput('kb');
  if (e.repeat && !['LEFT', 'RIGHT', 'UP', 'DOWN'].includes(btn)) return;
  press(btn);
});
document.addEventListener('keyup', (e) => {
  const btn = KEYMAP[e.key];
  if (btn) release(btn);
});

// Manette (API Gamepad, disposition standard Xbox)
const PADMAP = { 0: 'A', 1: 'B', 2: 'X', 3: 'Y', 4: 'LB', 5: 'RB', 6: 'LT', 8: 'SELECT', 9: 'START', 11: 'RS' };
const padPrev = {};
const dirs = {};
const padRest = {}; // position de repos des axes, par manette (corrige la dérive des sticks)
function pollPad(t) {
  const pad = [...(navigator.getGamepads?.() || [])].find(Boolean);
  // fenêtre en arrière-plan (ex. pendant une partie) : on ignore la manette
  if (pad && !document.hasFocus()) {
    for (const i of Object.keys(PADMAP)) padPrev[i] = !!pad.buttons[i]?.pressed;
    for (const k of Object.keys(dirs)) delete dirs[k];
    requestAnimationFrame(pollPad);
    return;
  }
  // capture d'une commande d'émulateur (puis courte pause) : la manette ne pilote pas le lanceur
  if (pad && (S.overlay === 'capture' || t < (S.padMute || 0))) {
    if (!padRest[pad.id]) padRest[pad.id] = [...pad.axes];
    if (S.overlay === 'capture' && S.cap) capturePad(pad);
    for (const i of Object.keys(PADMAP)) padPrev[i] = !!pad.buttons[i]?.pressed;
    for (const k of ['LEFT', 'RIGHT', 'UP', 'DOWN']) dirs[k] = { since: Infinity, last: t };
    requestAnimationFrame(pollPad);
    return;
  }
  if (pad) {
    if (!padRest[pad.id]) padRest[pad.id] = [...pad.axes];
    const rest = padRest[pad.id];
    // un axe qui n'est pas centré au repos est ignoré ; petite zone morte autour de la position de repos
    const axis = (i) => {
      const v = pad.axes[i] || 0;
      if (Math.abs(rest[i] || 0) > 0.3) return 0;
      return Math.abs(v - (rest[i] || 0)) < 0.25 ? 0 : v;
    };
    // L3 + R3 : signaler un bug (R3 ne fait alors pas son action)
    const both = !!(pad.buttons[10]?.pressed && pad.buttons[11]?.pressed);
    if (both && !padPrev.both) { setInput('pad'); openBug(); }
    padPrev.both = both;
    for (const [i, btn] of Object.entries(PADMAP)) {
      const down = !!pad.buttons[i]?.pressed;
      if (btn === 'RS' && both) { padPrev[i] = down; continue; }
      if (down && !padPrev[i]) { setInput('pad'); press(btn); }
      if (!down && padPrev[i]) release(btn);
      padPrev[i] = down;
    }
    const [lx, ly, rx, ry] = [axis(0), axis(1), axis(2), axis(3)];
    const held = {
      LEFT: pad.buttons[14]?.pressed || lx < -0.5,
      RIGHT: pad.buttons[15]?.pressed || lx > 0.5,
      UP: pad.buttons[12]?.pressed || ly < -0.5,
      DOWN: pad.buttons[13]?.pressed || ly > 0.5,
    };
    for (const [dir, on] of Object.entries(held)) {
      if (!on) { delete dirs[dir]; continue; }
      if (!dirs[dir]) { dirs[dir] = { since: t, last: t }; setInput('pad'); press(dir); }
      else if (t - dirs[dir].since > 380 && t - dirs[dir].last > 110) { dirs[dir].last = t; press(dir); }
    }
    // Stick droit : rotation libre du boîtier / de la cartouche
    if (S.focus && !S.overlay && !S.busy && (rx || ry)) {
      if (S.mode === 'cart') S.focus.cry += rx * 5;
      else { S.focus.ry += rx * 5; S.focus.rx = clamp(S.focus.rx - ry * 3, -45, 45); }
      applyFocus();
    }
  }
  requestAnimationFrame(pollPad);
}

// Souris : étagère
$('#shelf').addEventListener('click', (e) => {
  if (S.overlay === 'search' && e.target.closest('.tile')) closeSearch(true); // clic sur un résultat
  if (S.mode !== 'shelf' || S.overlay || S.busy) return;
  const c = e.target.closest('.tile');
  if (!c) return;
  const i = +c.dataset.idx;
  S.zone = 'games';
  if (i === S.sel) { renderShelf(); quickPlay(); } // deuxième clic : la fiche du jeu
  else { S.sel = i; sfx.move(); renderShelf(); }
});
let wheelLock = 0;
window.addEventListener('wheel', (e) => {
  if (S.overlay || S.busy) return;
  const now = performance.now();
  if (now - wheelLock < 90) return;
  wheelLock = now;
  const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  if (S.mode === 'shelf') move((d > 0 ? 1 : -1) * (isHome() ? 1 : metrics().cols));
  else if ((d < 0) !== S.focus.zoom) toggleZoom();
}, { passive: true });

// Souris : inspection (glisser pour tourner, clic pour ouvrir, maintenir la cartouche pour jouer)
let drag = null;
const focusEl = $('#focus');
focusEl.addEventListener('pointerdown', (e) => {
  if (!S.focus || S.busy || S.overlay) return;
  if (e.target.closest('.cart')) { holdStart(); return; }
  drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, onCase: !!e.target.closest('.case') };
  focusEl.setPointerCapture(e.pointerId);
});
focusEl.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 6) {
    drag.moved = true;
    S.focus.el.style.transition = 'none';
    if (S.focus.cart) S.focus.cart.style.transition = 'none';
  }
  if (!drag.moved) return;
  const f = S.focus;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.x = e.clientX;
  drag.y = e.clientY;
  if (S.mode === 'cart') f.cry += dx * 0.6;
  else { f.ry += dx * 0.5; f.rx = clamp(f.rx - dy * 0.3, -45, 45); }
  applyFocus();
});
focusEl.addEventListener('pointerup', () => {
  if (hold) holdEnd();
  if (!drag) return;
  const d = drag;
  drag = null;
  if (d.moved) {
    S.focus.el.style.transition = '';
    if (S.focus.cart) S.focus.cart.style.transition = '';
    return;
  }
  if (d.onCase && S.mode === 'closed') openCase();
  else if (d.onCase && S.mode === 'open') takeOut();
  else press('B');
});

// Boutons d'aide cliquables
$('#hints').addEventListener('pointerdown', (e) => {
  const h = e.target.closest('[data-btn]');
  if (h) press(h.dataset.btn);
});
document.addEventListener('pointerup', () => hold && holdEnd());
$('#booklet').addEventListener('click', closeBooklet);
$('#menu').addEventListener('pointerdown', (e) => e.stopPropagation());

// ================= Décor =================
function buildShapes() {
  // triangles au trait éparpillés en fond (positions fixes : le décor ne change pas à chaque lancement)
  const at = [[330, 120, 34, 10], [960, 60, 40, -14], [1290, 250, 26, 22], [520, 640, 38, -8], [1480, 560, 46, 16], [840, 790, 34, -20], [200, 760, 28, 30], [1130, 700, 22, 4]];
  $('#shapes').innerHTML = at.map(([x, y, s, a], i) => `<g transform="translate(${x} ${y}) rotate(${a})"><path style="animation-delay:-${i * 3}s" d="M0 ${-s}L${s} ${s * 0.6}L${-s} ${s}ZM0 ${-s}L${s * 0.1} ${s * 0.3}L${s} ${s * 0.6}M${s * 0.1} ${s * 0.3}L${-s} ${s}"/></g>`).join('')
    + '<path d="M-20 520L420 250M1180 930L1640 640M640 -20L760 60"/>';
}
function fitScale() {
  S.u = clamp(Math.min(innerWidth / 1920, innerHeight / 1080), 0.5, 1.8);
  document.documentElement.style.setProperty('--k', clamp(innerHeight / 880, 0.55, 1.35));
  document.documentElement.style.setProperty('--u', S.u + 'px');
}
async function initBattery() {
  if (!navigator.getBattery || !(await api.hasBattery().catch(() => false))) return;
  const b = await navigator.getBattery();
  const el = $('#batt');
  const show = () => {
    const pct = Math.round(b.level * 100);
    el.hidden = false;
    el.classList.toggle('charging', b.charging);
    el.classList.toggle('low', !b.charging && pct <= 20);
    el.querySelector('.cell i').style.width = pct + '%';
    el.querySelector('b').textContent = pct + ' %';
    el.title = b.charging ? `Batterie ${pct} % (en charge)` : `Batterie ${pct} %`;
  };
  for (const ev of ['levelchange', 'chargingchange']) b.addEventListener(ev, show);
  show();
}function tickClock() {
  $('#clock').textContent = new Date().toLocaleTimeString(I18N.locale(), { hour: '2-digit', minute: '2-digit' });
}
window.addEventListener('resize', () => { fitScale(); if (S.mode === 'shelf') renderShelf(); });

// ================= Statut des jeux =================
api.onStatus(({ id, running, playtime, error }) => {
  if (running) S.running.add(id);
  else S.running.delete(id);
  const g = S.games.find((x) => x.id === id);
  if (g && playtime != null) g.playtime = playtime;
  if (!running && S.launch?.id === id) hideLaunch(); // arrêté avant l'affichage de sa fenêtre
  if (error) toast(error, true);
  if (S.overlay === 'sheet') renderSheet();
  if (S.mode === 'shelf' && !S.overlay && !S.busy) rebuildList(current()?.id);
  else updateUI();
});

// ================= Démarrage =================
(async () => {
  // les scripts suivants (fiche, consoles, fond…) doivent être chargés
  if (document.readyState === 'loading') await new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true }));
  buildShapes();
  fitScale();
  tickClock();
  setInterval(tickClock, 15000);
  initBattery();
  const [games, running, settings] = await Promise.all([api.list(), api.running(), api.getSettings()]);
  S.games = games;
  S.running = new Set(running);
  S.settings = settings;
  S.wifiSetup = !api.isMac && await api.wifiSetupMode?.();
  if (S.wifiSetup) {
    document.body.classList.add('wifi-setup');
    $('#menu').insertAdjacentHTML('afterbegin', `<div class="ws-ill">${illus('wifi')}</div>`);
    requestAnimationFrame(pollPad);
    return openMenu('set:wifi');
  }
  applyAccent(); // couleur de l'avatar retenue la dernière fois ; relue avec le profil
  loadWall();
  S.store = await api.storeList();
  refreshStore(false); // en arrière-plan, une fois par jour
  S.consoleMode = await api.consoleMode();
  S.canReset = await api.consoleCanReset();
  S.settingsOnly = await api.settingsOnly();
  if (S.settingsOnly) { document.body.classList.add('settings-only'); openMenu('set:general'); }
  setFullscreenUI(await api.isFullscreen());
  renderTabs();
  rebuildList();
  requestAnimationFrame(pollPad);
  loadAccount().catch(() => {});
  loadStorage();
  if (!games.length) scan();
  else newGamesArt(); // jeux Switch 2 ajoutés au démarrage, etc.
})();
