// Page « Boutique » : jeux à télécharger depuis le catalogue (Google Drive), au style du Microsoft Store.
// S.shop : { games, cat, r, c, hero, detail: { id, b }, where: { id, i, list } } quand la page est ouverte.
const SHOP_COLS = 6;
const shopUnit = () => (I18N.lang === 'fr' ? ['o', 'Ko', 'Mo', 'Go', 'To'] : ['B', 'KB', 'MB', 'GB', 'TB']);
function fmtSize(n) {
  if (!n) return '';
  const u = shopUnit();
  let i = 0;
  while (n >= 1000 && i < u.length - 1) { n /= 1000; i++; }
  return `${n.toLocaleString(I18N.locale(), { maximumFractionDigits: n < 10 ? 1 : 0 })} ${u[i]}`;
}
const shopGame = (id) => S.shop?.games.find((g) => g.id === id);
const shopCats = () => ['all', ...new Set(S.shop.games.map((g) => g.category))];
const shopFeatured = () => { const f = S.shop.games.filter((g) => g.featured); return f.length ? f : S.shop.games.slice(0, 3); };
const libGameOf = (id) => S.games.find((g) => g.shopId === id);

function stateLabel(st, g) {
  switch (st.phase) {
    case 'download': return st.total ? `${Math.floor((100 * st.got) / st.total)} %` : fmtSize(st.got);
    case 'extract': return 'Installation…';
    case 'installed': return 'Installé';
    case 'update': return 'Mise à jour';
    case 'error': return 'Échec';
    default: return g.size ? fmtSize(g.size) : 'Gratuit';
  }
}

async function openShop() {
  if (S.busy) return;
  S.shop = { games: [], view: 'home', k: null, hero: 0, loading: true, error: null };
  S.overlay = 'shop';
  document.body.classList.add('shop-on');
  $('#shop').classList.remove('hidden');
  sfx.select();
  renderShop();
  updateUI();
  if (!(await shopVerifyOrBlock())) return;  // autorisation revérifiée à l'ouverture
  await loadShop(false);
}
// Revérifie l'autorisation de l'appareil à l'ouverture de la boutique (le statut
// d'installation est global : la sonde vidéo légère valide le même appareil).
async function shopVerifyOrBlock() {
  if (!S.shop) return false;
  let a = null;
  try { a = await api.videosVerify(); } catch {}
  if (a && a.ok === false) {
    Object.assign(S.shop, { access: { status: a.status, id: a.id || '' }, games: [], detail: null, view: 'home', loading: false, k: 'recheck' });
    if (S.overlay === 'shop') { renderShop(); updateUI(); }
    return false;
  }
  if (S.shop.access) S.shop.access = null;
  return true;
}
async function loadShop(force) {
  const sh = S.shop;
  if (!sh) return;
  sh.loading = true;
  renderShop();
  try {
    const r = await api.shopGet(force);
    Object.assign(sh, { games: r.games, error: r.error, url: r.url, name: r.name, offline: r.offline, access: r.access, server: r.server });
  } catch (e) { sh.error = cleanErr(e); }
  sh.loading = false;
  if (S.shop === sh) { renderShop(); renderHints(); }
}
function closeShop() {
  if (S.shop?.where) { S.shop.where = null; sfx.back(); renderShop(); return updateUI(); }
  if (S.shop?.detail?.sec === 1) { S.shop.detail.sec = 0; sfx.back(); renderShop(); return updateUI(); }
  if (S.shop?.detail) { S.shop.detail = null; sfx.back(); renderShop('keep'); return updateUI(); }
  if (S.shop?.view && S.shop.view !== 'home') { S.shop.k = 'r:' + (['all', 'installed', 'downloads', 'search'].includes(S.shop.view) ? S.shop.view : 'cat:' + S.shop.view); S.shop.view = 'home'; sfx.back(); renderShop(); return updateUI(); }
  S.shop = null;
  S.overlay = null;
  clearInterval(shopTimer);
  document.body.classList.remove('shop-on');
  $('#shop').classList.add('hidden');
  sfx.back();
  updateUI();
}
api.onShopProgress?.(({ id, state }) => {
  const g = shopGame(id);
  if (!g) return;
  const was = g.state.phase;
  g.state = state;
  if (state.phase === 'installed' && was !== 'installed') toast(`« ${g.name} » est installé`);
  if (state.phase === 'error') toast(`« ${g.name} » : ${I18N.t(state.error)}`, true, 8000);
  renderShop(true);
  if (S.overlay === 'shop') renderHints();
});

