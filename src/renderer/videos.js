// Page « Vidéos » : catalogue vidéo depuis un serveur, au style de l'app.
// S.vid : { videos, view, k, hero, loading, error, detail, server, access } quand la page est ouverte.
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
  // Re-vérifie l'autorisation en continu : si l'appareil est bloqué côté serveur
  // PENDANT que la page est ouverte, on bascule sur l'écran d'accès sans attendre
  // une navigation (et on coupe une lecture en cours).
  clearInterval(vidAccessTimer);
  vidAccessTimer = setInterval(() => { if (S.overlay === 'videos' && S.vid) vidVerifyOrBlock(); }, 12000);
  if (!(await vidVerifyOrBlock())) return;  // autorisation revérifiée à l'ouverture
  await loadVideos(false);
}
let vidAccessTimer = null;
// Revérifie l'autorisation de l'appareil à CHAQUE ouverture de page et lancement
// de vidéo : si l'appareil a été bloqué/refusé côté serveur, on coupe tout de
// suite (écran d'accès, catalogue vidé, lecteur arrêté) sans attendre un
// rechargement complet du catalogue. Échoue ouvert si la vérif est impossible.
async function vidVerifyOrBlock() {
  if (!S.vid) return false;
  let a = null;
  try { a = await api.videosVerify(); } catch {}
  if (a && a.ok === false) {
    if (S.vid.player) vidStop();
    Object.assign(S.vid, { access: { status: a.status, id: a.id || '' }, videos: [], detail: null, picker: null, view: 'home', loading: false, k: 'recheck' });
    if (S.overlay === 'videos') { renderVideos(); updateUI(); }
    return false;
  }
  if (S.vid.access) S.vid.access = null; // autorisé de nouveau : on lève un éventuel blocage affiché
  return true;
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
  if (S.vid?.player) return vidClosePlayer();
  if (S.vid?.picker) { S.vid.k = S.vid.picker.back; S.vid.picker = null; sfx.back(); renderVideos(); return updateUI(); }
  if (S.vid?.detail) { S.vid.k = S.vid.detail.back; S.vid.detail = null; sfx.back(); renderVideos(); return updateUI(); }
  if (S.vid?.view && S.vid.view !== 'home') { S.vid.k = null; S.vid.view = 'home'; sfx.back(); renderVideos(); return updateUI(); }
  S.vid = null;
  S.overlay = null;
  clearInterval(vidTimer);
  clearInterval(vidAccessTimer);
  if (vidIO) { vidIO.disconnect(); vidIO = null; }
  if (vidImgIO) { vidImgIO.disconnect(); vidImgIO = null; }
  document.body.classList.remove('vid-on');
  $('#videos').classList.add('hidden');
  sfx.back();
  updateUI();
}

// Image posée en différé (data-bg) : le poster n'est chargé que lorsque la carte
// approche de l'écran (vidLazyImages) — sinon l'accueil charge ~700 images d'un
// coup et l'app saccade.
const vidCover = (v, cls = 'vd-cover') => `<span class="${cls}"${v.poster ? ` data-bg="${esc(v.poster)}"` : ''}>${v.poster ? '' : `<span class="vd-noimg"><b>${esc(v.title)}</b><small>${esc(v.category || '')}</small></span>`}</span>`;
const vidCard = (v, row) => `<button class="vd-card" data-k="v:${esc(v.id)}:${row}" data-id="${esc(v.id)}">${vidCover(v)}${v.versions && v.versions.length > 1 ? `<span class="vd-badge">${v.versions.length} ${esc(I18N.t('versions'))}</span>` : ''}<b>${esc(v.title)}</b><small>${esc([v.category, v.year, fmtDuration(v.duration)].filter(Boolean).join(' · '))}</small></button>`;
const vidCollage = (list) => `<span class="vd-collage n${Math.min(4, list.length)}">${list.slice(0, 4).map((v) => vidCover(v, 'vd-cc')).join('')}</span>`;

const vidCatLabel = (c) => (c === 'all' ? 'Tout' : c === 'search' ? 'Rechercher' : c);

function renderVidRail() {
  const v = S.vid, view = v.view;
  const item = (k, icon, label, on) => `<button class="bt-ri${on ? ' on' : ''}" data-k="r:${esc(k)}" title="${esc(label)}">${ico(icon)}</button>`;
  return `<nav class="bt-rail"><span class="bt-logo vd-logo">${ico('film')}</span>
    ${item('search', 'search', 'Rechercher', view === 'search')}
    ${item('home', 'home', 'Accueil', view === 'home')}
    ${item('all', 'grid', 'Tout', view === 'all')}
    <span class="bt-grow"></span>
    ${item('exit', 'back', 'Retour', false)}</nav>`;
}

