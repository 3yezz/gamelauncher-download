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
const nfCard = (v, row) => { const img = v.banner || v.poster; return `<button class="nf-card" data-k="v:${esc(v.id)}:${row}" data-id="${esc(v.id)}" style="--img:url('${esc(img)}')"><span class="nf-thumb"><span class="nf-xp"><span class="nf-xbtns"><span class="nf-xb play">${ico('play')}</span><span class="nf-xb">${ico('plus')}</span><span class="nf-xgrow"></span><span class="nf-xb">${ico('info')}</span></span><b>${esc(v.title)}</b><small>${esc([v.category, v.year, fmtDuration(v.duration)].filter(Boolean).join(' · '))}</small></span></span></button>`; };
const vidCatDisp = (c) => c === 'Série' ? 'Séries' : c === 'Film' ? 'Films' : c;

function renderVidRail() {
  const v = S.vid, view = v.view;
  const cats = vidCats().filter((c) => c !== 'all');
  const item = (k, label, on) => `<button class="nf-nb${on ? ' on' : ''}" data-k="r:${esc(k)}">${esc(I18N.t(label))}</button>`;
  return `<nav class="nf-nav">
    ${item('home', 'Accueil', view === 'home')}
    ${cats.map((c) => item('cat:' + c, vidCatDisp(c), view === c)).join('')}
    ${item('all', 'Tout', view === 'all')}
    <span class="nf-grow"></span>
    <button class="nf-nb nf-icon" data-k="r:search" title="${esc(I18N.t('Rechercher'))}">${ico('search')}</button>
    <button class="nf-nb nf-icon" data-k="r:exit" title="${esc(I18N.t('Retour'))}">${ico('back')}</button>
  </nav>`;
}

function renderVidHome() {
  const v = S.vid, videos = v.videos;
  const feat = vidFeatured();
  v.hero = ((v.hero % feat.length) + feat.length) % feat.length;
  const h = feat[v.hero];
  const cats = vidCats().filter((c) => c !== 'all');
  let html = `<section class="nf-hero" style="--img:url('${esc(h.banner || h.poster)}')">
      <div class="nf-hgrad"></div>
      <div class="nf-hinfo">
        <h1 class="nf-htitle">${esc(h.title)}</h1>
        <p class="nf-hmeta">${esc([h.category, h.year, fmtDuration(h.duration)].filter(Boolean).join(' · '))}</p>
        ${h.description ? `<p class="nf-hdesc">${esc(h.description)}</p>` : ''}
        <div class="nf-hbtns">
          <button class="nf-play" data-k="hero">${ico('play')} ${esc(I18N.t('Lecture'))}</button>
          <button class="nf-more" data-k="hero-info">${ico('info')} ${esc(I18N.t('Plus d\'infos'))}</button>
        </div>
      </div>
      <span class="nf-dots">${feat.map((_, i) => `<i class="${i === v.hero ? 'on' : ''}"></i>`).join('')}</span>
    </section>`;
  for (const c of cats) {
    const list = vidViewList(c).slice(0, 30);
    if (!list.length) continue;
    html += `<section class="nf-section"><h3 class="nf-h">${esc(vidCatDisp(c))}</h3>
      <div class="nf-row">${list.map((x) => nfCard(x, 'row-' + c)).join('')}</div></section>`;
  }
  return html;
}

function renderVidGrid() {
  const v = S.vid, list = vidViewList(v.view);
  const title = v.view === 'search' ? (v.q ? I18N.t(`Rechercher « ${v.q} »`) : I18N.t('Rechercher')) : I18N.t(v.view === 'all' ? 'Tout' : vidCatDisp(v.view));
  const empty = v.view === 'search' ? 'Aucune vidéo ne correspond à cette recherche.' : 'Aucune vidéo.';
  return `<h2 class="nf-title">${esc(title)}${v.view === 'search' ? ` <button class="nf-chip" data-k="search">${ico('search')} ${esc(I18N.t('Modifier'))}</button>` : ''}</h2>
    ${list.length ? `<div class="nf-grid">${list.slice(0, 200).map((x) => nfCard(x, 'grid')).join('')}</div>` : `<p class="nf-none">${esc(I18N.t(empty))}</p>`}`;
}

