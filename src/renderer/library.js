// Bibliothèque : panneau de gauche (sections, stockage), plateformes en haut, tri, filtre et nombre de jeux.
// La grille elle-même (tuiles, défilement) est dans app.js.
// S.plat : plateforme choisie ; S.filter : indice dans FILTERS ; S.drop : liste ouverte ('sort' ou 'filter')
const FILTERS = [
  ['Tous', () => true],
  ['Installés', (g) => !g.notInstalled],
  ['Non installés', (g) => g.notInstalled && g.source !== 'cloud'],
  ['Favoris', (g) => g.favorite],
];
const section = () => TABS[S.tab].id;
const searching = () => !!(S.query || '').trim();
const byName = (a, b) => a.name.localeCompare(b.name, I18N.lang);
const byPlayed = (a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) || byName(a, b);

// Accueil : les derniers jeux joués, Cloud compris, du plus récent au plus ancien.
// Moins de HOME_MIN jeux joués : les derniers ajoutés complètent la rangée.
const HOME_MAX = 20, HOME_MIN = 12;
function homeList() {
  const played = [...S.games, ...S.store.filter((g) => g.source === 'cloud')].filter((g) => g.lastPlayed).sort(byPlayed).slice(0, HOME_MAX);
  const others = S.games.filter((g) => !g.lastPlayed).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0) || byName(a, b));
  return [...played, ...others.slice(0, Math.max(0, HOME_MIN - played.length))];
}

// ----- Jeux d'une section, avant le choix de la plateforme et du filtre -----
function sectionGames(id) {
  if (id === 'fav') return S.games.filter((g) => g.favorite);
  if (id === 'hist') return [...S.games, ...S.store].filter((g) => g.lastPlayed);
  if (id === 'full') return [...S.games, ...S.store.filter((g) => g.source === 'cloud' || g.source === 'console' || S.settings.showStore !== false)];
  return [...S.games];
}
const onPlat = (g, id) => id === 'all' ? true
  : id === 'gamepass' ? g.source === 'xbox' && g.origin === 'gamepass'
  : id === 'xbox' ? g.source === 'xbox' && g.origin !== 'gamepass'
  : g.source === id;
const shownPlats = (games) => PLATS.filter((p) => p.id === 'all' || p.id === S.plat || games.some((g) => onPlat(g, p.id)));
const hasFilter = () => section() === 'full';
function libraryList(cmp) {
  const l = sectionGames(section()).filter((g) => onPlat(g, S.plat) && (!hasFilter() || FILTERS[S.filter][1](g)));
  return l.sort(section() === 'hist' ? byPlayed : cmp);
}

// ----- Panneau de gauche -----
function sideHtml() {
  const me = S.me && !S.me.error ? S.me : null;
  const pic = me?.pic ? ` style="background-image:url(${esc(JSON.stringify(me.pic))})"` : '';
  const row = (attrs, icon, label, n) => `<button ${attrs}>${ico(icon)}<span>${esc(label)}</span>${n == null ? '' : `<em>${n}</em>`}</button>`;
  const st = S.storage;
  return `<button class="sd-me" data-do="account" title="Compte"><b class="set-pic"${pic}>${me?.pic ? '' : ico('user')}</b><span>${esc(me?.gamertag || 'Game Launcher')}</span></button>`
    + TABS.map((t, i) => row(`class="${i === S.tab && !searching() ? 'on' : ''}" data-tab="${i}"`, t.icon, t.label, t.id === 'all' ? null : sectionGames(t.id).length)).join('')
    + '<hr>' + row('data-do="manage"', 'sliders', 'Gérer')
    + (st ? `<div class="sd-disk"><div><span>Stockage total</span><span>${esc(fmtGo(st.free))}</span><span>disponibles</span></div><i style="--p:${st.used}"><b>${st.used} %</b></i></div>` : '');
}
const fmtGo = (n) => {
  const go = n / 1073741824, big = go >= 1024;
  return `${(big ? go / 1024 : go).toLocaleString(I18N.locale(), { maximumFractionDigits: 1 })} ${big ? 'To' : 'Go'}`;
};
async function loadStorage() {
  const s = await api.storage().catch(() => null);
  S.storage = s?.total ? { free: s.free, used: Math.round((1 - s.free / s.total) * 100) } : null;
  renderTabs();
}