function vidHeroHtml(h) {
  return `<span class="bt-htxt"><b>${esc(h.title)}</b><small>${esc([h.category, h.year, fmtDuration(h.duration)].filter(Boolean).join(' · '))}</small></span>
    <span class="sh-dots">${vidFeatured().map((_, i) => `<i class="${i === S.vid.hero ? 'on' : ''}"></i>`).join('')}</span>`;
}

// Retrouve une vidéo par son id OU par l'id d'une de ses versions (les ids de
// version ne sont pas des entrées de premier niveau après fusion).
function vidFindByAnyId(id) {
  return vidGame(id) || S.vid.videos.find((v) => Array.isArray(v.versions) && v.versions.some((x) => x.id === id));
}
// Dernière lecture (positions locales), entrée la plus récente d'abord.
function vidContinue() {
  const pos = vidPositions();
  const best = {};  // id joué -> { at, t, d, ep }
  for (const [key, p] of Object.entries(pos)) {
    if (!p || !p.at || !p.d) continue;
    const i = key.lastIndexOf('#');
    const id = key.slice(0, i), ep = Number(key.slice(i + 1)) || 0;
    if (!best[id] || p.at > best[id].at) best[id] = { ...p, ep };
  }
  const seen = new Set(), out = [];
  for (const id of Object.keys(best).sort((a, b) => best[b].at - best[a].at)) {
    const v = vidFindByAnyId(id);
    if (v && !seen.has(v.id)) { seen.add(v.id); out.push({ v, p: best[id] }); }
  }
  return out;
}
// « Les plus regardés » : d'abord les plus lus localement, complété par vedettes/catalogue.
function vidPopular() {
  const pos = vidPositions(), counts = {};
  for (const key of Object.keys(pos)) { const id = key.slice(0, key.lastIndexOf('#')); counts[id] = (counts[id] || 0) + 1; }
  const seen = new Set(), out = [];
  const add = (v) => { if (v && !seen.has(v.id)) { seen.add(v.id); out.push(v); } };
  Object.keys(counts).sort((a, b) => counts[b] - counts[a]).forEach((id) => add(vidFindByAnyId(id)));
  S.vid.videos.filter((v) => v.featured).forEach(add);
  S.vid.videos.forEach(add);
  return out.slice(0, 12);
}
// Hero « Dernière lecture » (carte de reprise), façon drama.
function vidContinueHero({ v, p }) {
  const pct = p.d ? Math.min(100, Math.round(p.t / p.d * 100)) : 0;
  return `<button class="vh-cont" data-k="v:${esc(v.id)}:cont" data-id="${esc(v.id)}" style="--img:url('${esc(v.banner || v.poster)}')">
    <span class="vh-cont-shade"></span>
    <span class="vh-cont-poster" style="--img:url('${esc(v.poster)}')"></span>
    <span class="vh-cont-copy">
      <small class="vh-eyebrow">${esc(I18N.t('Dernière lecture'))}</small>
      <b class="vh-ttl">${esc(v.title)}</b>
      ${p.ep > 0 ? `<small class="vh-cont-ep">${esc(I18N.t('Épisode'))} ${p.ep + 1}</small>` : ''}
      <span class="vh-cont-play">${ico('play')} ${esc(I18N.t('Lecture'))}</span>
      <span class="vh-cont-bar"><i style="width:${pct}%"></i></span>
      <small class="vh-cont-time">${esc(I18N.t('Reprendre à'))} ${vidClock(p.t)} · ${vidClock(p.t)} / ${vidClock(p.d)}</small>
    </span>
  </button>`;
}
// Hero de repli : une vedette (carrousel via le timer sur .bt-hero).
function vidFeaturedHero() {
  const feat = vidFeatured();
  S.vid.hero = ((S.vid.hero % feat.length) + feat.length) % feat.length;
  const h = feat[S.vid.hero];
  return `<section class="bt-top vh-solo"><button class="bt-hero" data-k="hero" style="--img:url('${esc(h.banner || h.poster)}')">${vidHeroHtml(h)}</button></section>`;
}
const vidRankCard = (v, rank) => `<div class="vh-rank"><span class="vh-num">${rank}</span><button class="vd-card vh-rank-card" data-k="v:${esc(v.id)}:top" data-id="${esc(v.id)}">${vidCover(v)}${v.versions && v.versions.length > 1 ? `<span class="vd-badge">${v.versions.length} ${esc(I18N.t('versions'))}</span>` : ''}<b>${esc(v.title)}</b><small>${esc([v.category, v.year].filter(Boolean).join(' · '))}</small></button></div>`;

