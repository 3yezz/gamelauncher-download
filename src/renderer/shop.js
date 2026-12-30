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
const shopList = () => S.shop.games.filter((g) => S.shop.cat === 'all' || g.category === S.shop.cat);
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
  S.shop = { games: [], cat: 'all', r: 0, c: 0, hero: 0, loading: true, error: null };
  S.overlay = 'shop';
  document.body.classList.add('shop-on');
  $('#shop').classList.remove('hidden');
  sfx.select();
  renderShop();
  updateUI();
  await loadShop(false);
}
async function loadShop(force) {
  const sh = S.shop;
  if (!sh) return;
  sh.loading = true;
  renderShop();
  try {
    const r = await api.shopGet(force);
    Object.assign(sh, { games: r.games, error: r.error, url: r.url, name: r.name, offline: r.offline });
  } catch (e) { sh.error = cleanErr(e); }
  sh.loading = false;
  if (S.shop === sh) { renderShop(); renderHints(); }
}
function closeShop() {
  if (S.shop?.where) { S.shop.where = null; sfx.back(); renderShop(); return updateUI(); }
  if (S.shop?.detail) { S.shop.detail = null; sfx.back(); renderShop(); return updateUI(); }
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

// ---------- rendu ----------
let shopTimer = null;
function shopRows() {
  // lignes de la page, pour la navigation : héros, catégories, puis la grille
  const rows = [];
  const feat = shopFeatured();
  if (feat.length) rows.push(feat.slice(0, 3).map((g, i) => ({ kind: i ? 'tile' : 'hero', id: i ? g.id : null })));
  if (shopCats().length > 2) rows.push(shopCats().map((c) => ({ kind: 'cat', cat: c })));
  const list = shopList();
  for (let i = 0; i < list.length; i += SHOP_COLS) rows.push(list.slice(i, i + SHOP_COLS).map((g) => ({ kind: 'game', id: g.id })));
  return rows;
}
function renderShop(soft) {
  const sh = S.shop;
  if (!sh) return;
  const el = $('#shop');
  if (sh.where) return renderWhere();
  if (sh.detail) return renderDetail();
  if (soft && el.querySelector('.sh-page')) { // progression : seulement les étiquettes
    for (const b of el.querySelectorAll('[data-state]')) { const g = shopGame(b.dataset.state); if (g) b.textContent = stateLabel(g.state, g); }
    return;
  }
  const head = `<header class="sh-head"><b>${esc(sh.name || 'Boutique')}</b><span>${sh.loading ? 'Chargement du catalogue…' : sh.offline ? 'Hors ligne : dernier catalogue connu' : ''}</span></header>`;
  if (!sh.url && !sh.loading) {
    el.innerHTML = `${head}<div class="sh-empty"><i>${ico('download')}</i><h2>Aucun catalogue</h2>
      <p>Ajoute le lien de partage Google Drive de ton fichier catalogue (catalog.json). Le fichier doit être partagé à « Tous les utilisateurs disposant du lien ».</p>
      <button class="btn primary foc" data-sh="url">${glyph('A')} Ajouter le lien du catalogue</button></div>`;
    return;
  }
  if (!sh.games.length) {
    el.innerHTML = `${head}<div class="sh-empty"><i>${ico('download')}</i><h2>${sh.loading ? 'Chargement…' : 'Catalogue vide'}</h2><p>${esc(I18N.t(sh.error || ''))}</p>
      ${sh.loading ? '' : `<button class="btn primary foc" data-sh="url">${glyph('A')} Changer le lien du catalogue</button>`}</div>`;
    return;
  }
  const rows = shopRows();
  sh.r = clamp(sh.r, 0, rows.length - 1);
  sh.c = clamp(sh.c, 0, rows[sh.r].length - 1);
  const foc = (r, c) => (sh.r === r && sh.c === c ? ' foc' : '');
  let html = head + '<div class="sh-page">';
  if (sh.error) html += `<p class="sh-warn">${esc(sh.error)}</p>`;
  let r = 0;
  const feat = shopFeatured();
  if (feat.length) {
    sh.hero = (sh.hero + feat.length) % feat.length;
    const h = feat[sh.hero];
    const side = feat.filter((g) => g !== h).slice(0, 2);
    html += `<section class="sh-top"><button class="sh-hero${foc(r, 0)}" data-sh="hero" style="--img:url('${esc(h.banner)}')">
        <span class="sh-hero-txt"><b>${esc(h.name)}</b><small>${esc(h.category)}${h.developer ? ' · ' + esc(h.developer) : ''}</small>
        <em class="sh-get">${h.state.phase === 'installed' ? 'Jouer' : 'Obtenir'}</em></span>
        <span class="sh-dots">${feat.map((_, i) => `<i class="${i === sh.hero ? 'on' : ''}"></i>`).join('')}</span></button>
      <div class="sh-side">${side.map((g, i) => `<button class="sh-tile${foc(r, i + 1)}" data-sh="game" data-id="${g.id}" style="--img:url('${esc(g.banner)}')"><b>${esc(g.name)}</b></button>`).join('')}</div></section>`;
    rows[r] = [{ kind: 'hero' }, ...side.map((g) => ({ kind: 'game', id: g.id }))];
    r++;
  }
  if (shopCats().length > 2) {
    html += `<nav class="sh-cats">${shopCats().map((c, i) => `<button class="sh-cat${c === sh.cat ? ' on' : ''}${foc(r, i)}" data-sh="cat" data-cat="${esc(c)}">${esc(c === 'all' ? 'Tous les jeux' : c)}</button>`).join('')}</nav>`;
    r++;
  }
  html += `<h3 class="sh-title">${esc(sh.cat === 'all' ? 'Tous les jeux' : sh.cat)}</h3><div class="sh-grid">`;
  shopList().forEach((g, i) => {
    const rr = r + Math.floor(i / SHOP_COLS), cc = i % SHOP_COLS;
    const st = g.state.phase;
    html += `<button class="sh-card${foc(rr, cc)}" data-sh="game" data-id="${g.id}"><span class="sh-cover" style="--img:url('${esc(g.cover)}')">${g.cover ? '' : `<span class="sh-noimg"><b>${esc(g.name)}</b><small>${esc(g.category)}</small></span>`}</span>
      <b>${esc(g.name)}</b><small class="st-${st}" data-state="${g.id}">${esc(stateLabel(g.state, g))}</small></button>`;
  });
  html += '</div></div>';
  sh.rowsCache = rows;
  el.innerHTML = html;
  el.querySelector('.foc')?.scrollIntoView({ block: 'nearest' });
  clearInterval(shopTimer);
  shopTimer = setInterval(() => { // le héros tourne tout seul quand il n'est pas visé
    if (!S.shop || S.shop.detail || S.shop.where || S.shop.r === 0) return;
    S.shop.hero++;
    renderShop();
  }, 7000);
}

function detailButtons(g) {
  const st = g.state.phase;
  if (st === 'download' || st === 'extract') return [{ id: 'cancel', label: 'Annuler', danger: true }];
  const b = [];
  if (st === 'installed') b.push({ id: 'play', label: 'Jouer', primary: true });
  else if (st === 'update') b.push({ id: 'install', label: 'Mettre à jour', primary: true }, { id: 'play', label: 'Jouer' });
  else b.push({ id: 'install', label: 'Installer', primary: true });
  if (st === 'installed' || st === 'update') b.push({ id: 'uninstall', label: 'Désinstaller', danger: true });
  return b;
}
function renderDetail() {
  const sh = S.shop, g = shopGame(sh.detail.id);
  if (!g) { sh.detail = null; return renderShop(); }
  const st = g.state;
  const buttons = detailButtons(g);
  sh.detail.b = clamp(sh.detail.b || 0, 0, buttons.length - 1);
  let prog = '';
  if (st.phase === 'download') {
    const pct = st.total ? (100 * st.got) / st.total : 0;
    prog = `<div class="sh-prog"><i style="width:${pct.toFixed(1)}%"></i></div><p class="sh-progtxt">${st.total ? Math.floor(pct) + ' % · ' : ''}${fmtSize(st.got)}${st.total ? ' / ' + fmtSize(st.total) : ''}${st.speed ? ' · ' + fmtSize(st.speed) + '/s' : ''}</p>`;
  } else if (st.phase === 'extract') prog = `<div class="sh-prog busy"><i></i></div><p class="sh-progtxt">${esc(I18N.t('Installation…'))}</p>`;
  else if (st.phase === 'error') prog = `<p class="sh-warn">${esc(I18N.t(st.error))}</p>`;
  const meta = [g.category, g.developer, g.year, g.size && fmtSize(g.size), g.version && 'v' + g.version].filter(Boolean).map(esc).join(' · ');
  $('#shop').innerHTML = `<div class="sh-detail" style="--img:url('${esc(g.banner)}')"><div class="sh-dshade"></div>
    <div class="sh-dbody"><span class="sh-dcover" style="--img:url('${esc(g.cover)}')"></span>
      <div class="sh-dtxt"><h2>${esc(g.name)}</h2><p class="sh-meta">${meta}</p>
        <div class="sh-btns">${buttons.map((b, i) => `<button class="btn ${b.primary ? 'primary' : b.danger ? 'danger' : ''}${i === sh.detail.b ? ' foc' : ''}" data-sh="act" data-act="${b.id}">${esc(b.label)}</button>`).join('')}</div>
        ${prog}${st.dir ? `<p class="sh-dir">${esc(st.dir)}</p>` : ''}<p class="sh-desc">${esc(g.description)}</p></div></div></div>`;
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
  if (act === 'install') return askWhere(g.id);
  if (act === 'cancel') return api.shopCancel(g.id);
  if (act === 'play') { const lg = libGameOf(g.id); if (lg) { closeShop(); closeShop(); return play(lg.id); } return toast('Jeu introuvable sur l’étagère', true); }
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

// ---------- commandes ----------
function shopActivate() {
  const sh = S.shop;
  if (sh.where) return chooseWhere(sh.where.i);
  if (sh.detail) { const b = detailButtons(shopGame(sh.detail.id))[sh.detail.b]; return b && shopAct(b.id); }
  if (!sh.games.length) return askShopUrl();
  const item = sh.rowsCache?.[sh.r]?.[sh.c];
  if (!item) return;
  if (item.kind === 'cat') { sh.cat = item.cat; sfx.select(); return renderShop(); }
  const id = item.kind === 'hero' ? shopFeatured()[sh.hero]?.id : item.id;
  sh.detail = { id, b: 0 };
  sfx.select();
  renderShop();
  updateUI();
}
function navShop(btn) {
  const sh = S.shop;
  if (sh.where) {
    sh.where.i = clamp(sh.where.i + (btn === 'UP' ? -1 : btn === 'DOWN' ? 1 : 0), 0, sh.where.list.length - 1);
    sfx.move(); return renderShop();
  }
  if (sh.detail) {
    const n = detailButtons(shopGame(sh.detail.id)).length;
    sh.detail.b = clamp(sh.detail.b + (btn === 'LEFT' ? -1 : btn === 'RIGHT' ? 1 : 0), 0, n - 1);
    sfx.move(); return renderShop();
  }
  const rows = sh.rowsCache;
  if (!rows?.length) return;
  if (btn === 'UP' || btn === 'DOWN') {
    const r = clamp(sh.r + (btn === 'UP' ? -1 : 1), 0, rows.length - 1);
    if (r === sh.r) return;
    sh.r = r;
    sh.c = clamp(sh.c, 0, rows[r].length - 1);
  } else {
    // sur le héros : gauche / droite font défiler les jeux mis en avant
    if (rows[sh.r][sh.c]?.kind === 'hero' && (btn === 'LEFT' || (btn === 'RIGHT' && rows[sh.r].length === 1))) { sh.hero += btn === 'LEFT' ? -1 : 1; }
    else sh.c = clamp(sh.c + (btn === 'LEFT' ? -1 : 1), 0, rows[sh.r].length - 1);
  }
  sfx.move();
  renderShop();
}
function shopActions() {
  const sh = S.shop;
  if (sh.where) return [{ btn: 'A', label: 'Installer ici', act: () => chooseWhere(sh.where.i) }, { btn: 'B', label: 'Annuler', act: closeShop }];
  if (sh.detail) {
    const g = shopGame(sh.detail.id), b = g && detailButtons(g)[sh.detail.b];
    return [b && { btn: 'A', label: b.label, act: shopActivate }, { btn: 'B', label: 'Retour', act: closeShop }].filter(Boolean);
  }
  return [
    { btn: 'A', label: sh.games.length ? 'Ouvrir' : 'Ajouter le lien', act: shopActivate },
    { btn: 'Y', label: 'Actualiser', act: () => loadShop(true) },
    { btn: 'START', label: 'Catalogue', act: askShopUrl },
    { btn: 'B', label: 'Fermer', act: closeShop },
  ];
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('#shop [data-sh]');
  if (!b || S.overlay !== 'shop') return;
  const sh = S.shop, k = b.dataset.sh;
  if (k === 'url') return askShopUrl();
  if (k === 'where') return chooseWhere(+b.dataset.i);
  if (k === 'act') return shopAct(b.dataset.act);
  if (k === 'cat') { sh.cat = b.dataset.cat; return renderShop(); }
  const id = k === 'hero' ? shopFeatured()[sh.hero]?.id : b.dataset.id;
  if (id) { sh.detail = { id, b: 0 }; renderShop(); updateUI(); }
});
