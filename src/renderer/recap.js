// Récap de l'année : une ouverture qui charge l'année, puis des chapitres qui défilent tout seuls.
// S.recap : { year, slides, i, paused, opening, data } quand la page est ouverte
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const SLIDE_MS = 7000; // doit correspondre à l'animation rc-fill de styles.css
const RETRO = { ps2: [2000, 'PlayStation 2'], gba: [2001, 'Game Boy Advance'], gamecube: [2001, 'GameCube'], wii: [2006, 'Wii'] }; // année de sortie des consoles
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const plural = (n, one, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
const hoursText = (s) => (s >= 3600 ? `${Math.floor(s / 3600)} h` : `${Math.max(1, Math.round(s / 60))} min`);
const share = (n, total) => (total ? Math.round((100 * n) / total) : 0);

async function openRecap(year) {
  if (S.busy) return;
  clearRecap();
  S.overlay = 'recap';
  const r = (S.recap = { year: year || null, slides: [], i: 0, paused: calm(), opening: true, data: null });
  document.body.classList.add('recap-on');
  $('#recap').classList.remove('hidden');
  $('#rc-bg').style.backgroundImage = '';
  $('#rc-intro').innerHTML = '';
  $('#rc-player').innerHTML = openingHtml();
  sfx.select();
  updateUI();
  try {
    // l'ouverture dure le temps du chargement : au moins 2,4 s, sauf si on la passe
    const load = api.recapGet(r.year);
    const [data] = await Promise.all([load, Promise.race([wait(calm() ? 0 : 2400), new Promise((ok) => { r.skip = ok; })])]);
    if (S.recap !== r) return;
    r.data = data;
    r.year = data.year;
    r.slides = recapSlides(data);
    r.opening = false;
    const top = data.games[0] && gameById(data.games[0].id);
    if (top) artFor(top).then((a) => { if (S.recap === r && (a.hero || a.cover)) $('#rc-bg').style.backgroundImage = `url(${JSON.stringify((a.hero || a.cover).url)})`; });
    renderRecap();
    showSlide(0);
  } catch (e) {
    if (S.recap !== r) return;
    toast(cleanErr(e), true);
    closeRecap();
  }
}
function clearRecap() {
  clearTimeout(S.recap?.timer);
  S.recap = null;
}
function closeRecap() {
  clearRecap();
  S.overlay = null;
  document.body.classList.remove('recap-on');
  $('#recap').classList.add('hidden');
  $('#rc-player').innerHTML = '';
  sfx.back();
  updateUI();
}
function openingHtml() {
  return `<div class="rc-open"><p class="rc-hud"><span>Game Launcher</span><span>Récap</span></p>
    <div class="rc-load">${ico('gamepad')}</div><p>Chargement de votre année…</p>
    <div class="rc-bar"><i></i></div><p class="rc-letters">${MONTHS.map((m) => `<span>${m[0].toUpperCase()}</span>`).join('')}</p></div>`;
}

// ---------- Chapitres ----------
function profileOf(d, total) {
  const part = (from, to) => share(d.hours.reduce((n, v, h) => n + ((from < to ? h >= from && h < to : h >= from || h < to) ? v : 0), 0), d.starts);
  const platforms = new Set(d.games.map((g) => gameById(g.id)?.source)).size;
  const retro = share(d.games.filter((g) => RETRO[gameById(g.id)?.source]).length, d.games.length);
  const top = share(d.games[0]?.time || 0, total);
  const night = part(22, 5), dawn = part(5, 9);
  if (d.starts >= 8 && night >= 40) return ['Noctambule', 'Quand tout le monde dort, votre manette se réveille.', `${night} % de vos parties lancées après 22 h`];
  if (d.starts >= 8 && dawn >= 40) return ['Lève-tôt', 'Une partie avant le café : la journée peut commencer.', `${dawn} % de vos parties lancées avant 9 h`];
  if (total >= 5 * 3600 && top >= 60) return ['Fidèle', 'Quand un jeu vous plaît, les autres attendent leur tour.', `${top} % de votre temps sur un seul jeu`];
  if (d.games.length >= 4 && retro >= 50) return ['Adepte du rétro', 'Les classiques d’abord, les nouveautés plus tard.', `${retro} % de jeux rétro`];
  if (platforms >= 4) return ['Touche-à-tout', 'Console, PC, cloud : tant que ça se joue, ça vous va.', `${platforms} plateformes différentes`];
  return ['Globe-trotter', 'Un nouveau monde à chaque partie, sans jamais défaire vos valises.', plural(d.games.length, 'jeu exploré', 'jeux explorés')];
}
function recapSlides(d) {
  const game = (x) => gameById(x.id);
  const games = d.games.filter(game);
  const n = games.length, total = games.reduce((t, g) => t + g.time, 0);
  const cover = (g, cls = '') => `<div class="rc-cover ${cls}" data-id="${esc(g.id)}"><div class="art none" data-art="cover">${noart(g)}</div></div>`;
  const out = [];
  const add = (name, theme, html) => out.push({ name, theme, html });
  if (!n) {
    add('C’est parti', 'fire', `<p class="rc-eye">Votre année ${d.year}</p><h2 class="huge">La page est encore blanche.</h2><p>Lancez un jeu, et votre récap commencera à s’écrire.</p>`);
    return out;
  }
  add('C’est parti', 'fire', `<p class="rc-eye">Votre année ${d.year}</p><h2 class="huge">Place à votre année.</h2>
    <p>${plural(n, 'jeu lancé', 'jeux lancés')}${total >= 60 ? `, ${hoursText(total)} de jeu` : ''}. On a regardé tout ça de plus près, et il y a des choses à dire.</p>`);

  const first = games.filter((g) => g.first).sort((a, b) => a.first - b.first)[0];
  const shown = games.slice(0, n >= 9 ? 9 : n >= 6 ? 6 : n >= 4 ? 4 : n);
  add('Vos jeux', 'dark', `<p class="rc-eye">Votre bibliothèque ${d.year}</p><h2><em>${plural(n, 'jeu', 'jeux')}</em>, une seule année</h2>
    <div class="rc-mosaic m${shown.length}">${shown.map((g, i) => `<div style="--i:${i}">${cover(game(g))}</div>`).join('')}</div>
    ${n > shown.length ? `<p>Et ${plural(n - shown.length, 'autre')} encore.</p>` : first ? `<p>Pour commencer : <b>${esc(game(first).name)}</b>.</p>` : ''}`);

  let record = '';
  const maxM = Math.max(...d.months.map((m) => m.games));
  if (maxM) {
    const best = d.months.reduce((b, m, i) => (m.games > d.months[b].games || (m.games === d.months[b].games && m.time > d.months[b].time) ? i : b), 0);
    record = MONTHS[best];
    const last = d.year === new Date().getFullYear() ? new Date().getMonth() : 11;
    add('Votre mois record', 'light', `<p class="rc-eye">Votre mois le plus gamer</p><h2 class="huge"><em>${MONTHS[best]}</em></h2>
      <div class="rc-chart">${d.months.slice(0, last + 1).map((m, i) => `<div class="${i === best ? 'top' : ''}" title="${MONTHS[i]} : ${plural(m.games, 'jeu', 'jeux')}"><i style="height:${(100 * m.games) / maxM}%"></i><span>${i + 1}</span></div>`).join('')}</div>
      <p><b>${plural(maxM, 'jeu différent', 'jeux différents')}</b> en un seul mois.</p>
      ${new Date(d.since).getFullYear() === d.year ? `<p class="rc-fine">Avant le ${new Date(d.since).getDate()} ${MONTHS[new Date(d.since).getMonth()]}, seule la dernière partie de chaque jeu est connue.</p>` : ''}`);
  }
  if (total >= 60) {
    const films = Math.round(total / 7200), nights = Math.round(total / 28800);
    add('Votre temps de jeu', 'night', `<p class="rc-eye">Vous avez joué</p><p class="rc-big">${hoursText(total)}</p>
      <h2>${nights >= 2 ? `soit ${nights} nuits de sommeil` : films >= 2 ? `soit ${films} films d’affilée` : 'et ce n’est qu’un début'}</h2>
      <p>${d.best ? `Votre plus grosse journée : le <b>${+d.best.day.slice(8)} ${MONTHS[+d.best.day.slice(5, 7) - 1]}</b>, avec ${hoursText(d.best.time)}.` : 'Sans aucun regret, évidemment.'}</p>`);
    const top = games[0], pct = share(top.time, total);
    add('Votre jeu de l’année', 'blue', `<p class="rc-eye">Votre jeu de l’année</p><h2>${esc(game(top).name)}</h2>
      <div class="rc-top">${cover(game(top), 'big')}<span class="rc-sticker">N° 1</span></div>
      <p><b>${hoursText(top.time)}</b>${n > 1 ? `, soit ${pct} % de votre temps de jeu.` : ' rien que pour lui.'}</p>`);
  }
  if (d.genres.length) {
    const sum = d.genres.reduce((t, g) => t + g.n, 0);
    add('Vos genres', 'fire', `<p class="rc-eye">Vos genres préférés</p><h2>Plutôt <em>${esc(d.genres[0].name)}</em></h2>
      <ol class="rc-rank">${d.genres.slice(0, 5).map((g, i) => `<li style="--i:${i}"><b>${i + 1}</b><span>${esc(g.name)}<i style="width:${(100 * g.n) / d.genres[0].n}%"></i></span><em>${share(g.n, sum)} %</em></li>`).join('')}</ol>
      <p class="rc-fine">D’après ${plural(d.genreGames, 'jeu', 'jeux')} dont le genre est connu.</p>`);
  }
  const by = {};
  for (const g of games) by[game(g).source] = (by[game(g).source] || 0) + 1;
  const plats = Object.entries(by).sort((a, b) => b[1] - a[1]).map(([id, c]) => ({ id, c, label: TABS.find((t) => t.id === id)?.label || 'PC', color: SOURCE_COLORS[id] || DEFAULT_COLOR }));
  add('Vos plateformes', 'dark', `<p class="rc-eye">Là où vous jouez</p><h2>Team <em>${esc(plats[0].label)}</em></h2>
    <div class="rc-split">${plats.map((p) => `<span style="flex:${p.c};background:${p.color}"></span>`).join('')}</div>
    <ul class="rc-legend">${plats.slice(0, 6).map((p) => `<li><i style="background:${p.color}"></i>${esc(p.label)}<b>${plural(p.c, 'jeu', 'jeux')}</b></li>`).join('')}</ul>
    <p>${plats.length > 1 ? `<b>${plats.length} plateformes</b> différentes en un an.` : 'Une seule plateforme, et aucun doute.'}</p>`);
  const retro = games.filter((g) => RETRO[game(g).source]).sort((a, b) => RETRO[game(a).source][0] - RETRO[game(b).source][0])[0];
  const old = !retro && d.oldest && gameById(d.oldest.id);
  if (retro) {
    const [since, name] = RETRO[game(retro).source];
    add('Votre retour en arrière', 'night', `<p class="rc-eye">La plus vieille console ressortie cette année date de</p><p class="rc-big">${since}</p>
      <div class="rc-top">${cover(game(retro))}</div><h2 class="small"><em>${name}</em></h2>
      <p>Rallumée pour <b>${esc(game(retro).name)}</b>, ${d.year - since} ans plus tard.</p>`);
  }
  if (old) {
    const age = d.year - d.oldest.year;
    add('Votre plus vieux jeu', 'night', `<p class="rc-eye">Le plus vieux jeu lancé cette année est sorti en</p><p class="rc-big">${d.oldest.year}</p>
      <div class="rc-top">${cover(old)}</div><h2 class="small"><em>${esc(old.name)}</em></h2>
      <p>${age > 0 ? `<b>${plural(age, 'an')}</b> plus tard, il tourne toujours.` : 'Que des nouveautés : vous vivez avec votre temps.'}</p>`);
  }
  const [title, text, why] = profileOf({ ...d, games }, total);
  add('Votre profil', 'light', `<p class="rc-eye">Votre profil ${d.year}</p><h2 class="huge"><em>${title}</em></h2><p>${text}</p><span class="rc-chip">${why}</span>`);
  const fav = S.games.filter((g) => g.favorite).length, never = S.games.filter((g) => !g.lastPlayed && !g.playtime).length;
  add('Vos chiffres', 'night', `<p class="rc-eye">En quelques chiffres</p><h2>Ce que dit votre étagère</h2><div class="rc-facts">
    ${[[S.games.length, 'jeux dans le lanceur'], [fav, 'favoris'], [never, 'jamais lancés. Ils vous attendent.']].map(([v, l], i) => `<div style="--i:${i}"><strong>${v}</strong><span>${l}</span></div>`).join('')}</div>`);
  const rows = [['Jeux lancés', n, 1], total >= 60 && ['Temps de jeu', hoursText(total), 1], total >= 60 && ['Jeu de l’année', game(games[0]).name],
    maxM && ['Mois record', record], ['Plateforme', plats[0].label], d.genres.length && ['Genre n° 1', d.genres[0].name], retro && ['Plus vieille console', RETRO[game(retro).source].slice().reverse().join(', ')], old && ['Plus vieux jeu', `${old.name} (${d.oldest.year})`]].filter(Boolean);
  const others = d.years.filter((y) => y !== d.year);
  add('En résumé', 'blue', `<div class="rc-sum" id="rc-sum"><h3><span>Mon année ${d.year}</span><em>${title}</em></h3>
    <dl>${rows.map(([k, v, hi]) => `<div class="${hi ? 'hi' : ''}"><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl><small>Game Launcher</small></div>
    <div class="rc-acts"><button data-r="save">${ico('image')} Enregistrer l’image</button><button data-r="replay">${ico('undo')} Revoir</button>${others.map((y) => `<button data-r="year" data-y="${y}">${y}</button>`).join('')}</div>`);
  return out;
}

// ---------- Affichage et défilement ----------
function renderRecap() {
  const r = S.recap;
  $('#rc-intro').innerHTML = `<p class="rc-kicker">Le récap ${r.year}</p><h1>Voici votre année gaming</h1>
    <p class="rc-lead">Vos jeux, votre temps de jeu, vos goûts et vos habitudes. Laissez défiler ou choisissez un chapitre.</p>
    <ol>${r.slides.map((s, i) => `<li><button data-s="${i}">${s.name}</button></li>`).join('')}</ol>
    <div class="rc-ctl"><button data-r="prev" aria-label="Précédent">${ico('back')}</button><span></span><button data-r="pause" aria-label="Pause"></button><button data-r="next" class="next" aria-label="Suivant">${ico('back')}</button></div>`;
  $('#rc-player').innerHTML = `<div class="rc-segs">${r.slides.map(() => '<span><i></i></span>').join('')}</div><div id="rc-slide"></div>`;
}
function showSlide(i) {
  const r = S.recap, s = r.slides[i];
  r.i = i;
  const el = $('#rc-slide');
  el.className = `rc-slide t-${s.theme}`;
  el.innerHTML = s.html;
  el.querySelectorAll('[data-id]').forEach((c) => paintArt(c, gameById(c.dataset.id)));
  document.querySelectorAll('#rc-intro [data-s]').forEach((b, k) => { b.className = k === i ? 'on' : k < i ? 'done' : ''; });
  document.querySelector('#rc-intro .on').scrollIntoView({ block: 'nearest' });
  $('#rc-intro .rc-ctl span').textContent = `${i + 1} / ${r.slides.length}`;
  r.left = SLIDE_MS;
  paintTimer(true);
}
// barre de progression en haut : le minuteur reprend là où la pause l'a laissé
function paintTimer(restart) {
  const r = S.recap, last = r.i === r.slides.length - 1;
  clearTimeout(r.timer);
  document.querySelectorAll('.rc-segs span').forEach((e, k) => {
    e.classList.toggle('done', k < r.i || (k === r.i && last));
    if (restart) { e.classList.remove('on'); e.offsetWidth; }
    e.classList.toggle('on', k === r.i && !last);
  });
  $('#recap').classList.toggle('paused', r.paused);
  const b = $('#rc-intro [data-r="pause"]');
  b.innerHTML = ico(r.paused ? 'play' : 'pause');
  b.setAttribute('aria-label', r.paused ? 'Reprendre' : 'Pause');
  if (!r.paused && !last) {
    r.from = performance.now();
    r.timer = setTimeout(() => { if (S.recap === r) showSlide(r.i + 1); }, r.left);
  }
  renderHints();
}
function togglePause() {
  const r = S.recap;
  if (!r.paused) r.left = Math.max(300, r.left - (performance.now() - r.from));
  r.paused = !r.paused;
  paintTimer(false);
}
function stepSlide(d) {
  const r = S.recap;
  if (r.opening) return r.skip?.();
  const i = clamp(r.i + d, 0, r.slides.length - 1);
  if (i === r.i) return;
  sfx.move();
  showSlide(i);
}
async function saveRecap() {
  const b = $('#rc-sum')?.getBoundingClientRect();
  if (!b) return;
  try {
    await Promise.all($('#rc-slide').getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {})));
    await api.recapSave({ x: b.x, y: b.y, width: b.width, height: b.height }, S.recap.year);
    toast('Image enregistrée dans Images › Game Launcher', false, 5000);
  } catch (e) {
    toast(cleanErr(e), true);
  }
}
function recapActions() {
  const r = S.recap;
  if (r.opening) return [{ btn: 'A', label: 'Passer', act: () => r.skip?.() }, { btn: 'B', label: 'Fermer', act: closeRecap }];
  const last = r.i === r.slides.length - 1;
  return [
    last ? { btn: 'A', label: 'Revoir', act: () => showSlide(0) } : { btn: 'A', label: 'Suivant', act: () => stepSlide(1) },
    last && r.slides.length > 1 && { btn: 'Y', label: 'Enregistrer l’image', act: saveRecap },
    !last && { btn: 'X', label: r.paused ? 'Reprendre' : 'Pause', act: togglePause },
    { btn: 'B', label: 'Fermer', act: closeRecap },
  ].filter(Boolean);
}
$('#recap').addEventListener('click', (e) => {
  const r = S.recap;
  if (!r) return;
  if (r.opening) return r.skip?.();
  const b = e.target.closest('button');
  if (b?.dataset.s) return showSlide(+b.dataset.s);
  if (b) return { prev: () => stepSlide(-1), next: () => stepSlide(1), pause: togglePause, save: saveRecap, replay: () => showSlide(0), year: () => openRecap(+b.dataset.y) }[b.dataset.r]?.();
  // dans le lecteur : moitié gauche pour revenir, moitié droite pour avancer
  const p = $('#rc-player').getBoundingClientRect();
  if (e.target.closest('#rc-player') && !e.target.closest('.rc-sum')) stepSlide(e.clientX < p.x + p.width * 0.35 ? -1 : 1);
});