function renderVidHome() {
  const cont = vidContinue();
  let html = cont.length ? vidContinueHero(cont[0]) : vidFeaturedHero();
  const top = vidPopular();
  if (top.length) {
    html += `<h3 class="bt-h">${esc(I18N.t('Les plus regardés'))}</h3>
      <div class="bt-scroll vh-rankrow">${top.map((x, i) => vidRankCard(x, i + 1)).join('')}</div>`;
  }
  for (const c of vidCats().filter((c) => c !== 'all')) {
    // catégories : une rangée chacune sur l'accueil ; au-delà de 30 titres, « Tout voir » ouvre la catégorie
    const list = vidViewList(c);
    const more = list.length > 30 ? `<button class="vd-card" data-k="cat:${esc(c)}:grp"><span class="vd-cover"><span class="vd-noimg"><b>${esc(I18N.t('Tout voir'))}</b><small>${list.length}</small></span></span><b>${esc(I18N.t('Tout voir'))}</b><small>${esc(c)}</small></button>` : '';
    html += `<h3 class="bt-h">${esc(c)}</h3><div class="bt-scroll">${list.slice(0, 30).map((x) => vidCard(x, 'row-' + c)).join('')}${more}</div>`;
  }
  return html;
}

function renderVidGrid() {
  const v = S.vid, list = vidViewList(v.view);
  // Compteur d'affichage borné, réinitialisé quand on change de vue/recherche,
  // puis augmenté par vidLoadMore au scroll.
  const gridKey = v.view + '|' + (v.q || '');
  if (v._shownKey !== gridKey) { v._shownKey = gridKey; v.shown = 0; }
  if (!v.shown || v.shown > list.length) v.shown = Math.min(VID_PAGE, list.length);
  const shown = v.shown;
  const title = v.view === 'search' ? (v.q ? I18N.t(`Rechercher « ${v.q} »`) : I18N.t('Rechercher')) : I18N.t(v.view === 'all' ? 'Tout' : v.view);
  const empty = v.view === 'search' ? 'Aucune vidéo ne correspond à cette recherche.' : 'Aucune vidéo.';
  const cards = list.slice(0, shown).map((x) => vidCard(x, 'grid')).join('');
  const sentinel = shown < list.length ? '<div class="vd-sentinel" aria-hidden="true"></div>' : '';
  return `<h2 class="bt-title">${esc(title)}${v.view === 'search' ? ` <button class="bt-chip" data-k="search">${ico('search')} ${esc(I18N.t('Modifier'))}</button>` : ''}</h2>
    ${list.length ? `<div class="bt-grid vd-grid">${cards}</div>${sentinel}` : `<p class="bt-none">${esc(I18N.t(empty))}</p>`}`;
}

async function vidOpenDetail(id, verId) {
  const vid = vidGame(id);
  // Plusieurs versions (VOSTFR/VF/…) → « Choisir une version » d'abord.
  if (vid && Array.isArray(vid.versions) && vid.versions.length > 1 && !verId) {
    S.vid.picker = { id, back: S.vid.k };
    S.vid.detail = null;
    S.vid.k = 'ver:0';
    sfx.select();
    renderVideos();
    updateUI();
    return;
  }
  const back = S.vid.picker ? S.vid.picker.back : S.vid.k;
  // id de la version à lire : celle choisie, sinon l'unique (ou l'entrée elle-même).
  const epId = verId || (vid && Array.isArray(vid.versions) && vid.versions[0] ? vid.versions[0].id : id);
  S.vid.picker = null;
  S.vid.detail = { id, epId, back, season: null };
  S.vid.k = 'play';
  sfx.select();
  renderVideos();
  updateUI();
  // Charge les épisodes de CETTE version (la liste ne les embarque pas).
  if (vid && vid._loadedVer !== epId) {
    vid._loading = true; vid._error = null; vid.episodes = [];
    if (S.vid?.detail?.id === id) renderVidDetail();
    try {
      const d = await api.videosDetail(epId);
      if (d && !d.error) {
        vid.episodes = d.episodes || [];
        vid.seasons = d.seasons || [];
        if (d.description) vid.description = d.description;
        if (d.banner) vid.banner = d.banner;
        if (d.genres) vid.genres = d.genres;
        if (d.rating) vid.rating = d.rating;
        if (d.cast) vid.cast = d.cast;
        // N'est considéré « chargé » qu'en cas de SUCCÈS : sinon un échec
        // passager (502/timeout) figerait la version à 0 épisode, car rouvrir
        // la même version ne re-tenterait pas (garde _loadedVer !== epId).
        vid._loadedVer = epId;
      } else if (d?.error) vid._error = d.error;
    } catch (e) { vid._error = cleanErr(e); }
    vid._loading = false;
    if (S.vid?.detail?.id === id && !S.vid.player) { renderVideos(); updateUI(); }
  }
}