// ----- Plateformes, tri, filtre -----
function renderLibHead() {
  const put = (sel, html) => { const el = $(sel); if (el.last !== html) el.innerHTML = el.last = html; };
  if (isHome() || searching()) { S.drop = null; put('#lib-plats', ''); put('#lib-tools', ''); return; }
  put('#lib-plats', shownPlats(sectionGames(section())).map((p) => `<button data-plat="${p.id}" class="${p.id === S.plat ? 'on' : ''}">${esc(p.label)}</button>`).join(''));
  const list = (kind, items, cur) => (S.drop === kind ? `<div class="lib-drop">${items.map(([label], i) => `<button data-pick="${i}" class="${i === cur ? 'on' : ''}">${esc(label)}${i === cur ? ico('check') : ''}</button>`).join('')}</div>` : '');
  const n = S.list.length;
  put('#lib-tools', (section() === 'hist' ? '<span></span>' : `<div class="lib-pick wide"><button data-tool="sort"><span>${SORTS[S.sort][1]}</span>${ico('down')}</button>${list('sort', SORTS.map(([, label]) => [label]), S.sort)}</div>`)
    + `<span class="lib-count">${n} jeu${n > 1 ? 'x' : ''}</span>`
    + (hasFilter() ? `<div class="lib-pick"><button data-tool="filter">${ico('filter')}<span>${S.filter ? FILTERS[S.filter][0] : 'Filtrer'}</span></button>${list('filter', FILTERS, S.filter)}</div>` : ''));
}
function choosePlat(id) {
  S.plat = id;
  S.sel = S.top = 0;
  sfx.move();
  rebuildList();
}
// LB / RB : plateforme suivante ; depuis l'accueil, entre dans la bibliothèque
function cyclePlat(d) {
  if (searching()) return clearSearch();
  if (isHome()) return goTab(d > 0 ? 'lib' : 'full');
  const l = shownPlats(sectionGames(section()));
  if (l.length < 2) return;
  S.drop = null;
  S.zone = 'games';
  choosePlat(l[(l.findIndex((p) => p.id === S.plat) + d + l.length) % l.length].id);
}
function openDrop(kind) {
  S.drop = S.drop === kind ? null : kind;
  renderLibHead();
  if (!S.drop) return closeDrop();
  sfx.select();
  setZone('drop', kind === 'sort' ? S.sort : S.filter);
}
function closeDrop() {
  const kind = S.drop;
  S.drop = null;
  renderLibHead();
  setZone('tools', Math.max(0, zoneItems('tools').findIndex((b) => b.dataset.tool === kind)));
}
$('#lib-plats').addEventListener('click', (e) => {
  const b = e.target.closest('[data-plat]');
  if (!b || S.busy || S.overlay || S.mode !== 'shelf') return;
  S.drop = null;
  choosePlat(b.dataset.plat);
});
$('#lib-tools').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || S.busy || S.overlay || S.mode !== 'shelf') return;
  e.stopPropagation();
  if (b.dataset.tool) return openDrop(b.dataset.tool);
  const sort = S.drop === 'sort';
  if (sort) S.sort = +b.dataset.pick; else S.filter = +b.dataset.pick;
  S.sel = S.top = 0;
  closeDrop();
  rebuildList();
});
document.addEventListener('click', () => { if (S.drop) { closeDrop(); setZone('games'); } });

// ----- Déplacements dans la bibliothèque (hors grille) -----
const LIB_ROWS = ['top', 'plats', 'tools', 'games'];
function libStep(d) {
  for (let i = LIB_ROWS.indexOf(S.zone) + d; i >= 0 && i < LIB_ROWS.length; i += d) {
    const z = LIB_ROWS[i], items = z === 'games' ? null : zoneItems(z);
    if (items ? !items.length : !S.list.length) continue;
    setZone(z, z === 'plats' ? Math.max(0, items.findIndex((b) => b.classList.contains('on'))) : 0);
    return;
  }
}

// ----- Couleur de l'interface : choisie dans Paramètres › Lanceur, sinon celle de l'avatar Xbox, sinon le rouge -----
const ACCENTS = [['', 'Automatique (avatar)'], ['#d63a55', 'Rouge'], ['#d9622b', 'Orange'], ['#b98a12', 'Or'], ['#2f9e4f', 'Vert'], ['#1a98a8', 'Turquoise'], ['#2b7bd8', 'Bleu'], ['#7a56d6', 'Violet'], ['#cf4a9c', 'Rose']];
function applyAccent() {
  const c = [S.settings.accent, S.settings.avatarColor].find((x) => /^#[0-9a-f]{6}$/i.test(x || ''));
  if (c) document.documentElement.style.setProperty('--accent', c);
  else document.documentElement.style.removeProperty('--accent');
  saveLook();
}
// console : le fond et la couleur de ce compte sont montrés pendant l'ouverture de sa session (consolelook.js)
let lookTimer = null;
function saveLook() {
  if (!S.consoleMode && S.consoleMode !== undefined) return;
  clearTimeout(lookTimer);
  lookTimer = setTimeout(async () => {
    const g = homeList()[0], art = g && await artFor(g);
    api.consoleLook((art?.hero || art?.cover)?.url || null);
  }, 5000);
}
const accentName = () => (ACCENTS.find(([c]) => c === (S.settings.accent || '')) || ACCENTS[0])[1];
async function cycleAccent() {
  const i = ACCENTS.findIndex(([c]) => c === (S.settings.accent || ''));
  S.settings = await api.setSettings({ accent: ACCENTS[(i + 1) % ACCENTS.length][0] });
  applyAccent();
}
// après la lecture du profil : nom et image dans le panneau, couleur de l'avatar (oubliée si le compte est déconnecté)
async function syncAvatar() {
  if (S.xbox && !S.xbox.signedIn && S.settings.avatarColor) S.settings = await api.setSettings({ avatarColor: null, avatarPic: null });
  else if (S.me && !S.me.error && 'color' in S.me) S.settings.avatarColor = S.me.color;
  applyAccent();
  renderTabs();
}
// avatar changé pendant que l'app est ouverte (app Xbox, console, téléphone) : relu au retour sur le lanceur
let avatarAt = Date.now();
window.addEventListener('focus', async () => {
  if (!S.xbox?.signedIn || Date.now() - avatarAt < 60000) return;
  avatarAt = Date.now();
  const me = await api.xboxProfile().catch(() => null);
  if (!me || !S.xbox?.signedIn) return;
  S.me = me;
  syncAvatar();
});
