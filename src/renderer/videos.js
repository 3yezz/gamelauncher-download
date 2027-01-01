// Page « Vidéos » : catalogue vidéo depuis un serveur, au style de l'app.
// S.vid : { videos, view, k, hero, loading, error, detail, server, access } quand la page est ouverte.
const VID_COLS = 5;

function fmtDuration(sec) {
  if (!sec) return '';
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`;
}

const vidGame = (id) => S.vid?.videos.find((v) => v.id === id);
const vidCats = () => ['all', ...new Set(S.vid.videos.map((v) => v.category).filter(Boolean))];
const vidFeatured = () => { const f = S.vid.videos.filter((v) => v.featured); return f.length ? f : S.vid.videos.slice(0, 3); };

function vidViewList(v) {
  const all = S.vid.videos;
  if (v === 'all') return all;
  if (v === 'search') { const q = (S.vid.q || '').toLowerCase(); return all.filter((g) => !q || g.title.toLowerCase().includes(q) || (g.category || '').toLowerCase().includes(q)); }
  return all.filter((g) => g.category === v);
}

async function openVideos() {
  if (S.busy) return;
  S.vid = { videos: [], view: 'home', k: null, hero: 0, loading: true, error: null, detail: null };
  S.overlay = 'videos';
  document.body.classList.add('vid-on');
  $('#videos').classList.remove('hidden');
  sfx.select();
  renderVideos();
  updateUI();
  await loadVideos(false);
}
async function loadVideos(force) {
  const v = S.vid;
  if (!v) return;
  v.loading = true;
  renderVideos();
  try {
    const r = await api.videosGet(force);
    Object.assign(v, { videos: r.videos || [], error: r.error, server: r.server, access: r.access, name: r.name });
  } catch (e) { v.error = cleanErr(e); }
  v.loading = false;
  if (S.vid === v) { renderVideos(); renderHints(); }
}
function closeVideos() {
  if (S.vid?.detail) { S.vid.detail = null; sfx.back(); renderVideos(); return updateUI(); }
  if (S.vid?.view && S.vid.view !== 'home') { S.vid.k = null; S.vid.view = 'home'; sfx.back(); renderVideos(); return updateUI(); }
  S.vid = null;
  S.overlay = null;
  clearInterval(vidTimer);
  document.body.classList.remove('vid-on');
  $('#videos').classList.add('hidden');
  sfx.back();
  updateUI();
}

const vidCover = (v, cls = 'vd-cover') => `<span class="${cls}" style="--img:url('${esc(v.poster)}')">${v.poster ? '' : `<span class="vd-noimg"><b>${esc(v.title)}</b><small>${esc(v.category || '')}</small></span>`}</span>`;
const vidCard = (v, row) => `<button class="vd-card" data-k="v:${esc(v.id)}:${row}" data-id="${esc(v.id)}">${vidCover(v)}<b>${esc(v.title)}</b><small>${esc([v.category, v.year, fmtDuration(v.duration)].filter(Boolean).join(' · '))}</small></button>`;
const vidCollage = (list) => `<span class="vd-collage n${Math.min(4, list.length)}">${list.slice(0, 4).map((v) => vidCover(v, 'vd-cc')).join('')}</span>`;

const vidCatLabel = (c) => (c === 'all' ? 'Tout' : c === 'search' ? 'Rechercher' : c);

function renderVidRail() {
  const v = S.vid, view = v.view;
  const item = (k, icon, label, on) => `<button class="bt-ri${on ? ' on' : ''}" data-k="r:${esc(k)}" title="${esc(label)}">${ico(icon)}</button>`;
  return `<nav class="bt-rail"><span class="bt-logo vd-logo">${ico('film')}</span>
    ${item('search', 'search', 'Rechercher', view === 'search')}
    ${item('home', 'home', 'Accueil', view === 'home')}
    ${item('all', 'grid', 'Tout', view === 'all')}
    ${vidCats().filter((c) => c !== 'all').map((c) => item('cat:' + c, 'folder', c, view === c)).join('')}
    <span class="bt-grow"></span>
    ${item('exit', 'back', 'Retour', false)}</nav>`;
}

function vidHeroHtml(h) {
  return `<span class="bt-htxt"><b>${esc(h.title)}</b><small>${esc([h.category, h.year, fmtDuration(h.duration)].filter(Boolean).join(' · '))}</small></span>
    <span class="sh-dots">${vidFeatured().map((_, i) => `<i class="${i === S.vid.hero ? 'on' : ''}"></i>`).join('')}</span>`;
}

function renderVidHome() {
  const v = S.vid, videos = v.videos;
  const feat = vidFeatured();
  v.hero = ((v.hero % feat.length) + feat.length) % feat.length;
  const h = feat[v.hero];
  const side = videos.filter((x) => x !== h).slice(0, 2);
  const cats = vidCats().filter((c) => c !== 'all');
  const n = (k) => `${vidViewList(k).length}`;
  let html = `<section class="bt-top">
      <button class="bt-hero" data-k="hero" style="--img:url('${esc(h.banner || h.poster)}')">${vidHeroHtml(h)}</button>
      <div class="bt-side">${side.map((x) => `<button class="bt-tile" data-k="v:${esc(x.id)}:side" data-id="${esc(x.id)}" style="--img:url('${esc(x.banner || x.poster)}')"><span class="bt-ttxt"><b>${esc(x.title)}</b><small>${esc(x.category || '')}</small></span></button>`).join('')}</div>
    </section>
    <section class="bt-row2 vd-row2">
      <button class="bt-search" data-k="search">${ico('search')}<b>${esc(I18N.t('Rechercher'))}</b></button>
      <button class="bt-tile wide" data-k="v:${esc(videos[videos.length > 3 ? 3 : 0]?.id || h.id)}:new" data-id="${esc(videos[videos.length > 3 ? 3 : 0]?.id || h.id)}" style="--img:url('${esc((videos[videos.length > 3 ? 3 : 0] || h).banner || (videos[videos.length > 3 ? 3 : 0] || h).poster)}')"><span class="bt-ttxt"><b>${esc((videos[videos.length > 3 ? 3 : 0] || h).title)}</b><small>${esc(I18N.t('Nouveauté'))}</small></span></button>
    </section>`;
  if (cats.length) {
    html += `<h3 class="bt-h">${esc(I18N.t('Collections'))}</h3><div class="bt-scroll">
      ${[...cats, 'all'].map((c) => `<button class="bt-group" data-k="cat:${esc(c)}:grp">${vidCollage(vidViewList(c))}<b>${esc(I18N.t(vidCatLabel(c)))}</b><small>${n(c)} vidéo${vidViewList(c).length > 1 ? 's' : ''}</small></button>`).join('')}</div>`;
  }
  for (const c of cats) html += `<h3 class="bt-h">${esc(c)}</h3><div class="bt-scroll">${vidViewList(c).map((x) => vidCard(x, 'row-' + c)).join('')}</div>`;
  return html;
}

function renderVidGrid() {
  const v = S.vid, list = vidViewList(v.view);
  const title = v.view === 'search' ? (v.q ? I18N.t(`Rechercher « ${v.q} »`) : I18N.t('Rechercher')) : I18N.t(v.view === 'all' ? 'Tout' : v.view);
  const empty = v.view === 'search' ? 'Aucune vidéo ne correspond à cette recherche.' : 'Aucune vidéo.';
  return `<h2 class="bt-title">${esc(title)}${v.view === 'search' ? ` <button class="bt-chip" data-k="search">${ico('search')} ${esc(I18N.t('Modifier'))}</button>` : ''}</h2>
    ${list.length ? `<div class="bt-grid vd-grid">${list.map((x) => vidCard(x, 'grid')).join('')}</div>` : `<p class="bt-none">${esc(I18N.t(empty))}</p>`}`;
}

function renderVidDetail() {
  const v = S.vid, vid = vidGame(v.detail.id);
  if (!vid) { v.detail = null; return renderVideos(); }
  const el = $('#videos');
  el.innerHTML = `<div class="dt vd-dt">
    <div class="dt-bg" style="--img:url('${esc(vid.banner || vid.poster)}')"></div>
    <div class="dt-over">
      <div class="dt-cover" style="--img:url('${esc(vid.poster)}')"></div>
      <h1>${esc(vid.title)}</h1>
      <p class="vd-meta">${esc([vid.category, vid.year, fmtDuration(vid.duration)].filter(Boolean).join(' · '))}</p>
      ${vid.description ? `<p class="vd-desc">${esc(vid.description)}</p>` : ''}
      ${vid.episodes ? `<h3 class="vd-eph">${vid.episodes.length} épisode${vid.episodes.length > 1 ? 's' : ''}</h3>
        <div class="vd-eplist">${vid.episodes.map((ep, i) => `<button class="vd-ep" data-k="ep:${i}">${ep.poster ? `<span class="vd-epimg" style="--img:url('${esc(ep.poster)}')"></span>` : `<span class="vd-epnum">${i + 1}</span>`}<span class="vd-eptxt"><b>${esc(ep.title || `Épisode ${i + 1}`)}</b><small>${esc(fmtDuration(ep.duration))}</small></span></button>`).join('')}</div>` : ''}
      <div class="vd-actions">
        <button class="btn primary vd-play" data-k="play">${ico('play')} ${esc(I18N.t('Regarder'))}</button>
      </div>
    </div>
  </div>`;
  vidFocusEl(false);
}

let vidTimer = null;
function renderVideos() {
  const v = S.vid;
  if (!v) return;
  const el = $('#videos');
  if (v.detail) return renderVidDetail();
  v.view = v.view || 'home';

  let body;
  if (v.access && !v.loading) {
    const refused = v.access.status === 'refuse';
    body = `<div class="sh-empty"><i>${ico(refused ? 'close' : 'film')}</i><h2>${esc(I18N.t(refused ? 'Accès aux vidéos refusé' : 'Accès aux vidéos en attente'))}</h2>
      <p>${esc(I18N.t(refused ? 'Le propriétaire a refusé cette installation.' : 'Donne ce code au propriétaire pour qu'il autorise cette installation :'))}</p>
      <p class="sh-code">${esc(v.access.id)}</p>
      <button class="btn primary" data-k="recheck">${glyph('A')} ${esc(I18N.t('Vérifier de nouveau'))}</button></div>`;
  } else if (!v.server && !v.loading) {
    body = `<div class="sh-empty"><i>${ico('film')}</i><h2>${esc(I18N.t('Aucun serveur vidéo'))}</h2>
      <p>${esc(I18N.t('Ajoute l'adresse du serveur vidéo dans les paramètres.'))}</p>
      <button class="btn primary" data-k="url">${glyph('A')} ${esc(I18N.t('Configurer le serveur'))}</button></div>`;
  } else if (!v.videos.length) {
    body = `<div class="sh-empty"><i>${ico('film')}</i><h2>${v.loading ? I18N.t('Chargement…') : I18N.t('Aucune vidéo')}</h2><p>${esc(v.error || '')}</p>
      ${v.loading ? '' : `<button class="btn primary" data-k="url">${glyph('A')} ${esc(I18N.t('Configurer le serveur'))}</button>`}</div>`;
  } else body = v.view === 'home' ? renderVidHome() : renderVidGrid();

  el.innerHTML = `<div class="bt vd-bt">${v.videos.length ? renderVidRail() : ''}<main class="bt-main vd-main">${v.videos.length ? `<header class="bt-head"><b>${esc(v.name || I18N.t('Vidéos'))}</b></header>` : ''}${body}</main></div>`;
  const els = [...el.querySelectorAll('[data-k]')];
  if (!els.some((e) => e.dataset.k === v.k)) v.k = (els.find((e) => !e.dataset.k.startsWith('r:')) || els[0])?.dataset.k || null;
  vidFocusEl(false);
  clearInterval(vidTimer);
  vidTimer = setInterval(() => {
    const s = S.vid;
    if (!s || s.detail || s.view !== 'home' || s.k === 'hero' || S.overlay !== 'videos') return;
    s.hero++;
    const hb = $('#videos .bt-hero');
    if (!hb) return;
    const feat = vidFeatured(), g = feat[((s.hero % feat.length) + feat.length) % feat.length];
    hb.style.setProperty('--img', `url('${g.banner || g.poster}')`);
    hb.innerHTML = vidHeroHtml(g);
  }, 7000);
}

function vidFocusEl(scroll = true) {
  const el = $('#videos');
  el.querySelectorAll('.foc').forEach((e) => e.classList.remove('foc'));
  const f = S.vid.k && [...el.querySelectorAll('[data-k]')].find((e) => e.dataset.k === S.vid.k);
  if (!f) return;
  f.classList.add('foc');
  if (f.closest('.bt-rail')) return;
  f.scrollIntoView({ block: f.closest('.bt-top') ? 'end' : 'nearest', inline: 'nearest', behavior: scroll ? 'smooth' : 'auto' });
}

function vidMove(btn) {
  const el = $('#videos');
  const all = [...el.querySelectorAll('[data-k]')];
  const cur = all.find((e) => e.dataset.k === S.vid.k);
  if (!cur) { S.vid.k = all[0]?.dataset.k; return vidFocusEl(); }
  const inRail = (e) => !!e.closest('.bt-rail');
  const r = cur.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const dx = btn === 'LEFT' ? -1 : btn === 'RIGHT' ? 1 : 0, dy = btn === 'UP' ? -1 : btn === 'DOWN' ? 1 : 0;
  const pick = (list) => {
    let best = null, bd = Infinity;
    for (const e of list) {
      if (e === cur) continue;
      const q = e.getBoundingClientRect();
      if (dx > 0 && q.left < r.right - 6) continue;
      if (dx < 0 && q.right > r.left + 6) continue;
      if (dy > 0 && q.top < r.bottom - 6) continue;
      if (dy < 0 && q.bottom > r.top + 6) continue;
      const ex = Math.max(q.left, Math.min(cx, q.right)), ey = Math.max(q.top, Math.min(cy, q.bottom));
      const along = dx ? Math.abs(ex - cx) : Math.abs(ey - cy), across = dx ? Math.abs(ey - cy) : Math.abs(ex - cx);
      const d = along + across * 3;
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  };
  let next = pick(all.filter((e) => inRail(e) === inRail(cur)));
  if (!next && dx) next = pick(all.filter((e) => inRail(e) !== inRail(cur)));
  if (!next) return;
  S.vid.k = next.dataset.k;
  sfx.move();
  vidFocusEl();
}

async function vidSearch() {
  const q = await askKeyboard(I18N.t('Rechercher une vidéo'), { value: S.vid.q || '', okLabel: I18N.t('Rechercher') });
  S.overlay = 'videos';
  if (q == null) return updateUI();
  S.vid.q = q.trim();
  S.vid.view = 'search';
  S.vid.k = null;
  renderVideos();
  updateUI();
}

function vidOpenKey(k) {
  if (!k) return;
  if (k === 'hero') { const f = vidFeatured(), g = f[S.vid.hero]; if (g) { S.vid.detail = { id: g.id }; sfx.select(); renderVideos(); updateUI(); } return; }
  if (k.startsWith('v:')) { const id = k.split(':')[1]; S.vid.detail = { id }; sfx.select(); renderVideos(); updateUI(); return; }
  if (k.startsWith('r:')) {
    const r = k.slice(2);
    if (r === 'exit') return closeVideos();
    if (r === 'search') return vidSearch();
    if (r === 'home') { S.vid.view = 'home'; S.vid.k = null; sfx.select(); renderVideos(); updateUI(); return; }
    if (r === 'all') { S.vid.view = 'all'; S.vid.k = null; sfx.select(); renderVideos(); updateUI(); return; }
    if (r.startsWith('cat:')) { S.vid.view = r.slice(4); S.vid.k = null; sfx.select(); renderVideos(); updateUI(); return; }
  }
  if (k.startsWith('cat:') && k.endsWith(':grp')) { const c = k.slice(4, -4); S.vid.view = c; S.vid.k = null; sfx.select(); renderVideos(); updateUI(); return; }
  if (k === 'search') return vidSearch();
  if (k === 'url') return askVideoServer();
  if (k === 'recheck') return loadVideos(true);
  if (k === 'play') { sfx.select(); return; }
}

async function askVideoServer() {
  const q = await askKeyboard(I18N.t('Serveur vidéo'), { value: '', okLabel: 'OK', placeholder: 'https://…' });
  S.overlay = 'videos';
  if (q == null) return updateUI();
  try { await api.videosSetServer(q.trim()); } catch (e) { toast(cleanErr(e), true); return; }
  S.vid.loading = true;
  renderVideos();
  await loadVideos(true);
  updateUI();
}
async function askVideoServerSetting() {
  const url = await askConfirm(I18N.t('Serveur vidéo'), 'Adresse du serveur vidéo. Laisse vide pour désactiver.', 'Enregistrer',
    { input: { value: S.settings.videoServer || '', placeholder: 'https://…' } });
  if (S.vid) S.overlay = 'videos';
  if (url === false || url == null) return updateUI();
  try {
    await api.videosSetServer(String(url).trim());
    S.settings = { ...S.settings, videoServer: String(url).trim() };
    toast(url ? I18N.t('Serveur vidéo') + ' : ' + url : 'Serveur vidéo désactivé');
  } catch (e) { toast(cleanErr(e), true); }
  updateUI();
}

function vidActivate() {
  const k = S.vid?.k;
  if (!k) return;
  vidOpenKey(k);
}

function videosActions() {
  const v = S.vid;
  if (v.detail) return [
    { btn: 'A', label: 'Regarder', act: vidActivate },
    { btn: 'B', label: 'Retour', act: closeVideos },
  ];
  return [
    { btn: 'A', label: v.videos.length ? 'Ouvrir' : 'Configurer', act: vidActivate },
    v.videos.length && { btn: 'X', label: 'Rechercher', act: vidSearch },
    { btn: 'Y', label: 'Actualiser', act: () => loadVideos(true) },
    { btn: 'B', label: v.view && v.view !== 'home' ? 'Accueil' : 'Fermer', act: closeVideos },
  ].filter(Boolean);
}

document.addEventListener('click', (e) => {
  if (S.overlay !== 'videos' || !S.vid) return;
  const b = e.target.closest('#videos [data-k]');
  if (!b) return;
  S.vid.k = b.dataset.k;
  vidOpenKey(b.dataset.k);
});