function renderVidPicker() {
  const v = S.vid, vid = vidGame(v.picker.id);
  if (!vid || !Array.isArray(vid.versions)) { v.picker = null; return renderVideos(); }
  const el = $('#videos');
  el.innerHTML = `<div class="dt vd-dt">
    <div class="dt-bg" style="--img:url('${esc(vid.banner || vid.poster)}')"></div>
    <div class="dt-over">
      <h1>${esc(vid.title)}</h1>
      <p class="vd-meta">${esc(I18N.t('Choisir une version'))} · ${vid.versions.length} ${esc(I18N.t('versions'))}</p>
      <div class="vd-verlist">${vid.versions.map((ver, i) => `<button class="vd-ver" data-k="ver:${i}"><b>${esc(ver.label)}</b><small>${ver.count ? `${ver.count} ${esc(I18N.t('épisodes'))}` : ''}</small></button>`).join('')}</div>
    </div>
  </div>`;
  vidFocusEl(false);
}

function renderVidDetail() {
  const v = S.vid, vid = vidGame(v.detail.id);
  if (!vid) { v.k = v.detail.back; v.detail = null; return renderVideos(); }
  const el = $('#videos'), eps = vid.episodes, pos = vidPositions();
  const next = vidNext(vid), resume = !!pos[vidPosKey(vid, next)];
  const epLabel = (ep, i) => ep?.title || `${I18N.t('Épisode')} ${ep?.number || i + 1}`;
  const label = I18N.t(resume ? 'Reprendre' : 'Regarder') + (eps.length > 1 ? ` · ${epLabel(eps[next], next)}` : '');
  const bar = (i) => { const p = pos[vidPosKey(vid, i)]; return p ? `<i class="vd-seen" style="width:${Math.round(p.t / p.d * 100)}%"></i>` : ''; };
  // Regroupement par saison ; saison affichée par défaut = celle de l'épisode à reprendre.
  const seasons = [...new Set(eps.map((e) => e.season || 1))].sort((a, b) => a - b);
  if (v.detail.season == null) v.detail.season = (eps[next] && eps[next].season) || seasons[0] || 1;
  const cur = v.detail.season;
  // On conserve l'index GLOBAL de chaque épisode (pour la lecture) tout en
  // n'affichant que ceux de la saison courante.
  const seasonEps = eps.map((ep, i) => ({ ep, i })).filter((x) => (x.ep.season || 1) === cur);
  el.innerHTML = `<div class="dt vd-dt">
    <div class="dt-bg" style="--img:url('${esc(vid.banner || vid.poster)}')"></div>
    <div class="dt-over">
      <div class="dt-cover" style="--img:url('${esc(vid.poster)}')"></div>
      <h1>${esc(vid.title)}</h1>
      <p class="vd-meta">${esc([vid.year, vid.rating ? `★ ${vid.rating}` : '', (vid.genres && vid.genres.length ? vid.genres.join(', ') : vid.category), seasons.length > 1 ? `${seasons.length} ${I18N.t('saisons')}` : '', fmtDuration(vid.duration)].filter(Boolean).join(' · '))}</p>
      ${vid.description ? `<p class="vd-desc">${esc(vid.description)}</p>` : ''}
      ${(vid.cast && vid.cast.length) ? `<p class="vd-cast">${esc(I18N.t('Avec'))} ${esc(vid.cast.map((c) => c.name).filter(Boolean).slice(0, 8).join(', '))}</p>` : ''}
      <div class="vd-actions">${eps.length
        ? `<button class="btn primary vd-play" data-k="play">${ico('play')} ${esc(label)}</button>`
        : vid._loading
          ? `<p class="vd-meta">${esc(I18N.t('Chargement…'))}</p>`
          : `<p class="vd-meta">${esc(vid._error ? I18N.t('Lecture impossible : vidéo introuvable ou format non pris en charge.') : I18N.t("Cette vidéo n'a pas encore d'adresse de lecture."))}</p>`}</div>
      ${eps.length > 1 ? `
        ${seasons.length > 1 ? `<div class="vd-seasons">${seasons.map((s) => `<button class="vd-season${s === cur ? ' on' : ''}" data-k="season:${s}">${esc(I18N.t('Saison'))} ${s}</button>`).join('')}</div>` : ''}
        <h3 class="vd-eph">${seasonEps.length} ${esc(I18N.t('épisodes'))}</h3>
        <div class="vd-eplist">${seasonEps.map(({ ep, i }) => `<button class="vd-ep" data-k="ep:${i}">${ep.poster ? `<span class="vd-epimg" style="--img:url('${esc(ep.poster)}')">${bar(i)}</span>` : `<span class="vd-epnum">${ep.number || i + 1}${bar(i)}</span>`}<span class="vd-eptxt"><b>${esc(epLabel(ep, i))}</b>${ep.description ? `<small class="vd-epdesc">${esc(ep.description)}</small>` : (ep.duration ? `<small>${esc(fmtDuration(ep.duration))}</small>` : '')}</span></button>`).join('')}</div>` : ''}
    </div>
  </div>`;
  vidFocusEl(false);
}

