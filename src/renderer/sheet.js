// Fiche du jeu, affichée avant de le lancer : statistiques, captures et images, boutons.
// S.sheet : { id, row: 'btn' | 'media', bi, mi, view, info, ach, caps, btns, media }
const CLOUD_LINK = /xbox\.com\/.*\/play\//i;
const gameById = (id) => S.games.find((g) => g.id === id) || S.store.find((g) => g.id === id);

function openSheet(g = current()) {
  if (!g || S.busy) return;
  S.overlay = 'sheet';
  S.sheet = { id: g.id, row: 'btn', bi: 0, mi: 0, view: false, info: null, ach: null, caps: [] };
  document.body.classList.add('sheet-on');
  $('#sheet').classList.remove('hidden');
  $('#sheet-bg').style.backgroundImage = '';
  artFor(g).then((a) => {
    const img = a.hero || a.cover;
    if (img && S.sheet?.id === g.id) $('#sheet-bg').style.backgroundImage = `url(${JSON.stringify(img.url)})`;
  });
  sfx.select();
  renderSheet();
  updateUI();
  loadSheet();
}
// Chaque partie s'affiche dès qu'elle arrive : on peut lancer le jeu sans attendre
function loadSheet() {
  const s = S.sheet;
  const put = (key, p) => p.then((v) => { s[key] = v; }, (e) => { s[key] = key === 'ach' ? { error: cleanErr(e) } : s[key]; })
    .then(() => { if (S.sheet === s) renderSheet(); });
  return Promise.all([put('info', api.detailsInfo(s.id)), put('caps', api.detailsCaptures(s.id)), put('ach', api.detailsAchievements(s.id))]);
}
async function refreshSheet() {
  if (S.sheet.loading) return;
  const s = S.sheet;
  s.loading = true;
  sfx.select();
  renderSheet();
  await loadSheet();
  s.loading = false;
  if (S.sheet === s) renderSheet();
}
function closeSheet(silent) {
  S.overlay = null;
  S.sheet = null;
  document.body.classList.remove('sheet-on');
  $('#sheet').classList.add('hidden');
  $('#sheet-view').classList.add('hidden');
  if (!silent) sfx.back();
  updateUI();
}