// ---------- rendu : accueil façon console (rail d'icônes, grandes tuiles, collections, rangées par plateforme) ----------
// Navigation spatiale : chaque élément visé porte data-k ; S.shop.k = élément visé, S.shop.view = page affichée.
let shopTimer = null;
const PLAT_ICON = { PC: 'pc', PS2: 'playstation', GBA: 'gba', GameCube: 'gamecube', Wii: 'wii', 'Switch 2': 'switch' };
const platIcon = (c) => PLAT_ICON[c] || 'gamepad';
const shopBusy = () => S.shop.games.filter((g) => ['download', 'extract'].includes(g.state.phase));
const shopInstalled = () => S.shop.games.filter((g) => ['installed', 'update'].includes(g.state.phase));
const catLabel = (c) => (c === 'all' ? 'Tous les jeux' : c === 'installed' ? 'Installés' : c === 'downloads' ? 'Téléchargements' : c === 'search' ? 'Rechercher' : c);
function shopView(v) {
  const sh = S.shop;
  if (v === 'search') return shopSearch();
  sh.view = v;
  sh.k = null;
  sh.top = 0;
  sfx.select();
  renderShop();
  updateUI();
}
async function shopSearch() {
  const q = await askKeyboard(I18N.t('Rechercher un jeu'), { value: S.shop.q || '', okLabel: I18N.t('Rechercher') });
  S.overlay = 'shop';
  if (q == null) return updateUI();
  S.shop.q = q.trim();
  S.shop.view = 'search';
  S.shop.k = null;
  renderShop();
  updateUI();
}
function viewList(v) {
  const sh = S.shop, all = sh.games;
  if (v === 'all') return all;
  if (v === 'installed') return shopInstalled();
  if (v === 'downloads') return shopBusy();
  if (v === 'search') { const q = (sh.q || '').toLowerCase(); return all.filter((g) => !q || g.name.toLowerCase().includes(q) || g.category.toLowerCase().includes(q) || g.developer.toLowerCase().includes(q)); }
  return all.filter((g) => g.category === v);
}

const cover = (g, cls = 'bt-cover') => `<span class="${cls}" style="--img:url('${esc(g.cover)}')">${g.cover ? '' : `<span class="sh-noimg"><b>${esc(g.name)}</b><small>${esc(g.category)}</small></span>`}</span>`;
const card = (g, row) => `<button class="bt-card" data-k="g:${esc(g.id)}:${row}" data-id="${esc(g.id)}">${cover(g)}<b>${esc(g.name)}</b><small class="st-${g.state.phase}" data-state="${esc(g.id)}">${esc(stateLabel(g.state, g))}</small></button>`;
const collage = (list) => `<span class="bt-collage n${Math.min(4, list.length)}">${list.slice(0, 4).map((g) => cover(g, 'bt-cc')).join('')}</span>`;