// ---- Lecteur ----
// positions de lecture : { "<vidéo>#<épisode>": { t, d, at } } en secondes
const VID_POS = 'vid-positions';
const vidPosKey = (vid, i) => `${vid.id}#${i}`;
function vidPositions() { try { return JSON.parse(localStorage.getItem(VID_POS)) || {}; } catch { return {}; } }
function vidNext(vid) {
  const pos = vidPositions();
  let best = 0, at = 0;
  vid.episodes.forEach((_, i) => { const p = pos[vidPosKey(vid, i)]; if (p && p.at > at) { at = p.at; best = i; } });
  return best;
}
function vidSavePos(ended) {
  const p = S.vid?.player;
  if (!p || !(p.el.duration > 0) || !Number.isFinite(p.el.duration)) return;
  const pos = vidPositions(), key = vidPosKey(p.vid, p.i), t = p.el.currentTime, d = p.el.duration;
  if (ended || t > d * 0.95) delete pos[key];
  else if (t > 10) pos[key] = { t, d, at: Date.now() };
  localStorage.setItem(VID_POS, JSON.stringify(pos));
}
const vidClock = (s) => {
  if (!Number.isFinite(s)) return '--:--';
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(Math.floor(s % 60)).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
};

async function vidPlay(i) {
  const vid = vidGame(S.vid.detail.id), ep = vid?.episodes[i];
  if (!ep) return;
  // Autorisation revérifiée à chaque lancement : si bloqué, l'écran d'accès
  // s'affiche et on n'ouvre pas le lecteur.
  if (!(await vidVerifyOrBlock())) return;
  vidStop();
  clearInterval(vidTimer);
  const many = vid.episodes.length > 1;
  const box = document.createElement('div');
  box.className = 'vp on';
  box.innerHTML = `<video playsinline></video><div class="vp-msg">${esc(I18N.t('Chargement…'))}</div>
    <div class="vp-ui">
      <div class="vp-title"><b>${esc(vid.title)}</b>${many ? `<small>${esc(ep.title || `${I18N.t('Épisode')} ${i + 1}`)}</small>` : ''}</div>
      <div class="vp-bar"><i></i></div>
      <div class="vp-row">
        <button data-vp="toggle">${ico('pause')}</button>
        ${many ? `<button data-vp="prev" ${i ? '' : 'disabled'}>${esc(I18N.t('Précédent'))}</button><button data-vp="next" ${i < vid.episodes.length - 1 ? '' : 'disabled'}>${esc(I18N.t('Suivant'))}</button>` : ''}
        <span class="vp-time"></span><span class="vp-vol"></span><button data-vp="close">${esc(I18N.t('Retour'))}</button>
      </div>
      <div class="vp-hints">${[['A', 'Lecture / pause'], ['DPAD', 'Avancer, reculer, volume'], ...(many ? [['LB', ''], ['RB', 'Épisode']] : []), ['B', 'Retour']].map(([b, l]) => `<span>${glyph(b)} ${esc(I18N.t(l))}</span>`).join('')}</div>
    </div>`;
  const el = box.querySelector('video'), msg = box.querySelector('.vp-msg');
  const p = S.vid.player = { vid, i, box, el, saved: 0, hide: 0 };
  const mine = (fn) => () => { if (S.vid?.player === p) fn(); };
  const say = (t) => { msg.textContent = t; msg.classList.toggle('hidden', !t); };
  el.volume = clamp(Number(localStorage.getItem('vid-volume') ?? 1), 0, 1);
  el.addEventListener('loadedmetadata', mine(() => {
    const at = vidPositions()[vidPosKey(vid, i)];
    if (at && at.t < el.duration - 5) el.currentTime = at.t;
  }));
  el.addEventListener('waiting', mine(() => say(I18N.t('Chargement…'))));
  for (const e of ['playing', 'canplay', 'seeked']) el.addEventListener(e, mine(() => say('')));
  for (const e of ['play', 'pause', 'volumechange', 'durationchange']) el.addEventListener(e, mine(vidPaint));
  el.addEventListener('pause', mine(() => vidSavePos()));
  el.addEventListener('timeupdate', mine(() => {
    vidPaint();
    if (Date.now() - p.saved > 5000) { p.saved = Date.now(); vidSavePos(); }
  }));
  el.addEventListener('ended', mine(() => {
    vidSavePos(true);
    p.done = true;
    if (i < vid.episodes.length - 1) vidPlay(i + 1); else vidClosePlayer();
  }));
  el.addEventListener('error', mine(() => say(I18N.t(el.error?.code === 2 ? 'Connexion au serveur vidéo perdue.' : 'Lecture impossible : vidéo introuvable ou format non pris en charge.'))));
  $('#videos').appendChild(box);
  document.body.classList.add('vid-play');
  // HLS (séries/anime en ligne, .m3u8) via hls.js comme le site ; sinon lecture
  // native (mp4 direct des films et séries locales).
  if (/\.m3u8(\?|$)/i.test(ep.url) && window.Hls && window.Hls.isSupported()) {
    // La clé catalogue doit accompagner CHAQUE requête (manifeste, sous-playlists
    // /api/embed-proxy, segments) : sans elle le garde drama répond 401. hls.js
    // récent charge via fetch, donc `xhrSetup` (en-tête x-api-key) est IGNORÉ ;
    // on porte donc la clé DANS l'URL de chaque requête via un loader maison.
    // Marche sans compte ni cookie, exactement comme le lecteur de drama.
    const km = ep.url.match(/[?&]key=([^&]+)/);
    const apiKey = km ? decodeURIComponent(km[1]) : '';
    class KeyLoader extends window.Hls.DefaultConfig.loader {
      load(context, config, callbacks) {
        try { if (apiKey && context && context.url && !/[?&]key=/.test(context.url)) context.url += (context.url.indexOf('?') >= 0 ? '&' : '?') + 'key=' + encodeURIComponent(apiKey); } catch {}
        super.load(context, config, callbacks);
      }
    }
    const hls = p.hls = new window.Hls({ maxBufferLength: 30, loader: KeyLoader });
    hls.on(window.Hls.Events.ERROR, (_, data) => {
      if (!data || !data.fatal || S.vid?.player !== p) return;
      // Reprise comme le lecteur de drama avant d'abandonner.
      if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) hls.startLoad();
      else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
      else say(I18N.t('Lecture impossible : vidéo introuvable ou format non pris en charge.'));
    });
    hls.loadSource(ep.url);
    hls.attachMedia(el);
  } else {
    el.src = ep.url;
  }
  el.play().catch(() => {});
  vidWake();
  updateUI();
}
function vidStop() {
  const p = S.vid?.player;
  if (!p) return;
  if (!p.done) vidSavePos();
  S.vid.player = null;
  clearTimeout(p.hide);
  if (p.hls) { try { p.hls.destroy(); } catch {} p.hls = null; }
  p.el.pause();
  p.el.removeAttribute('src');
  p.el.load();
  p.box.remove();
  document.body.classList.remove('vid-play');
}
function vidClosePlayer() {
  vidStop();
  S.vid.k = 'play';
  sfx.back();
  renderVideos();
  updateUI();
}
function vidPaint() {
  const { el, box } = S.vid.player;
  box.querySelector('.vp-bar i').style.width = `${el.duration > 0 ? el.currentTime / el.duration * 100 : 0}%`;
  box.querySelector('.vp-time').textContent = `${vidClock(el.currentTime)} / ${vidClock(el.duration)}`;
  box.querySelector('.vp-vol').textContent = `${I18N.t('Volume')} ${Math.round(el.volume * 100)} %`;
  const icon = el.paused ? 'play' : 'pause', b = box.querySelector('[data-vp="toggle"]');
  if (b.dataset.icon !== icon) { b.dataset.icon = icon; b.innerHTML = ico(icon); if (el.paused) vidWake(); }
}
// commandes visibles, puis masquées après 3 s de lecture
function vidWake() {
  const p = S.vid?.player;
  if (!p) return;
  p.box.classList.add('on');
  clearTimeout(p.hide);
  p.hide = setTimeout(() => { if (!p.el.paused) p.box.classList.remove('on'); }, 3000);
}
function vidPlayerDo(what) {
  const p = S.vid.player;
  vidWake();
  if (what === 'toggle') { if (p.el.paused) p.el.play().catch(() => {}); else p.el.pause(); }
  if (what === 'prev' && p.i > 0) vidPlay(p.i - 1);
  if (what === 'next' && p.i < p.vid.episodes.length - 1) vidPlay(p.i + 1);
  if (what === 'close') vidClosePlayer();
}
function vidPlayerMove(btn) {
  const { el } = S.vid.player;
  vidWake();
  if (btn === 'LEFT' || btn === 'RIGHT') {
    if (el.duration > 0) el.currentTime = clamp(el.currentTime + (btn === 'LEFT' ? -10 : 10), 0, Math.max(0, el.duration - 1));
  } else {
    el.volume = clamp(Math.round(el.volume * 20 + (btn === 'UP' ? 1 : -1)) / 20, 0, 1);
    localStorage.setItem('vid-volume', el.volume);
  }
}