function renderVidDetail() {
  const v = S.vid, vid = vidGame(v.detail.id);
  if (!vid) { v.detail = null; return renderVideos(); }
  const el = $('#videos');
  const banner = vid.banner || vid.poster;
  const eps = vid.episodes || [];
  const genres = vid.category ? vid.category.split(/[,;]/).map(s => s.trim()).filter(Boolean) : [];
  const curEp = eps.length ? eps[0] : null;
  const curEpLabel = curEp ? `S1:E1 "${curEp.title || 'Épisode 1'}"` : '';
  el.innerHTML = `<div class="nf-modal-wrap">
    <div class="nf-modal-bg" data-k="close"></div>
    <div class="nf-modal">
      <button class="nf-modal-x" data-k="close">${ico('close')}</button>
      <div class="nf-modal-banner" style="--img:url('${esc(banner)}')">
        <div class="nf-modal-bgrad"></div>
        <div class="nf-modal-binfo">
          <div class="nf-modal-prog"><span class="nf-modal-progbar"></span></div>
          <span class="nf-modal-progtext">${vid.duration ? esc(fmtDuration(vid.duration)) : ''}</span>
          <div class="nf-modal-btns">
            <button class="nf-modal-play" data-k="play">${ico('play')} ${esc(I18N.t('Reprendre'))}</button>
            <button class="nf-modal-cb" data-k="plus">${ico('plus')}</button>
            <button class="nf-modal-cb" data-k="info">${ico('info')}</button>
          </div>
        </div>
      </div>
      <div class="nf-modal-body">
        <div class="nf-modal-left">
          <div class="nf-modal-meta">
            ${vid.year ? `<span class="nf-modal-year">${esc(String(vid.year))}</span>` : ''}
            ${eps.length ? `<span>${eps.length} Épisodes</span>` : ''}
            <span class="nf-modal-badge">HD</span>
          </div>
          <div class="nf-modal-tags">
            <span class="nf-modal-age">13+</span>
          </div>
          ${curEpLabel ? `<h3 class="nf-modal-curtitle">${esc(curEpLabel)}</h3>` : ''}
          ${vid.description ? `<p class="nf-modal-desc">${esc(vid.description)}</p>` : ''}
        </div>
        <div class="nf-modal-right">
          ${genres.length ? `<p class="nf-modal-info"><span class="nf-modal-label">Genres : </span><span class="nf-modal-val">${esc(genres.join(', '))}</span></p>` : ''}
        </div>
      </div>
      ${eps.length ? `<div class="nf-modal-eps">
        <div class="nf-modal-ephdr">
          <h3 class="nf-modal-eph">Épisodes</h3>
          <span class="nf-modal-sertitle">${esc(vid.title)}</span>
        </div>
        <div class="nf-modal-eplist">${eps.map((ep, i) => `<button class="nf-modal-ep" data-k="ep:${i}">
          <span class="nf-modal-epn">${i + 1}</span>
          <span class="nf-modal-epimg" style="--img:url('${esc(ep.poster || banner)}')"></span>
          <span class="nf-modal-eptxt">
            <span class="nf-modal-eprow"><b>${esc(ep.title || `Épisode ${i + 1}`)}</b>${ep.duration ? `<small>${esc(fmtDuration(ep.duration))}</small>` : ''}</span>
            ${ep.description ? `<span class="nf-modal-epdesc">${esc(ep.description)}</span>` : ''}
          </span>
        </button>`).join('')}</div>
      </div>` : ''}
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
      <p>${esc(I18N.t(refused ? 'Le propriétaire a refusé cette installation.' : "Donne ce code au propriétaire pour qu'il autorise cette installation :"))}</p>
      <p class="sh-code">${esc(v.access.id)}</p>
      <button class="btn primary" data-k="recheck">${glyph('A')} ${esc(I18N.t('Vérifier de nouveau'))}</button></div>`;
  } else if (!v.server && !v.loading) {
    body = `<div class="sh-empty"><i>${ico('film')}</i><h2>${esc(I18N.t('Aucun serveur vidéo'))}</h2>
      <p>${esc(I18N.t("Ajoute l'adresse du serveur vidéo dans les paramètres."))}</p>
      <button class="btn primary" data-k="url">${glyph('A')} ${esc(I18N.t('Configurer le serveur'))}</button></div>`;
  } else if (!v.videos.length) {
    body = `<div class="sh-empty"><i>${ico('film')}</i><h2>${v.loading ? I18N.t('Chargement…') : I18N.t('Aucune vidéo')}</h2><p>${esc(v.error || '')}</p>
      ${v.loading ? '' : `<button class="btn primary" data-k="url">${glyph('A')} ${esc(I18N.t('Configurer le serveur'))}</button>`}</div>`;
  } else body = v.view === 'home' ? renderVidHome() : renderVidGrid();

  el.innerHTML = `<div class="nf">${v.videos.length ? renderVidRail() : ''}<main class="nf-body">${body}</main></div>`;
  const els = [...el.querySelectorAll('[data-k]')];
  if (!els.some((e) => e.dataset.k === v.k)) v.k = (els.find((e) => !e.dataset.k.startsWith('r:')) || els[0])?.dataset.k || null;
  vidFocusEl(false);
  clearInterval(vidTimer);
  vidTimer = setInterval(() => {
    const s = S.vid;
    if (!s || s.detail || s.view !== 'home' || S.overlay !== 'videos') return;
    s.hero++;
    const hb = $('#videos .nf-hero');
    if (!hb) return;
    const feat = vidFeatured(), g = feat[((s.hero % feat.length) + feat.length) % feat.length];
    hb.style.setProperty('--img', `url('${g.banner || g.poster}')`);
    const t = hb.querySelector('.nf-htitle'); if (t) t.textContent = g.title;
    const m = hb.querySelector('.nf-hmeta'); if (m) m.textContent = [g.category, g.year, fmtDuration(g.duration)].filter(Boolean).join(' · ');
    const d = hb.querySelector('.nf-hdesc'); if (d) d.textContent = g.description || '';
    const dots = hb.querySelector('.nf-dots');
    if (dots) dots.innerHTML = feat.map((_, i) => `<i class="${i === ((s.hero % feat.length) + feat.length) % feat.length ? 'on' : ''}"></i>`).join('');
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
  if (k === 'close') { S.vid.detail = null; sfx.back(); renderVideos(); updateUI(); return; }
  if (k === 'hero' || k === 'hero-info') { const f = vidFeatured(), g = f[S.vid.hero]; if (g) { S.vid.detail = { id: g.id }; sfx.select(); renderVideos(); updateUI(); } return; }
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