function sheetButtons(g, s) {
  const leave = (fn) => () => { closeSheet(true); return fn(); };
  const label = S.running.has(g.id) ? 'Déjà lancé'
    : g.source === 'cloud' || CLOUD_LINK.test(g.link || '') ? 'Jouer avec le cloud'
    : g.source === 'console' ? 'Jouer à distance' : g.notInstalled ? 'Télécharger' : 'Jouer';
  return [
    { label, sub: g.lastPlayed ? `Dernière session : ${fmtDate(g.lastPlayed).toLowerCase()}` : '', main: true,
      act: () => (S.running.has(g.id) ? toast('Ce jeu est déjà lancé') : leave(() => (g.notInstalled ? installCurrent(g) : play(g.id)))()) },
    g.source === 'console' && { icon: 'install', label: 'Installer sur ma console', text: true, act: leave(() => consoleOpen('install')) },
    !g.notInstalled && { icon: g.favorite ? 'star-full' : 'star', label: g.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris', act: async () => { await toggleFav(g.id); renderSheet(); } },
    !g.notInstalled && { icon: 'gamepad', label: 'Voir le boîtier', act: leave(() => enterInspect(g)) },
    !g.notInstalled && { icon: 'edit', label: 'Modifier ce jeu', act: leave(() => openModal(g.id)) },
    (g.exePath || g.romPath || g.installDir) && { icon: 'folder-open', label: 'Ouvrir le dossier du jeu', act: () => api.openFolder(g.id) },
    s.info?.page && { icon: 'list', label: 'Détails du jeu', text: true, act: () => api.detailsPage(g.id) },
  ].filter(Boolean);
}
function statsHtml(g, s) {
  const a = s.ach || {};
  const bar = (n, max) => `<div class="sh-bar"><i style="width:${max ? (100 * n) / max : 0}%"></i></div>`;
  const pct = (n, max) => `<em>${Math.floor((100 * n) / max)} %</em>`;
  const time = Math.max(g.playtime || 0, a.playtime || 0);
  const need = { xbox: 'Pour voir vos succès, reliez votre compte Microsoft dans « Mes consoles Xbox ».', steam: 'Pour voir vos succès, enregistrez votre clé Steam dans les Paramètres.' }[a.need];
  return `<b class="sh-h">Vos statistiques de jeu</b>
    <small>Temps de jeu</small><p>${time ? fmtPlaytime(time) : g.lastPlayed ? 'Non mesuré' : 'Jamais lancé'}</p>
    ${a.maxScore ? `<small>Score du joueur</small><p><i class="sh-g">G</i>${a.score} / ${a.maxScore}${pct(a.score, a.maxScore)}</p>${bar(a.score, a.maxScore)}` : ''}
    ${a.total ? `<small>Succès</small><p>${ico('trophy')}${a.earned} / ${a.total}${a.maxScore ? '' : pct(a.earned, a.total)}</p>${a.maxScore ? '' : bar(a.earned, a.total)}`
      : `<small>Dernière session</small><p>${fmtDate(g.lastPlayed)}</p>`}
    ${a.recent?.length ? `<small>Succès récents</small><div class="sh-ach">${a.recent.map((r) => (r.icon ? `<img src="${esc(r.icon)}" title="${esc(r.name)}" alt="${esc(r.name)}">` : `<span title="${esc(r.name)}">${ico('trophy')}</span>`)).join('')}</div>` : ''}
    ${need || a.error ? `<div class="sh-note">${esc(need || a.error)}</div>` : ''}
    ${a.total ? `<button class="sh-refresh" id="sh-refresh">${ico('refresh')} ${s.loading ? 'Actualisation…' : 'Actualiser'}</button>` : ''}`;
}
function renderSheet() {
  const s = S.sheet, g = s && gameById(s.id);
  if (!g) return s && closeSheet(true);
  const i = s.info || {}, p = i.pegi;
  s.btns = sheetButtons(g, s);
  s.media = [...s.caps, ...(i.shots || []).map((m) => ({ ...m, shop: true }))];
  s.bi = Math.min(s.bi, s.btns.length - 1);
  if (!s.media.length) s.row = 'btn';
  s.mi = clamp(s.mi, 0, Math.max(0, s.media.length - 1));
  const where = g.source === 'cloud' || CLOUD_LINK.test(g.link || '') ? 'Cloud Gaming' : g.source === 'console' ? 'Sur console Xbox' : g.notInstalled ? 'Non installé' : TABS.find((t) => t.id === g.source)?.label || 'PC';
  const left = $('#sheet .sh-media')?.scrollLeft || 0; // garde la position quand une partie arrive
  $('#sheet-box').innerHTML = `
    <header class="sh-head">
      <h1>${esc(g.name)}<span>${esc([g.publisher || i.publisher, where].filter(Boolean).join(' • '))}</span></h1>
      <div class="sh-info">
        ${i.description ? `<p>${esc(i.description)}</p>` : ''}
        ${p ? `<div class="sh-pegi"><i class="p${p.age}"><b>${p.age}</b>PEGI</i><div><b>PEGI ${p.age}</b>${p.tags.length ? `<span>${esc(p.tags.join(', '))}</span>` : ''}${p.extras.length ? `<span class="ex">${esc(p.extras.join(', '))}</span>` : ''}</div></div>` : ''}
      </div>
    </header>
    <div class="sh-main">
      <div class="sh-cover"><div class="art none" data-art="cover">${noart(g)}</div></div>
      <section class="sh-card sh-stats">${statsHtml(g, s)}</section>
      <div class="sh-media ${s.media.length ? '' : 'none'}">
        <section class="sh-card"><b class="sh-h">Vos captures</b><p class="sh-text">${s.caps.length
          ? `${s.caps.length} capture${s.caps.length > 1 ? 's' : ''} de ce jeu sur ce PC.`
          : 'Lorsque vous prenez des captures d’écran de ce jeu, elles s’affichent ici.'}</p></section>
        ${s.media.map((m, n) => `<button class="sh-shot" data-m="${n}"><img src="${esc(m.thumb)}" alt="" loading="lazy">${m.shop ? '<span>Image du jeu</span>' : ''}</button>`).join('')}
      </div>
    </div>
    <nav class="sh-btns">${s.btns.map((b, n) => `<button class="${b.main ? 'main' : ''}" data-b="${n}" title="${esc(b.label)}" aria-label="${esc(b.label)}">${b.icon ? ico(b.icon) : ''}${
      b.main || b.text ? `<span>${esc(b.label)}${b.sub ? `<small>${esc(b.sub)}</small>` : ''}</span>` : ''}</button>`).join('')}</nav>`;
  $('#sheet .sh-media').scrollLeft = left;
  paintArt($('#sheet-box'), g);
  paintSheet(false);
}
// déplace seulement le cadre de sélection
function paintSheet(scroll = true) {
  const s = S.sheet;
  document.querySelectorAll('#sheet-box .foc').forEach((e) => e.classList.remove('foc'));
  const el = document.querySelector(s.row === 'btn' ? `#sheet-box [data-b="${s.bi}"]` : `#sheet-box [data-m="${s.mi}"]`);
  el?.classList.add('foc');
  if (scroll && s.row === 'media') el?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  $('#sheet-view').classList.toggle('hidden', !s.view);
  if (s.view) $('#sheet-view img').src = s.media[s.mi].url;
  renderHints();
}
function navSheet(btn) {
  const s = S.sheet, n = s.media.length;
  const was = `${s.row}${s.bi}/${s.mi}`;
  if (s.view) {
    s.mi = clamp(s.mi + ({ LEFT: -1, RIGHT: 1 }[btn] || 0), 0, n - 1);
  } else if (s.row === 'btn') {
    if (btn === 'UP' && n) { s.row = 'media'; }
    s.bi = clamp(s.bi + ({ LEFT: -1, RIGHT: 1 }[btn] || 0), 0, s.btns.length - 1);
  } else {
    // deux rangées remplies par colonnes ; la première case est la carte « Vos captures »
    const low = (s.mi + 1) % 2 === 1;
    if (btn === 'LEFT' && s.mi >= 2) s.mi -= 2;
    if (btn === 'RIGHT') s.mi = Math.min(n - 1, s.mi + 2);
    if (btn === 'UP' && low && s.mi > 0) s.mi -= 1;
    if (btn === 'DOWN') { if (!low && s.mi < n - 1) s.mi += 1; else s.row = 'btn'; }
  }
  if (was !== `${s.row}${s.bi}/${s.mi}`) sfx.move();
  paintSheet();
}
function sheetActions() {
  const s = S.sheet;
  if (s.view) return [{ btn: 'A', act: () => {} }, { btn: 'B', label: 'Fermer l’image', act: () => { s.view = false; sfx.back(); paintSheet(); } }];
  return [
    s.row === 'btn'
      ? { btn: 'A', label: s.btns[s.bi].label, act: () => s.btns[s.bi].act() }
      : { btn: 'A', label: 'Agrandir', act: () => { s.view = true; sfx.select(); paintSheet(); } },
    s.ach?.total && { btn: 'Y', label: 'Actualiser', act: refreshSheet },
    { btn: 'B', label: 'Retour', act: () => closeSheet() },
  ].filter(Boolean);
}
$('#sheet').addEventListener('click', (e) => {
  const s = S.sheet;
  if (!s) return;
  if (s.view) { s.view = false; return paintSheet(); }
  const b = e.target.closest('button');
  if (b?.id === 'sh-refresh') return refreshSheet();
  if (b?.dataset.b) { s.row = 'btn'; s.bi = +b.dataset.b; paintSheet(); return s.btns[s.bi].act(); }
  if (b?.dataset.m) { s.row = 'media'; s.mi = +b.dataset.m; s.view = true; return paintSheet(); }
  if (!e.target.closest('#sheet-box')) closeSheet(); // clic à côté de la fiche
});
$('#sheet').addEventListener('wheel', (e) => {
  const m = $('#sheet .sh-media');
  if (m) m.scrollLeft += e.deltaY || e.deltaX;
}, { passive: true });