let vidTimer = null;
// Pagination au scroll de la grille : on n'affiche d'abord que VID_PAGE cartes
// (sinon rendre les ~6800 titres d'un coup gèle l'UI ~1 s), puis on AJOUTE les
// suivantes au fil du défilement via un IntersectionObserver — sans re-rendre
// toute la grille, donc sans à-coup.
const VID_PAGE = 120;
let vidIO = null;
function vidLoadMore() {
  const v = S.vid;
  if (!v || v.detail || v.picker || v.view === 'home') return;
  const list = vidViewList(v.view);
  const shown = v.shown || 0;
  if (shown >= list.length) { if (vidIO) { vidIO.disconnect(); vidIO = null; } const s = $('#videos .vd-sentinel'); if (s) s.remove(); return; }
  const next = list.slice(shown, shown + VID_PAGE);
  v.shown = shown + next.length;
  const grid = $('#videos .vd-grid');
  if (grid) grid.insertAdjacentHTML('beforeend', next.map((x) => vidCard(x, 'grid')).join(''));
  vidLazyImages(); // observe les posters des cartes ajoutées
  if (v.shown >= list.length) { if (vidIO) { vidIO.disconnect(); vidIO = null; } const s = $('#videos .vd-sentinel'); if (s) s.remove(); }
}
function vidSetupScroll() {
  if (vidIO) { vidIO.disconnect(); vidIO = null; }
  const sentinel = $('#videos .vd-sentinel');
  const root = $('#videos .bt-main');
  if (!sentinel || !root) return;
  vidIO = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) vidLoadMore(); }, { root, rootMargin: '600px 0px' });
  vidIO.observe(sentinel);
}
// Chargement paresseux des images : pose le poster (--img) seulement quand la
// carte entre (presque) dans la vue. À rappeler après chaque rendu/ajout.
let vidImgIO = null;
function vidLazyImages() {
  const root = $('#videos');
  if (!root) return;
  if (!vidImgIO) {
    vidImgIO = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const el = e.target, bg = el.dataset.bg;
        if (bg) { el.style.setProperty('--img', `url('${bg}')`); el.removeAttribute('data-bg'); }
        vidImgIO.unobserve(el);
      }
    }, { rootMargin: '400px' });
  }
  root.querySelectorAll('[data-bg]').forEach((el) => vidImgIO.observe(el));
}
function renderVideos() {
  const v = S.vid;
  if (!v || v.player) return;
  const el = $('#videos');
  if (vidIO) { vidIO.disconnect(); vidIO = null; } // réattaché plus bas si grille
  if (v.picker) return renderVidPicker();
  if (v.detail) return renderVidDetail();
  v.view = v.view || 'home';

  let body;
  if (v.access && !v.loading) {
    const st = v.access.status, blocked = st === 'bloque', refused = st === 'refuse';
    const title = blocked ? 'Accès aux vidéos bloqué' : refused ? 'Accès aux vidéos refusé' : 'Accès aux vidéos en attente';
    const msg = blocked ? 'Le propriétaire a bloqué cette installation.'
      : refused ? 'Le propriétaire a refusé cette installation.'
        : "Donne ce code au propriétaire pour qu'il autorise cette installation :";
    body = `<div class="sh-empty"><i>${ico(blocked || refused ? 'close' : 'film')}</i><h2>${esc(I18N.t(title))}</h2>
      <p>${esc(I18N.t(msg))}</p>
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

  el.innerHTML = `<div class="bt vd-bt">${v.videos.length ? renderVidRail() : ''}<main class="bt-main vd-main">${v.videos.length ? `<header class="bt-head"><b>${esc(v.name || I18N.t('Vidéos'))}</b></header>` : ''}${body}</main></div>`;
  const els = [...el.querySelectorAll('[data-k]')];
  if (!els.some((e) => e.dataset.k === v.k)) v.k = (els.find((e) => !e.dataset.k.startsWith('r:')) || els[0])?.dataset.k || null;
  vidFocusEl(false);
  if ($('#videos .vd-sentinel')) vidSetupScroll(); // pagination au scroll si grille
  vidLazyImages(); // posters chargés seulement quand visibles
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
  if (k === 'hero') { const f = vidFeatured(), g = f[S.vid.hero]; if (g) vidOpenDetail(g.id); return; }
  if (k.startsWith('v:')) { return vidOpenDetail(k.split(':')[1]); }
  if (k.startsWith('r:')) {
    const r = k.slice(2);
    if (r === 'exit') return closeVideos();
    if (r === 'search') return vidSearch();
    if (r === 'home') { S.vid.view = 'home'; S.vid.k = null; sfx.select(); renderVideos(); updateUI(); return; }
    if (r === 'all') { S.vid.view = 'all'; S.vid.k = null; sfx.select(); renderVideos(); updateUI(); return; }
  }
  if (k.startsWith('cat:') && k.endsWith(':grp')) { const c = k.slice(4, -4); S.vid.view = c; S.vid.k = null; sfx.select(); renderVideos(); updateUI(); return; }
  if (k === 'search') return vidSearch();
  if (k === 'url') return askVideoServer();
  if (k === 'recheck') return loadVideos(true);
  if (k === 'play') { const g = vidGame(S.vid.detail.id); sfx.select(); return vidPlay(vidNext(g)); }
  if (k.startsWith('ver:')) { const i = Number(k.slice(4)); const vid = S.vid.picker && vidGame(S.vid.picker.id); if (vid && vid.versions && vid.versions[i]) { sfx.select(); return vidOpenDetail(S.vid.picker.id, vid.versions[i].id); } return; }
  if (k.startsWith('season:')) { S.vid.detail.season = Number(k.slice(7)); sfx.select(); renderVideos(); updateUI(); return; }
  if (k.startsWith('ep:')) { sfx.select(); return vidPlay(Number(k.slice(3))); }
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
  if (v.player) return [
    { btn: 'A', label: 'Lecture / pause', act: () => vidPlayerDo('toggle') },
    { btn: 'LB', act: () => vidPlayerDo('prev') },
    { btn: 'RB', act: () => vidPlayerDo('next') },
    { btn: 'B', label: 'Retour', act: closeVideos },
  ];
  if (v.picker) return [
    { btn: 'A', label: 'Choisir', act: vidActivate },
    { btn: 'B', label: 'Retour', act: closeVideos },
  ];
  if (v.detail) return [
    vidGame(v.detail.id)?.episodes.length && { btn: 'A', label: 'Regarder', act: vidActivate },
    { btn: 'B', label: 'Retour', act: closeVideos },
  ].filter(Boolean);
  return [
    { btn: 'A', label: v.videos.length ? 'Ouvrir' : 'Configurer', act: vidActivate },
    v.videos.length && { btn: 'X', label: 'Rechercher', act: vidSearch },
    { btn: 'Y', label: 'Actualiser', act: () => loadVideos(true) },
    { btn: 'B', label: v.view && v.view !== 'home' ? 'Accueil' : 'Fermer', act: closeVideos },
  ].filter(Boolean);
}

document.addEventListener('click', (e) => {
  if (S.overlay !== 'videos' || !S.vid) return;
  if (S.vid.player) {
    const c = e.target.closest('[data-vp]'), bar = e.target.closest('.vp-bar'), { el } = S.vid.player;
    if (c) return vidPlayerDo(c.dataset.vp);
    if (bar) { const r = bar.getBoundingClientRect(); vidWake(); if (el.duration > 0) el.currentTime = (e.clientX - r.left) / r.width * el.duration; return; }
    if (e.target === el) vidPlayerDo('toggle');
    return;
  }
  const b = e.target.closest('#videos [data-k]');
  if (!b) return;
  S.vid.k = b.dataset.k;
  vidOpenKey(b.dataset.k);
});
document.addEventListener('mousemove', () => { if (S.vid?.player) vidWake(); });
window.addEventListener('beforeunload', () => vidSavePos());