function renderRail() {
  const sh = S.shop, v = sh.view;
  const item = (k, icon, label, on) => `<button class="bt-ri${on ? ' on' : ''}" data-k="r:${esc(k)}" title="${esc(label)}">${ico(icon)}</button>`;
  return `<nav class="bt-rail"><span class="bt-logo">${ico('download')}</span>
    ${item('search', 'search', 'Rechercher', v === 'search')}
    ${item('home', 'home', 'Accueil', v === 'home')}
    ${item('all', 'grid', 'Tous les jeux', v === 'all')}
    ${shopCats().filter((c) => c !== 'all').map((c) => item('cat:' + c, platIcon(c), c, v === c)).join('')}
    <i class="bt-sep"></i>
    ${item('installed', 'books', 'Installés', v === 'installed')}
    ${item('downloads', 'download', 'Téléchargements', v === 'downloads')}
    <span class="bt-grow"></span>
    ${item('link', 'link', 'Catalogue', false)}
    ${item('exit', 'back', 'Retour', false)}</nav>`;
}
function heroHtml(h) {
  return `<span class="bt-htxt"><b>${esc(h.name)}</b><small>${esc([h.category, h.developer].filter(Boolean).join(' · '))}</small></span>
    <span class="sh-dots">${shopFeatured().map((_, i) => `<i class="${i === S.shop.hero ? 'on' : ''}"></i>`).join('')}</span>`;
}
function renderHome() {
  const sh = S.shop, games = sh.games;
  const feat = shopFeatured();
  sh.hero = ((sh.hero % feat.length) + feat.length) % feat.length;
  const h = feat[sh.hero];
  const side = games.filter((g) => g !== h).slice(0, 2);
  const cats = shopCats().filter((c) => c !== 'all');
  const newest = [...games].sort((a, b) => b.addedAt - a.addedAt)[games.length > 3 ? 3 : 0] || h;
  const bigCat = [...cats].sort((a, b) => viewList(b).length - viewList(a).length)[0];
  const n = (k) => `${viewList(k).length}`;
  let html = `<section class="bt-top">
      <button class="bt-hero" data-k="hero" style="--img:url('${esc(h.banner || h.cover)}')">${heroHtml(h)}</button>
      <div class="bt-side">${side.map((g) => `<button class="bt-tile" data-k="g:${esc(g.id)}:side" data-id="${esc(g.id)}" style="--img:url('${esc(g.banner || g.cover)}')"><span class="bt-ttxt"><b>${esc(g.name)}</b><small>${esc(g.category)}</small></span></button>`).join('')}</div>
    </section>
    <section class="bt-row2">
      <button class="bt-search" data-k="search">${ico('search')}<b>${esc(I18N.t('Rechercher'))}</b></button>
      <div class="bt-stack">
        <button class="bt-small" data-k="installed">${ico('books')}<b>${esc(I18N.t('Installés'))}</b><small>${shopInstalled().length}</small></button>
        <button class="bt-small" data-k="downloads">${ico('download')}<b>${esc(I18N.t('Téléchargements'))}</b><small>${shopBusy().length || ''}</small></button>
      </div>
      <button class="bt-tile wide" data-k="g:${esc(newest.id)}:new" data-id="${esc(newest.id)}" style="--img:url('${esc(newest.banner || newest.cover)}')"><span class="bt-ttxt"><b>${esc(newest.name)}</b><small>${esc(I18N.t('Nouveauté'))}</small></span></button>
      ${bigCat ? `<button class="bt-tile wide coll" data-k="cat:${esc(bigCat)}:tile">${collage(viewList(bigCat).slice(0, 3))}<span class="bt-ttxt"><b>${esc(I18N.t(`Jeux ${bigCat}`))}</b><small>${esc(I18N.t(`${n(bigCat)} jeux`))}</small></span></button>` : ''}
    </section>`;
  if (cats.length > 1 || games.length > 4) {
    html += `<h3 class="bt-h">${esc(I18N.t('Collections'))}</h3><div class="bt-scroll">
      ${[...cats, 'all'].map((c) => `<button class="bt-group" data-k="cat:${esc(c)}:grp">${collage(viewList(c))}<b>${esc(I18N.t(catLabel(c)))}</b><small>${esc(I18N.t(`${n(c)} jeux`))}</small></button>`).join('')}</div>`;
  }
  for (const c of cats) html += `<h3 class="bt-h">${esc(I18N.t(`Jeux ${c}`))}</h3><div class="bt-scroll">${viewList(c).map((g) => card(g, 'row-' + c)).join('')}</div>`;
  return html;
}
function renderGridView() {
  const sh = S.shop, list = viewList(sh.view);
  const title = sh.view === 'search' ? (sh.q ? I18N.t(`Rechercher « ${sh.q} »`) : I18N.t('Rechercher')) : I18N.t(sh.view === 'all' || sh.view === 'installed' || sh.view === 'downloads' ? catLabel(sh.view) : `Jeux ${sh.view}`);
  const empty = { installed: 'Aucun jeu de la boutique n’est installé.', downloads: 'Aucun téléchargement en cours.', search: 'Aucun jeu ne correspond à cette recherche.' }[sh.view] || 'Aucun jeu.';
  return `<h2 class="bt-title">${esc(title)}${sh.view === 'search' ? ` <button class="bt-chip" data-k="search">${ico('search')} ${esc(I18N.t('Modifier'))}</button>` : ''}</h2>
    ${list.length ? `<div class="bt-grid">${list.map((g) => card(g, 'grid')).join('')}</div>` : `<p class="bt-none">${esc(I18N.t(empty))}</p>`}`;
}
function renderShop(soft) {
  const sh = S.shop;
  if (!sh) return;
  const el = $('#shop');
  if (sh.where) return renderWhere();
  if (sh.detail) return renderDetail();
  sh.view = sh.view || 'home';
  if (soft && el.querySelector('.bt-main')) { // progression : seulement les étiquettes
    for (const b of el.querySelectorAll('[data-state]')) { const g = shopGame(b.dataset.state); if (g) b.textContent = stateLabel(g.state, g); }
    return;
  }
  const status = sh.loading ? 'Chargement du catalogue…' : sh.offline ? 'Hors ligne : dernier catalogue connu' : '';
  let body;
  if (sh.access && !sh.loading) {
    // serveur de la boutique : cette installation n'est pas (encore) autorisée
    const st = sh.access.status, blocked = st === 'bloque', refused = st === 'refuse';
    const title = blocked ? 'Accès à la boutique bloqué' : refused ? 'Accès à la boutique refusé' : 'Accès à la boutique en attente';
    const msg = blocked ? 'Le propriétaire de la boutique a bloqué cette installation.'
      : refused ? 'Le propriétaire de la boutique a refusé cette installation.'
        : 'Donne ce code au propriétaire de la boutique pour qu’il autorise cette installation :';
    body = `<div class="sh-empty"><i>${ico(blocked || refused ? 'close' : 'download')}</i><h2>${esc(I18N.t(title))}</h2>
      <p>${esc(I18N.t(msg))}</p>
      <p class="sh-code">${esc(sh.access.id)}</p>
      <button class="btn primary" data-k="recheck">${glyph('A')} ${esc(I18N.t('Vérifier de nouveau'))}</button></div>`;
  } else if (!sh.url && !sh.loading) {
    body = `<div class="sh-empty"><i>${ico('download')}</i><h2>Aucun catalogue</h2>
      <p>Ajoute le lien de partage Google Drive du dossier de tes jeux (ou de ton fichier catalog.json), partagé à « Tous les utilisateurs disposant du lien ».</p>
      <button class="btn primary" data-k="url">${glyph('A')} Ajouter le lien du catalogue</button></div>`;
  } else if (!sh.games.length) {
    body = `<div class="sh-empty"><i>${ico('download')}</i><h2>${sh.loading ? 'Chargement…' : 'Catalogue vide'}</h2><p>${esc(I18N.t(sh.error || ''))}</p>
      ${sh.loading ? '' : `<button class="btn primary" data-k="url">${glyph('A')} Changer le lien du catalogue</button>`}</div>`;
  } else body = sh.view === 'home' ? renderHome() : renderGridView();
  const keep = el.querySelector('.bt-main')?.scrollTop || 0;
  el.innerHTML = `<div class="bt">${sh.games.length ? renderRail() : ''}<main class="bt-main"><header class="bt-head"><b>${esc(sh.name || I18N.t('Boutique'))}</b><span>${esc(I18N.t(status))}</span></header>${body}</main></div>`;
  if (soft === 'keep') el.querySelector('.bt-main').scrollTop = keep;
  // élément visé : celui d'avant s'il existe encore, sinon le premier de la page
  const els = [...el.querySelectorAll('[data-k]')];
  if (!els.some((e) => e.dataset.k === sh.k)) sh.k = (els.find((e) => !e.dataset.k.startsWith('r:')) || els[0])?.dataset.k || null;
  shopFocus(false);
  clearInterval(shopTimer);
  shopTimer = setInterval(() => { // la grande tuile tourne toute seule quand elle n'est pas visée
    const s = S.shop;
    if (!s || s.detail || s.where || s.view !== 'home' || s.k === 'hero' || S.overlay !== 'shop') return;
    s.hero++;
    const hb = $('#shop .bt-hero');
    if (!hb) return;
    const feat = shopFeatured(), g = feat[((s.hero % feat.length) + feat.length) % feat.length];
    hb.style.setProperty('--img', `url('${g.banner || g.cover}')`);
    hb.innerHTML = heroHtml(g);
  }, 7000);
}
function shopFocus(scroll = true) {
  const el = $('#shop');
  el.querySelectorAll('.foc').forEach((e) => e.classList.remove('foc'));
  const f = S.shop.k && [...el.querySelectorAll('[data-k]')].find((e) => e.dataset.k === S.shop.k);
  if (!f) return;
  f.classList.add('foc');
  if (f.closest('.bt-rail')) return;
  f.scrollIntoView({ block: f.closest('.bt-top') ? 'end' : 'nearest', inline: 'nearest', behavior: scroll ? 'smooth' : 'auto' });
}
// déplacement : vers l'élément le plus proche dans la direction, dans la même zone (rail ou page) d'abord
function shopMove(btn) {
  const el = $('#shop');
  const all = [...el.querySelectorAll('[data-k]')];
  const cur = all.find((e) => e.dataset.k === S.shop.k);
  if (!cur && btn === 'UP') return topEnter();
  if (!cur) { S.shop.k = all[0]?.dataset.k; return shopFocus(); }
  const inRail = (e) => !!e.closest('.bt-rail');
  const r = cur.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const dx = btn === 'LEFT' ? -1 : btn === 'RIGHT' ? 1 : 0, dy = btn === 'UP' ? -1 : btn === 'DOWN' ? 1 : 0;
  const pick = (list) => {
    let best = null, bd = Infinity;
    for (const e of list) {
      if (e === cur) continue;
      const q = e.getBoundingClientRect();
      // l'autre élément doit être au-delà du bord de départ, dans la direction voulue
      if (dx > 0 && q.left < r.right - 6) continue;
      if (dx < 0 && q.right > r.left + 6) continue;
      if (dy > 0 && q.top < r.bottom - 6) continue;
      if (dy < 0 && q.bottom > r.top + 6) continue;
      const ex = Math.max(q.left, Math.min(cx, q.right)), ey = Math.max(q.top, Math.min(cy, q.bottom)); // point le plus proche
      const along = dx ? Math.abs(ex - cx) : Math.abs(ey - cy), across = dx ? Math.abs(ey - cy) : Math.abs(ex - cx);
      const d = along + across * 3;
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  };
  let next = pick(all.filter((e) => inRail(e) === inRail(cur)));
  if (!next && dx) next = pick(all.filter((e) => inRail(e) !== inRail(cur)));
  if (!next) return btn === 'UP' ? topEnter() : undefined; // tout en haut : barre du haut
  S.shop.k = next.dataset.k;
  sfx.move();
  shopFocus();
}
function detailButtons(g) {
  const st = g.state.phase, pct = st === 'download' && g.state.total ? Math.floor((100 * g.state.got) / g.state.total) + ' %' : '';
  const b = [];
  if (st === 'download' || st === 'extract') b.push({ id: 'cancel', label: 'Annuler', sub: st === 'extract' ? 'Installation…' : pct || 'Téléchargement…', danger: true });
  else if (st === 'installed') b.push({ id: 'play', label: 'Jouer', sub: 'Installé', primary: true });
  else if (st === 'update') b.push({ id: 'install', label: 'Mettre à jour', sub: 'v' + g.version, primary: true }, { id: 'play', label: 'Jouer', sub: 'Version installée' });
  else b.push({ id: 'install', label: 'Installer', sub: g.size ? fmtSize(g.size) : 'Gratuit', primary: true });
  if (st === 'installed' || st === 'update') b.push({ id: 'uninstall', label: 'Désinstaller', sub: 'Libérer de la place', danger: true });
  b.push({ id: 'more', label: 'Voir plus', icon: 'list' });
  return b;
}
// fiche d'un jeu : vue d'ensemble (grande image, titre, boutons), puis « Détails » (cartes) plus bas
const DETAIL_CARDS = ['about', 'desc', 'feat'];
function renderDetail() {
  const sh = S.shop, g = shopGame(sh.detail.id);
  if (!g) { sh.detail = null; return renderShop(); }
  const d = sh.detail, st = g.state;
  const buttons = detailButtons(g);
  d.sec = d.sec || 0;
  d.b = clamp(d.b || 0, 0, buttons.length - 1);
  d.c = clamp(d.c || 0, 0, DETAIL_CARDS.length - 1);
  let prog = '';
  if (st.phase === 'download') {
    const pct = st.total ? (100 * st.got) / st.total : 0;
    prog = `<div class="sh-prog"><i style="width:${pct.toFixed(1)}%"></i></div><p class="sh-progtxt">${st.total ? Math.floor(pct) + ' % · ' : ''}${fmtSize(st.got)}${st.total ? ' / ' + fmtSize(st.total) : ''}${st.speed ? ' · ' + fmtSize(st.speed) + '/s' : ''}</p>`;
  } else if (st.phase === 'extract') prog = `<div class="sh-prog busy"><i></i></div><p class="sh-progtxt">${esc(I18N.t('Installation…'))}</p>`;
  else if (st.phase === 'error') prog = `<p class="sh-warn">${esc(I18N.t(st.error))}</p>`;
  const meta = [g.developer, g.category, g.year].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join('<i>•</i>');
  const stateChip = { installed: ['check', 'Installé'], update: ['refresh', 'Mise à jour disponible'], download: ['download', 'Téléchargement…'], extract: ['install', 'Installation…'], error: ['close', 'Échec'] }[st.phase];
  const chips = [
    `<span class="dt-chip plat">${ico(platIcon(g.category))}<b>${esc(g.category)}</b></span>`,
    stateChip && `<span class="dt-chip ${st.phase}">${ico(stateChip[0])}<b>${esc(I18N.t(stateChip[1]))}</b></span>`,
    g.size && `<span class="dt-chip">${ico('folder')}<b>${esc(fmtSize(g.size))}</b></span>`,
  ].filter(Boolean).join('');
  const emu = { PS2: 'PCSX2 (intégré)', GBA: 'mGBA (intégré)', GameCube: 'Dolphin', Wii: 'Dolphin', 'Switch 2': 'Fritchii' }[g.category];
  const row = (k, v, small) => (v ? `<div><b>${esc(I18N.t(k))}</b><span>${esc(v)}</span>${small ? `<small>${esc(small)}</small>` : ''}</div>` : '');
  const card = (i, inner) => `<section class="dt-card${d.sec === 1 && d.c === i ? ' foc' : ''}" data-dt="${i}">${inner}</section>`;
  const feats = [g.category === 'PC' ? 'Jeu PC' : 'Jeu ' + g.category, 'Manette', emu && 'Émulateur : ' + emu, st.phase === 'installed' && 'Sur l’étagère'].filter(Boolean);
  $('#shop').innerHTML = `<div class="dt" style="--img:url('${esc(g.banner || g.cover)}')"><div class="dt-bg"></div>
    <div class="dt-dots"><i class="${d.sec === 0 ? 'on' : ''}"></i><i class="${d.sec === 1 ? 'on' : ''}"></i></div>
    <section class="dt-over">
      <span class="dt-cover" style="--img:url('${esc(g.cover)}')"></span>
      <h1>${esc(g.name)}</h1>
      <p class="dt-meta">${meta}</p>
      <div class="dt-chips">${chips}</div>
      ${g.description ? `<p class="dt-desc">${esc(g.description)}</p>` : ''}
      <div class="dt-btns">${buttons.map((b, i) => `<button class="dt-btn${b.primary ? ' primary' : ''}${b.danger ? ' danger' : ''}${b.icon ? ' ico' : ''}${d.sec === 0 && i === d.b ? ' foc' : ''}" data-sh="act" data-act="${b.id}">${b.icon ? ico(b.icon) : ''}<b>${esc(I18N.t(b.label))}</b>${b.sub ? `<small>${esc(I18N.t(b.sub))}</small>` : ''}</button>`).join('')}</div>
      <div class="dt-prog">${prog}</div>
      <nav class="dt-secs"><span class="${d.sec === 1 ? 'on' : ''}">${esc(I18N.t('Détails'))}</span></nav>
    </section>
    <section class="dt-details">
      <h2>${esc(I18N.t('Détails'))}</h2>
      <div class="dt-cards">
        ${card(0, `<h3>${esc(I18N.t('À propos de'))}</h3><div class="dt-grid">${row('Plateforme', g.category)}${row('Développé par', g.developer)}${row('Année', g.year)}${row('Taille', g.size ? fmtSize(g.size) : '')}${row('Version', g.version && g.version !== '1' ? g.version : '')}${row('Installé dans', st.dir)}</div>`)}
        ${card(1, `<h3>${esc(I18N.t('Description'))}</h3><p class="dt-full">${esc(g.description || I18N.t('Aucune description pour ce jeu.'))}</p>`)}
        ${card(2, `<h3>${esc(I18N.t('Fonctionnalités'))}</h3><div class="dt-tags">${feats.map((f) => `<span>${esc(I18N.t(f))}</span>`).join('')}</div>`)}
      </div>
    </section></div>`;
  const root = $('#shop .dt');
  if (d.sec === 1) root.querySelector('.dt-details').scrollIntoView({ block: 'start' });
  else root.scrollTop = 0;
}
// « Où installer ? » : dernier dossier, chaque disque (dossier Jeux), ou un autre dossier
async function askWhere(id) {
  const g = shopGame(id);
  const p = await api.shopPlaces();
  const list = [];
  if (p.last) list.push({ dir: p.last, label: p.last, desc: 'Dernier dossier utilisé' });
  for (const d of p.drives) {
    const dir = d.path + 'Jeux';
    if (dir.toLowerCase() === (p.last || '').toLowerCase()) continue;
    const enough = !g.size || !d.free || d.free > g.size * 2.1;
    list.push({ dir, label: dir, desc: d.free != null ? `${fmtSize(d.free)} libres sur ${fmtSize(d.total)}` : '', low: !enough });
  }
  list.push({ dir: null, label: 'Autre dossier…', desc: 'Choisir un dossier' });
  S.shop.where = { id, i: 0, list };
  sfx.select();
  renderShop();
  updateUI();
}
function renderWhere() {
  const w = S.shop.where, g = shopGame(w.id);
  $('#shop').innerHTML = `<div class="sh-where"><div class="sh-wbox"><h2>Où installer « ${esc(g?.name || '')} » ?</h2>
    <p>${g?.size ? `${esc(I18N.t('Place nécessaire'))} : ${fmtSize(g.size * 2.1)}` : ''}</p>
    ${w.list.map((o, i) => `<button class="mi${i === w.i ? ' on' : ''}${o.low ? ' low' : ''}" data-sh="where" data-i="${i}"><span class="mi-t"><b>${esc(o.label)}</b><small>${esc(o.low ? I18N.t('Pas assez de place') + ' · ' + o.desc : o.desc)}</small></span></button>`).join('')}
  </div></div>`;
}
async function chooseWhere(i) {
  const w = S.shop.where, o = w.list[i];
  let dir = o.dir;
  if (!dir) {
    dir = await api.shopPickDir();
    S.overlay = 'shop';
    if (!dir) return renderShop();
  }
  S.shop.where = null;
  S.shop.detail = { id: w.id, b: 0 };
  try { await api.shopInstall(w.id, dir); } catch (e) { toast(cleanErr(e), true, 8000); }
  renderShop();
  updateUI();
}
async function shopAct(act) {
  const g = shopGame(S.shop.detail.id);
  if (!g) return;
  if (act === 'more') { S.shop.detail.sec = 1; sfx.select(); renderShop(); return renderHints(); }
  if (act === 'install') return askWhere(g.id);
  if (act === 'cancel') return api.shopCancel(g.id);
  if (act === 'play') {
    let lg = libGameOf(g.id);
    // jeu tout juste installé : l'étagère reçue pendant que la boutique est ouverte attend sa fermeture (applyPendingArt)
    if (!lg && pendingGames?.some((x) => x.shopId === g.id)) { closeShop(); closeShop(); applyPendingArt(); lg = libGameOf(g.id); if (lg) return play(lg.id); }
    if (lg) { closeShop(); closeShop(); return play(lg.id); }
    return toast('Jeu introuvable sur l’étagère', true);
  }
  if (act === 'uninstall') {
    const ok = await askConfirm(`Désinstaller « ${g.name} » ?`, `Le dossier du jeu est supprimé : ${g.state.dir || ''}. Les sauvegardes gardées ailleurs ne sont pas touchées.`, 'Désinstaller');
    S.overlay = 'shop';
    if (!ok) return updateUI();
    await api.shopUninstall(g.id);
    g.state = { phase: 'none' };
    S.games = await api.list();
    renderShop();
    updateUI();
  }
}
async function askShopUrl() {
  const url = await askConfirm('Catalogue de la boutique', 'Lien de partage Google Drive du fichier catalog.json (ou adresse HTTPS d’un fichier JSON).', 'Enregistrer',
    { input: { value: S.settings.shopUrl || '', placeholder: 'https://drive.google.com/drive/folders/…' } });
  if (S.shop) S.overlay = 'shop';
  if (url === false || url == null) return updateUI();
  S.settings = { ...S.settings, shopUrl: url };
  const r = await api.shopSetUrl(url);
  if (S.shop) { Object.assign(S.shop, { games: r.games, error: r.error, url: r.url, name: r.name, offline: r.offline, r: 0, c: 0 }); renderShop(); }
  toast(r.error || `${r.games.length} jeu(x) dans le catalogue`, !!r.error);
  updateUI();
}

// serveur de la boutique (vide : catalogue d'un dossier Google Drive ou d'un fichier JSON)
async function askShopServer() {
  const url = await askConfirm('Serveur de la boutique', 'Adresse du serveur qui autorise cette installation et donne le catalogue. Laisse vide pour utiliser un dossier Google Drive à la place.', 'Enregistrer',
    { input: { value: S.settings.shopServer ?? 'https://e-d.cloud/', placeholder: 'https://e-d.cloud/' } });
  if (S.shop) S.overlay = 'shop';
  if (url === false || url == null) return updateUI();
  try {
    const r = await api.shopSetServer(url);
    S.settings = { ...S.settings, shopServer: String(url).trim() };
    if (S.shop) { Object.assign(S.shop, { games: r.games, error: r.error, url: r.url, name: r.name, offline: r.offline, access: r.access, server: r.server, r: 0, c: 0 }); renderShop(); }
    toast(r.access ? I18N.t('Accès à la boutique en attente') : r.error || `${r.games.length} jeu(x) dans le catalogue`, !!(r.error || r.access));
  } catch (e) { toast(cleanErr(e), true); }
  updateUI();
}
// code de cette installation (à donner au propriétaire de la boutique) : copié dans le presse-papiers
async function showShopCode() {
  const a = await api.shopAccess();
  try { await navigator.clipboard.writeText(a.id); } catch {}
  const st = { autorise: 'autorisée', attente: 'en attente d’autorisation', refuse: 'refusée' }[a.status] || 'pas encore vue par le serveur';
  toast(`${a.id} : ${I18N.t(st)} (${I18N.t('copié')})`, false, 8000);
}

// ---------- commandes ----------
function shopOpenKey(k) {
  const sh = S.shop;
  if (!k) return;
  if (k === 'url' || k === 'r:link') return sh.server ? askShopServer() : askShopUrl();
  if (k === 'recheck') return loadShop(true);
  if (k === 'r:exit') { Object.assign(sh, { where: null, detail: null, view: 'home' }); return closeShop(); } // sortir de la boutique
  if (k.startsWith('r:')) { const v = k.slice(2); return shopView(v.startsWith('cat:') ? v.slice(4) : v); }
  if (k === 'search') return shopSearch();
  if (k === 'installed' || k === 'downloads') return shopView(k);
  if (k.startsWith('cat:')) return shopView(k.split(':')[1] === 'all' ? 'all' : k.slice(4).replace(/:(tile|grp)$/, ''));
  const id = k === 'hero' ? shopFeatured()[sh.hero]?.id : k.startsWith('g:') ? k.slice(2).replace(/:[^:]*$/, '') : null;
  if (!id) return;
  sh.detail = { id, b: 0 };
  sfx.select();
  renderShop();
  updateUI();
}
function shopActivate() {
  const sh = S.shop;
  if (sh.where) return chooseWhere(sh.where.i);
  if (sh.detail) {
    if (sh.detail.sec === 1) return;
    const b = detailButtons(shopGame(sh.detail.id))[sh.detail.b];
    return b && shopAct(b.id);
  }
  return shopOpenKey(sh.k);
}
function navShop(btn) {
  const sh = S.shop;
  if (sh.where) {
    sh.where.i = clamp(sh.where.i + (btn === 'UP' ? -1 : btn === 'DOWN' ? 1 : 0), 0, sh.where.list.length - 1);
    sfx.move(); return renderShop();
  }
  if (sh.detail) {
    const d = sh.detail;
    if (btn === 'UP' && d.sec !== 1) return topEnter();
    if (btn === 'DOWN' || btn === 'UP') d.sec = btn === 'DOWN' ? 1 : 0; // vue d'ensemble ↔ détails
    else if (d.sec === 1) d.c = clamp(d.c + (btn === 'LEFT' ? -1 : 1), 0, DETAIL_CARDS.length - 1);
    else d.b = clamp(d.b + (btn === 'LEFT' ? -1 : 1), 0, detailButtons(shopGame(d.id)).length - 1);
    sfx.move(); renderShop(); return renderHints();
  }
  // grande tuile : gauche / droite font défiler les jeux mis en avant (à gauche, retour au rail quand on est au premier)
  if (sh.k === 'hero' && btn === 'LEFT' && sh.hero > 0) { sh.hero--; sfx.move(); return renderShop('keep'); }
  shopMove(btn);
}
function shopActions() {
  const sh = S.shop;
  if (sh.where) return [{ btn: 'A', label: 'Installer ici', act: () => chooseWhere(sh.where.i) }, { btn: 'B', label: 'Annuler', act: closeShop }];
  if (sh.detail) {
    const g = shopGame(sh.detail.id), b = g && sh.detail.sec !== 1 && detailButtons(g)[sh.detail.b];
    return [b && { btn: 'A', label: b.label, act: shopActivate }, { btn: 'B', label: 'Retour', act: closeShop }].filter(Boolean);
  }
  return [
    { btn: 'A', label: sh.games.length ? 'Ouvrir' : 'Ajouter le lien', act: shopActivate },
    sh.games.length && { btn: 'X', label: 'Rechercher', act: shopSearch },
    { btn: 'Y', label: 'Actualiser', act: () => loadShop(true) },
    { btn: 'START', label: 'Catalogue', act: askShopUrl },
    { btn: 'B', label: sh.view && sh.view !== 'home' ? 'Accueil' : 'Fermer', act: closeShop },
  ].filter(Boolean);
}
document.addEventListener('click', (e) => {
  if (S.overlay !== 'shop' || !S.shop) return;
  const w = e.target.closest('#shop [data-sh]');
  const dc = e.target.closest('#shop [data-dt]');
  if (dc && S.shop.detail) { S.shop.detail.sec = 1; S.shop.detail.c = +dc.dataset.dt; return renderShop(); }
  if (w) { if (w.dataset.sh === 'where') return chooseWhere(+w.dataset.i); if (w.dataset.sh === 'act') return shopAct(w.dataset.act); }
  const b = e.target.closest('#shop [data-k]');
  if (!b) return;
  S.shop.k = b.dataset.k;
  shopOpenKey(b.dataset.k);
});
