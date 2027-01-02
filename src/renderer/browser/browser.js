// Interface du navigateur de Game Launcher (fenêtre browser.js) : onglets, barre d'adresse, favoris, menu, panneaux.
// Les pages sont des vues posées sous cette interface ; quand un menu ou un panneau s'ouvre, la page est cachée et
// sa capture affichée derrière (bapi.overlay).
const $ = (s) => document.querySelector(s);
const t = (s) => (window.I18N ? I18N.t(s) : s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NEWTAB = 'gl:newtab';
const MENU_ICON = '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="12" cy="19" r="1.3"/></svg>';
const LOCK = '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const GLOBE = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>';
const STOP = ico('close');

let S = { tabs: [], bookmarks: [], downloads: [], settings: {}, recent: [] };
let ov = null;          // 'menu' | 'panel' | 'suggest' | null
let panel = null;       // 'history' | 'downloads' | 'bookmarks' | 'settings'
let sugg = [], suggIdx = -1, omniFocus = false;
let input = 'mouse';
const cur = () => S.tabs.find((x) => x.id === S.active);
const host = (u) => { try { return new URL(u).host.replace(/^www\./, ''); } catch { return u || ''; } };
const letter = (url) => { const p = host(url).split('.'); return esc(((p.length > 1 ? p[p.length - 2] : p[0])[0] || '?').toUpperCase()); }; // nom du site (wikipedia.org → W)
// icône du site, ou sa première lettre si elle ne se charge pas (data-fb : voir l'écouteur « error » plus bas)
const favImg = (f, url, cls = 'dot') => (f ? `<img src="${esc(f)}" alt="" data-fb="${letter(url)}" data-fbc="${cls}">` : `<span class="${cls}">${letter(url)}</span>`);
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img.tagName !== 'IMG') return;
  if (img.dataset.fb == null) { img.style.visibility = 'hidden'; return; }
  const sp = document.createElement('span');
  sp.className = img.dataset.fbc || 'dot';
  sp.textContent = img.dataset.fb;
  img.replaceWith(sp);
}, true);

// ---------- icônes fixes ----------
$('#newtab').innerHTML = ico('plus');
$('#b-back').innerHTML = ico('back');
$('#b-fwd').innerHTML = ico('back');
$('#b-home').innerHTML = ico('home');
$('#b-dl').insertAdjacentHTML('afterbegin', ico('download'));
$('#b-menu').innerHTML = MENU_ICON;
$('#p-close').innerHTML = ico('close');
$('#f-prev').innerHTML = ico('back');
$('#f-next').innerHTML = ico('back');
$('#f-close').innerHTML = ico('close');
document.querySelector('.f-ico').innerHTML = ico('search');
document.querySelector('#ntp-form .o-ico').innerHTML = ico('search');
document.querySelector('.ntp-logo .logo').innerHTML = ico('gamepad');

// ---------- hauteur de l'interface : la page commence dessous ----------
function syncTop() {
  const h = Math.round($('#chrome').getBoundingClientRect().height);
  document.documentElement.style.setProperty('--top', h + 'px');
  bapi.layout(h, $('#side').getBoundingClientRect().width);
  const o = $('#omni').getBoundingClientRect();
  document.documentElement.style.setProperty('--omni-left', o.left + 'px');
  document.documentElement.style.setProperty('--omni-width', o.width + 'px');
}
new ResizeObserver(syncTop).observe($('#chrome'));
addEventListener('resize', syncTop);

// ---------- menu de gauche de Game Launcher (absent si le navigateur est ouvert seul) ----------
function renderSide() {
  const el = $('#side'), list = S.menu?.items || [];
  if (S.menu?.accent) document.documentElement.style.setProperty('--accent', S.menu.accent); else document.documentElement.style.removeProperty('--accent');
  const html = list.map((m) => `${m.sep ? '<hr>' : ''}<button data-go="${esc(m.id)}" class="${m.id === 'web' ? 'on' : ''}" data-nav title="${esc(t(m.label))}" aria-label="${esc(t(m.label))}">${ico(m.icon)}</button>`).join('');
  if (html === el.last) return;
  const at = document.activeElement?.dataset?.go; // le bouton visé le reste
  el.innerHTML = el.last = html;
  if (at) el.querySelector(`[data-go="${CSS.escape(at)}"]`)?.focus();
  el.classList.toggle('hidden', !list.length);
  document.documentElement.style.setProperty('--side', list.length ? '68px' : '0px');
  syncTop();
}
function focusSide() {
  if (!S.menu) return;
  if (ov) closeOverlay(false);
  if (OSK.open) oskClose(false);
  $('#side .on')?.focus();
  renderHints();
}
function leaveSide() {
  document.activeElement?.blur();
  if (cur()?.url === NEWTAB) $('#ntp-input').focus(); else bapi.tab('focusPage');
}
$('#side').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    const all = [...document.querySelectorAll('#side button')];
    all[all.indexOf(document.activeElement) + (e.key === 'ArrowUp' ? -1 : 1)]?.focus();
  } else if (e.key === 'ArrowRight' || e.key === 'Escape') { e.preventDefault(); leaveSide(); }
});

// ---------- rendu ----------
function render() {
  document.body.classList.toggle('console', !!S.consoleMode);
  document.body.classList.toggle('full', !!(S.consoleMode || S.fullscreen));
  document.body.classList.toggle('nobar', !S.settings.bar);
  renderSide();
  renderWin();
  renderTabs();
  const tb = cur();
  const nt = !tb || tb.url === NEWTAB;
  $('#b-back').disabled = !tb?.canBack;
  $('#b-fwd').disabled = !tb?.canForward;
  $('#b-reload').innerHTML = tb?.loading ? STOP : ico('refresh');
  $('#b-reload').title = t(tb?.loading ? 'Arrêter' : 'Actualiser (F5)');
  if (!omniFocus) $('#o-input').value = nt ? '' : tb.url;
  const secure = !nt && /^https:/.test(tb.url);
  $('#o-lock').innerHTML = nt ? ico('search') : secure ? LOCK : GLOBE;
  $('#o-lock').className = 'o-ico' + (secure ? ' secure' : '');
  $('#o-lock').title = nt ? '' : t(secure ? 'Connexion sécurisée' : 'Connexion non sécurisée');
  $('#o-star').innerHTML = ico(tb?.bookmarked ? 'star-full' : 'star');
  $('#o-star').classList.toggle('on', !!tb?.bookmarked);
  $('#o-star').classList.toggle('hidden', nt);
  const z = tb?.zoom || 1;
  $('#o-zoom').classList.toggle('hidden', Math.abs(z - 1) < 0.001 || nt);
  $('#o-zoom').textContent = Math.round(z * 100) + ' %';
  renderBar();
  renderDlButton();
  $('#ntp').classList.toggle('hidden', !nt);
  if (nt) renderNtp();
  if (ov === 'menu') renderMenu();
  if (ov === 'panel') renderPanel();
  renderHints();
}

function renderTabs() {
  const box = $('#tabs');
  const w = box.parentElement.clientWidth - 260;
  const narrow = S.tabs.length * 120 > w;
  box.innerHTML = S.tabs.map((x) => {
    const fav = x.loading ? '<span class="spin"></span>' : x.url === NEWTAB ? ico('gamepad') : x.favicon ? `<img src="${esc(x.favicon)}" alt="">` : GLOBE;
    const snd = x.audible || x.muted ? `<span class="snd" data-mute="${x.id}" title="${esc(t(x.muted ? 'Réactiver le son' : 'Couper le son'))}">${ico(x.muted ? 'mute' : 'sound')}</span>` : '';
    return `<div class="tab${x.id === S.active ? ' on' : ''}${narrow ? ' narrow' : ''}" role="tab" data-tab="${x.id}" title="${esc(x.title)}" data-nav tabindex="-1">
      <span class="fav">${fav}</span><span class="ttl">${esc(x.url === NEWTAB ? t('Nouvel onglet') : x.title)}</span>${snd}<span class="x" data-close="${x.id}" title="${esc(t('Fermer l’onglet (Ctrl+W)'))}">${ico('close')}</span></div>`;
  }).join('');
}

function renderBar() {
  const bar = $('#bar');
  bar.dataset.empty = t('Ajoutez des favoris avec l’étoile de la barre d’adresse');
  bar.innerHTML = S.bookmarks.map((b) => `<button class="bm" data-open="${esc(b.url)}" title="${esc(b.title + '\n' + b.url)}" data-nav>${favImg(b.favicon, b.url)}<span>${esc(b.title || host(b.url))}</span></button>`).join('');
}

function renderDlButton() {
  const act = S.downloads.filter((d) => d.state === 'progressing');
  const btn = $('#b-dl');
  btn.classList.toggle('busy', act.length > 0);
  const got = act.reduce((a, d) => a + d.received, 0), tot = act.reduce((a, d) => a + (d.total || 0), 0);
  btn.style.setProperty('--p', tot ? Math.round((100 * got) / tot) : 30);
  btn.classList.toggle('hidden', !S.downloads.length && !S.consoleMode && false);
}

function renderNtp() {
  $('#ntp-fav-title').textContent = t('Favoris');
  $('#ntp-recent-title').textContent = t('Récemment visités');
  $('#ntp-input').placeholder = t(`Rechercher avec ${S.searchName || 'Google'} ou saisir une adresse`);
  $('#ntp-tiles').innerHTML = S.bookmarks.slice(0, 16).map((b) => `<button class="tile" data-open="${esc(b.url)}" title="${esc(b.url)}" data-nav>
      <span class="tic">${b.favicon ? `<img src="${esc(b.favicon)}" alt="" data-fb="${letter(b.url)}" data-fbc="tl">` : letter(b.url)}</span><span>${esc(b.title || host(b.url))}</span></button>`).join('')
    + `<button class="tile add" data-act="addfav" data-nav><span class="tic">${ico('plus')}</span><span>${esc(t('Ajouter'))}</span></button>`;
  $('#ntp-recent').innerHTML = S.recent.length ? S.recent.map((h) => `<button class="row" data-open="${esc(h.url)}" data-nav>${favImg(null, h.url)}<span class="rt"><b>${esc(h.title || h.url)}</b><small>${esc(host(h.url))}</small></span><span class="when">${esc(when(h.t))}</span></button>`).join('')
    : `<p class="empty">${esc(t('Les pages visitées apparaîtront ici.'))}</p>`;
}
function when(ts) {
  const d = new Date(ts), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(I18N.locale(), { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString(I18N.locale(), { day: 'numeric', month: 'short' });
}

// ---------- menus et panneaux (page cachée derrière) ----------
async function openOverlay(kind) {
  if (ov === kind) return;
  const wasOpen = !!ov;
  ov = kind;
  if (!wasOpen) {
    const shot = await bapi.overlay(true);
    if (ov !== kind) return;
    const el = $('#shot');
    if (shot) { el.style.backgroundImage = `url("${shot}")`; el.classList.remove('hidden'); } else el.classList.add('hidden');
  }
  $('#menu').classList.toggle('hidden', kind !== 'menu');
  $('#panel').classList.toggle('hidden', kind !== 'panel');
  $('#suggest').classList.toggle('hidden', kind !== 'suggest');
  renderHints();
}
function closeOverlay(focusPage = true) {
  if (!ov) return;
  ov = null;
  panel = null;
  for (const id of ['#menu', '#panel', '#suggest', '#shot']) $(id).classList.add('hidden');
  bapi.overlay(false);
  if (!focusPage) bapi.tab('noop');
  renderHints();
}

function menuItems() {
  const tb = cur();
  const z = Math.round((tb?.zoom || 1) * 100);
  return [
    { icon: 'plus', label: 'Nouvel onglet', key: 'Ctrl+T', act: () => { closeOverlay(); bapi.tab('new'); } },
    { sep: true },
    { icon: 'list', label: 'Historique', key: 'Ctrl+H', act: () => openPanel('history') },
    { icon: 'download', label: 'Téléchargements', key: 'Ctrl+J', act: () => openPanel('downloads') },
    { icon: 'star', label: 'Favoris', act: () => openPanel('bookmarks') },
    { sep: true },
    { zoom: true, label: 'Zoom', value: z + ' %' },
    { icon: 'search', label: 'Rechercher dans la page', key: 'Ctrl+F', act: () => { closeOverlay(); openFind(); } },
    { icon: 'image', label: 'Imprimer…', key: 'Ctrl+P', act: () => { closeOverlay(); bapi.tab('print'); } },
    { icon: 'books', label: 'Barre de favoris', on: S.settings.bar, key: 'Ctrl+Maj+B', act: () => bapi.settings({ bar: !S.settings.bar }) },
    !S.consoleMode && { icon: S.fullscreen ? 'shrink' : 'expand', label: S.fullscreen ? 'Quitter le plein écran' : 'Plein écran', key: 'F11', act: () => { closeOverlay(); bapi.win('fullscreen'); } },
    { sep: true },
    { icon: 'gear', label: 'Paramètres', act: () => openPanel('settings') },
    { icon: 'key', label: 'Outils de développement', key: 'F12', act: () => { closeOverlay(); bapi.tab('devtools'); } },
    { sep: true },
    { icon: 'close', label: 'Fermer le navigateur', act: () => bapi.win('close') },
  ].filter(Boolean);
}
function renderMenu() {
  const list = menuItems();
  $('#menu').innerHTML = list.map((m, i) => m.sep ? '<div class="msep"></div>'
    : m.zoom ? `<div class="mzoom"><span class="mic">${ico('search')}</span><span class="ml">${esc(t('Zoom'))}</span><button class="ib small" data-zoom="-1" data-nav title="Ctrl+-">${ico('minus')}</button><b>${esc(m.value)}</b><button class="ib small" data-zoom="1" data-nav title="Ctrl++">${ico('plus')}</button><button class="ib small" data-zoom="0" data-nav title="${esc(t('Taille normale (Ctrl+0)'))}">${ico('refresh')}</button></div>`
    : `<button class="mi${m.on ? ' on' : ''}" data-mi="${i}" data-nav role="menuitem"><span class="mic">${ico(m.on ? 'check' : m.icon)}</span><span class="ml">${esc(t(m.label))}</span>${m.key ? `<kbd>${esc(m.key)}</kbd>` : ''}</button>`).join('');
}
async function toggleMenu() {
  if (ov === 'menu') return closeOverlay();
  renderMenu();
  await openOverlay('menu');
  if (input === 'pad') $('#menu .mi')?.focus();
}

async function openPanel(kind) {
  panel = kind;
  await openOverlay('panel');
  renderPanel(true);
}
async function renderPanel(first) {
  const body = $('#p-body');
  const title = { history: 'Historique', downloads: 'Téléchargements', bookmarks: 'Favoris', settings: 'Paramètres du navigateur' }[panel];
  $('#p-title').textContent = t(title);
  if (panel === 'history') {
    if (first) body.innerHTML = `<label class="p-search">${ico('search')}<input id="h-q" data-nav placeholder="${esc(t('Rechercher dans l’historique'))}"></label>
      <div class="p-actions"><button class="btn danger" data-act="hclear" data-nav>${esc(t('Effacer l’historique'))}</button></div><div id="h-list"></div>`;
    const q = $('#h-q')?.value || '';
    const list = await bapi.history(q);
    let day = '';
    $('#h-list').innerHTML = list.length ? list.map((h) => {
      const d = new Date(h.t).toLocaleDateString(I18N.locale(), { weekday: 'long', day: 'numeric', month: 'long' });
      const head = d !== day ? `<div class="p-day">${esc(d)}</div>` : '';
      day = d;
      return head + `<button class="row" data-open="${esc(h.url)}" data-nav>${favImg(null, h.url)}<span class="rt"><b>${esc(h.title || h.url)}</b><small>${esc(h.url)}</small></span><span class="when">${esc(new Date(h.t).toLocaleTimeString(I18N.locale(), { hour: '2-digit', minute: '2-digit' }))}</span></button>`;
    }).join('') : `<p class="empty">${esc(t('Aucune page'))}</p>`;
    if (first && input !== 'pad') $('#h-q').focus();
  } else if (panel === 'downloads') {
    body.innerHTML = `<div class="p-actions"><button class="btn" data-act="dfolder" data-nav>${esc(t('Ouvrir le dossier Téléchargements'))}</button>${S.downloads.length ? `<button class="btn" data-act="dclear" data-nav>${esc(t('Effacer la liste'))}</button>` : ''}</div>`
      + (S.downloads.length ? S.downloads.map((d) => {
        const pct = d.total ? Math.floor((100 * d.received) / d.total) : 0;
        const st = { progressing: d.total ? `${pct} % · ${size(d.received)} / ${size(d.total)}` : size(d.received), paused: t('En pause'), completed: size(d.total || d.received), cancelled: t('Annulé'), interrupted: t('Interrompu') }[d.state] || '';
        const acts = d.state === 'completed' ? `<button class="btn" data-dl="open" data-id="${d.id}" data-nav>${esc(t('Ouvrir'))}</button><button class="btn" data-dl="show" data-id="${d.id}" data-nav>${esc(t('Afficher dans le dossier'))}</button>`
          : d.state === 'progressing' || d.state === 'paused' ? `<button class="btn" data-dl="pause" data-id="${d.id}" data-nav>${esc(t(d.state === 'paused' ? 'Reprendre' : 'Pause'))}</button><button class="btn danger" data-dl="cancel" data-id="${d.id}" data-nav>${esc(t('Annuler'))}</button>` : '';
        return `<div class="dl"><b>${esc(d.name)}</b>${d.state === 'progressing' || d.state === 'paused' ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ''}<small>${esc(st)}</small>${acts ? `<div class="acts">${acts}</div>` : ''}</div>`;
      }).join('') : `<p class="empty">${esc(t('Aucun téléchargement'))}</p>`);
  } else if (panel === 'bookmarks') {
    body.innerHTML = S.bookmarks.length ? S.bookmarks.map((b) => `<div class="row" data-nav-row><button class="row" style="padding:0;border:0" data-open="${esc(b.url)}" data-nav>${favImg(b.favicon, b.url)}<span class="rt"><b>${esc(b.title)}</b><small>${esc(b.url)}</small></span></button><button class="ib small rx" data-unfav="${esc(b.url)}" data-nav title="${esc(t('Retirer des favoris'))}">${ico('close')}</button></div>`).join('')
      : `<p class="empty">${esc(t('Aucun favori : utilisez l’étoile de la barre d’adresse.'))}</p>`;
  } else if (panel === 'settings') {
    const st = S.settings;
    body.innerHTML = `<div class="set"><b>${esc(t('Moteur de recherche'))}</b><small>${esc(t('Utilisé par la barre d’adresse'))}</small><div class="chips">${S.engines.map((e) => `<button class="chip${st.search === e.id ? ' on' : ''}" data-engine="${e.id}" data-nav>${esc(e.name)}</button>`).join('')}</div></div>
      <div class="set"><b>${esc(t('Page d’accueil'))}</b><small>${esc(t('Vide : la page Nouvel onglet de Game Launcher'))}</small><input type="text" id="s-home" data-nav value="${esc(st.home || '')}" placeholder="https://…"></div>
      <div class="set"><b>${esc(t('Barre de favoris'))}</b><small>${esc(t('Sous la barre d’adresse'))}</small><div class="chips"><button class="chip${st.bar ? ' on' : ''}" data-bar="1" data-nav>${esc(t('Afficher'))}</button><button class="chip${!st.bar ? ' on' : ''}" data-bar="0" data-nav>${esc(t('Masquer'))}</button></div></div>
      <div class="set"><b>${esc(t('Données de navigation'))}</b><small>${esc(t('Historique, cookies, connexions aux sites et cache'))}</small><div class="chips"><button class="btn" data-act="hclear" data-nav>${esc(t('Effacer l’historique'))}</button><button class="btn danger" data-act="allclear" data-nav>${esc(t('Tout effacer'))}</button></div></div>`;
  }
  if (first && input === 'pad') $('#p-body [data-nav]')?.focus();
}
const size = (n) => { if (!n) return '0 o'; const u = I18N.lang === 'fr' ? ['o', 'Ko', 'Mo', 'Go'] : ['B', 'KB', 'MB', 'GB']; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; } return `${n.toLocaleString(I18N.locale(), { maximumFractionDigits: i > 1 ? 1 : 0 })} ${u[i]}`; };

// ---------- barre d'adresse ----------
const omni = $('#o-input');
omni.addEventListener('focus', () => { omniFocus = true; $('#omni').classList.add('focus'); setTimeout(() => omni.select(), 0); });
omni.addEventListener('blur', () => { setTimeout(() => { if (document.activeElement === omni) return; omniFocus = false; $('#omni').classList.remove('focus'); if (ov === 'suggest') closeOverlay(false); render(); }, 120); });
omni.addEventListener('input', async () => {
  const q = omni.value;
  sugg = q.trim() ? await bapi.suggest(q) : [];
  suggIdx = -1;
  if (omni.value !== q) return;
  if (sugg.length || q.trim()) { renderSuggest(); await openOverlay('suggest'); } else if (ov === 'suggest') closeOverlay(false);
});
function renderSuggest() {
  const q = omni.value.trim();
  const rows = [{ kind: 'search', title: q, url: null }, ...sugg];
  $('#suggest').innerHTML = rows.map((s, i) => `<button class="row${i === suggIdx + 1 && suggIdx >= 0 ? ' sel' : ''}" data-sugg="${i}">${s.kind === 'search' ? `<span class="dot">${ico('search')}</span><span class="rt"><b>${esc(q)}</b><small>${esc(t(`Rechercher avec ${S.searchName}`))}</small></span>`
    : `${favImg(s.favicon, s.url)}<span class="rt"><b>${esc(s.title || s.url)}</b><small>${esc(s.url)}</small></span>${s.kind === 'bookmark' ? `<span class="when">${ico('star-full')}</span>` : ''}`}</button>`).join('');
}
omni.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (ov !== 'suggest') return;
    e.preventDefault();
    suggIdx = Math.max(-1, Math.min(sugg.length - 1, suggIdx + (e.key === 'ArrowDown' ? 1 : -1)));
    renderSuggest();
    if (suggIdx >= 0) omni.value = sugg[suggIdx].url;
  } else if (e.key === 'Enter') {
    e.preventDefault();
    go(omni.value);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    omni.value = cur()?.url === NEWTAB ? '' : cur()?.url || '';
    if (ov === 'suggest') closeOverlay();
    omni.blur();
    bapi.tab('focusPage');
  }
});
function go(text, newTab) {
  const v = String(text || '').trim();
  if (!v) return;
  if (ov) closeOverlay();
  omni.blur();
  omniFocus = false;
  bapi.tab(newTab ? 'new' : 'navigate', v);
}
$('#ntp-form').addEventListener('submit', (e) => { e.preventDefault(); go($('#ntp-input').value); $('#ntp-input').value = ''; });

document.addEventListener('focusout', (e) => {
  if (OSK.open && OSK.target === e.target) setTimeout(() => { if (OSK.open && OSK.target === e.target && document.activeElement !== e.target) oskClose(false); }, 150);
});

// ---------- recherche dans la page ----------
function openFind() {
  $('#findbar').classList.remove('hidden');
  $('#f-input').focus();
  $('#f-input').select();
  if ($('#f-input').value) bapi.tab('find', { text: $('#f-input').value });
}
function closeFind() {
  $('#findbar').classList.add('hidden');
  $('#f-count').textContent = '';
  bapi.tab('findStop');
  bapi.tab('focusPage');
}
$('#f-input').addEventListener('input', () => { const v = $('#f-input').value; if (v) bapi.tab('find', { text: v }); else { bapi.tab('findStop'); $('#f-count').textContent = ''; } });
$('#f-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); bapi.tab('find', { text: $('#f-input').value, forward: !e.shiftKey, next: true }); }
  else if (e.key === 'Escape') { e.preventDefault(); closeFind(); }
});
bapi.onFound((r) => { $('#f-count').textContent = r.matches ? `${r.active} / ${r.matches}` : t('Aucun résultat'); });

// ---------- clics ----------
document.addEventListener('mousedown', (e) => {
  input = 'mouse';
  document.body.classList.remove('pad');
  const tab = e.target.closest('[data-tab]');
  if (tab && e.button === 1) { e.preventDefault(); bapi.tab('close', +tab.dataset.tab); }
});
document.addEventListener('auxclick', (e) => { const b = e.target.closest('[data-open]'); if (b && e.button === 1) { e.preventDefault(); bapi.tab('new', b.dataset.open); } });
document.addEventListener('click', (e) => {
  const el = e.target;
  const q = (sel) => el.closest(sel);
  let x;
  if ((x = q('[data-go]'))) { if (ov) closeOverlay(false); return x.dataset.go === 'web' ? leaveSide() : bapi.go(x.dataset.go); }
  if ((x = q('[data-close]'))) { e.stopPropagation(); return bapi.tab('close', +x.dataset.close); }
  if ((x = q('[data-mute]'))) { e.stopPropagation(); return bapi.tab('mute', +x.dataset.mute); }
  if ((x = q('[data-tab]'))) { if (ov) closeOverlay(); return bapi.tab('activate', +x.dataset.tab); }
  if ((x = q('[data-open]'))) { const u = x.dataset.open; if (e.ctrlKey) return bapi.tab('new', u); if (ov) closeOverlay(); return bapi.tab('navigate', u); }
  if ((x = q('[data-sugg]'))) { const i = +x.dataset.sugg; return go(i === 0 ? omni.value : sugg[i - 1].url); }
  if ((x = q('[data-mi]'))) { const m = menuItems()[+x.dataset.mi]; m?.act(); if (ov === 'menu') renderMenu(); return; }
  if ((x = q('[data-zoom]'))) { bapi.tab('zoom', +x.dataset.zoom); return; }
  if ((x = q('[data-unfav]'))) return bapi.bookmark('remove', x.dataset.unfav);
  if ((x = q('[data-engine]'))) return bapi.settings({ search: x.dataset.engine });
  if ((x = q('[data-bar]'))) return bapi.settings({ bar: x.dataset.bar === '1' });
  if ((x = q('[data-dl]'))) return bapi.download(x.dataset.dl, +x.dataset.id);
  if ((x = q('[data-act]'))) {
    const a = x.dataset.act;
    if (a === 'hclear') { bapi.historyClear('history'); toast(t('Historique effacé')); if (panel === 'history') setTimeout(() => renderPanel(), 100); }
    else if (a === 'allclear') { bapi.historyClear('all'); toast(t('Données de navigation effacées')); }
    else if (a === 'dfolder') bapi.download('folder');
    else if (a === 'dclear') bapi.download('clear');
    else if (a === 'addfav') { omni.focus(); toast(t('Ouvrez la page, puis touchez l’étoile de la barre d’adresse')); }
    return;
  }
  if (el.closest('#newtab')) return bapi.tab('new');
  if (el.closest('#b-back')) return bapi.tab('back');
  if (el.closest('#b-fwd')) return bapi.tab('forward');
  if (el.closest('#b-reload')) return bapi.tab(cur()?.loading ? 'stop' : 'reload');
  if (el.closest('#b-home')) return bapi.tab('home');
  if (el.closest('#o-star')) return bapi.bookmark('toggle');
  if (el.closest('#o-zoom')) return bapi.tab('zoom', 0);
  if (el.closest('#b-dl')) return ov === 'panel' && panel === 'downloads' ? closeOverlay() : openPanel('downloads');
  if (el.closest('#b-menu')) return toggleMenu();
  if (el.closest('#p-close')) return closeOverlay();
  if (el.closest('#f-prev')) return bapi.tab('find', { text: $('#f-input').value, forward: false, next: true });
  if (el.closest('#f-next')) return bapi.tab('find', { text: $('#f-input').value, next: true });
  if (el.closest('#f-close')) return closeFind();
  if ((x = q('[data-win]'))) return bapi.win(x.dataset.win);
  if (ov && (el === $('#shot') || el === $('#content'))) closeOverlay();
});
$('#shot').addEventListener('mousedown', () => closeOverlay());
document.addEventListener('dblclick', (e) => { if (e.target.closest('.drag') || e.target.id === 'tabs') bapi.tab('new'); });
document.addEventListener('input', (e) => {
  if (e.target.id === 'h-q') renderPanel();
});
document.addEventListener('change', (e) => { if (e.target.id === 's-home') bapi.settings({ home: e.target.value.trim() }); });
document.addEventListener('keydown', (e) => {
  if (input !== 'key' && !['Shift', 'Control', 'Alt'].includes(e.key)) { input = 'key'; document.body.classList.remove('pad'); }
  if (e.key === 'Escape' && ov && document.activeElement !== omni) { e.preventDefault(); closeOverlay(); }
  if (e.key === 'Enter' && e.target.id === 's-home') e.target.blur();
});

let toastTimer = 0;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

// ---------- commandes de la fenêtre (raccourcis, manette des pages) ----------
// barre d'adresse (ou champ du nouvel onglet) ; à la manette, avec le clavier à l'écran
function focusAddress() {
  if (ov && ov !== 'suggest') closeOverlay(false);
  const el = cur()?.url === NEWTAB ? $('#ntp-input') : omni;
  el.focus();
  if (input === 'pad') oskOpen(el, 'url'); else if (OSK.open) oskClose(false);
}
bapi.onCmd((c) => {
  if (c.startsWith('pad:')) { c = c.slice(4); if (input !== 'pad') { input = 'pad'; document.body.classList.add('pad'); } }
  if (c.startsWith('keyboard:')) { if (ov) closeOverlay(false); oskOpen('page', c.slice(9)); return; }
  if (c === 'omnibox') focusAddress();
  else if (c === 'find') openFind();
  else if (c === 'history' || c === 'downloads') openPanel(c);
  else if (c === 'menu') toggleMenu();
  else if (c === 'newtab') bapi.tab('new');
  else if (c === 'side') focusSide();
});
bapi.onFocus((w) => { if (w === 'omnibox') setTimeout(() => $('#ntp-input')?.focus(), 30); });
bapi.onDownload((name) => { toast(t(`Téléchargement : ${name}`)); $('#b-dl').classList.remove('flash'); void $('#b-dl').offsetWidth; $('#b-dl').classList.add('flash'); });
bapi.onHtmlFull((on) => document.body.classList.toggle('htmlfull', on));
bapi.onState((s) => { S = s; render(); if (typeof OSK !== 'undefined' && OSK.open && OSK.target === 'page' && S.active !== OSK.tab) oskClose(false); });

// ---------- en haut à droite : boutons de la fenêtre, ou heure (plein écran, sans bouton de fermeture) ----------
function renderWin() {
  const box = $('#winbtns');
  if (!S.consoleMode && !S.fullscreen) {
    if (/Mac/.test(navigator.platform)) return; // boutons du système, à gauche
    const html = [['min', 'Réduire', 'M5 12h14'], ['max', S.maximized ? 'Restaurer' : 'Agrandir', S.maximized ? 'M8 8V5h11v11h-3M5 8h11v11H5z' : 'M5 5h14v14H5z'], ['close', 'Fermer', 'M6 6l12 12M18 6L6 18']]
      .map(([k, label, d]) => `<button class="wb ${k}" data-win="${k}" title="${esc(t(label))}" aria-label="${esc(t(label))}"><svg viewBox="0 0 24 24"><path d="${d}"/></svg></button>`).join('');
    if (html !== box.last) box.innerHTML = box.last = html;
    return;
  }
  box.last = null;
  const now = new Date();
  box.innerHTML = `<span class="clock">${now.toLocaleTimeString(I18N.locale(), { hour: '2-digit', minute: '2-digit' })}</span>`;
}
setInterval(renderWin, 15000);

// ---------- manette (quand l'interface a le focus : nouvel onglet, menus, panneaux) ----------
const KEYCAP = { A: 'Entrée', B: 'Échap', Y: 'Ctrl+L', X: 'Ctrl+T', LB: 'Ctrl+Maj+Tab', RB: 'Ctrl+Tab', MENU: '⋮' };
const PADCAP = { A: 'A', B: 'B', Y: 'Y', X: 'X', LB: 'LB', RB: 'RB', MENU: '☰', VIEW: '⧉' };
const glyph = (b) => `<span class="glyph g-${b}">${esc((input === 'key' ? KEYCAP : PADCAP)[b] || b)}</span>`;
function renderHints() {
  const h = $('#hints');
  if (input !== 'pad') { h.classList.add('hidden'); return; }
  const page = !ov && cur()?.url !== NEWTAB;
  h.innerHTML = page
    ? `<span>${glyph('A')} ${esc(t('Clic'))}</span><span>${glyph('B')} ${esc(t('Précédent'))}</span><span>${glyph('LB')}${glyph('RB')} ${esc(t('Onglets'))}</span><span>${glyph('Y')} ${esc(t('Adresse'))}</span><span>${glyph('MENU')} ${esc(t('Menu'))}</span>`
    : `<span>${glyph('A')} ${esc(t('Valider'))}</span><span>${glyph('B')} ${esc(ov ? t('Fermer') : t('Précédent'))}</span><span>${glyph('LB')}${glyph('RB')} ${esc(t('Onglets'))}</span><span>${glyph('X')} ${esc(t('Nouvel onglet'))}</span><span>${glyph('MENU')} ${esc(t('Menu'))}</span>`;
  if (S.menu && !ov) h.insertAdjacentHTML('beforeend', `<span>${glyph('VIEW')} Game Launcher</span>`);
  h.classList.remove('hidden');
}
const navEls = () => [...document.querySelectorAll('[data-nav]')].filter((el) => {
  if (el.disabled) return false;
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return false;
  if (ov === 'menu' && !el.closest('#menu')) return false;
  if (ov === 'panel' && !el.closest('#panel')) return false;
  if (!ov && el.closest('#menu, #panel, #suggest')) return false;
  return true;
});
function moveFocus(dx, dy) {
  const els = navEls();
  const a = document.activeElement && els.includes(document.activeElement) ? document.activeElement : null;
  if (!a) return els.find((e) => e.closest(ov === 'menu' ? '#menu' : ov === 'panel' ? '#panel' : '#ntp')) ?.focus() || els[0]?.focus();
  const r = a.getBoundingClientRect(), ax = r.left + r.width / 2, ay = r.top + r.height / 2;
  let best = null, bd = Infinity;
  for (const el of els) {
    if (el === a) continue;
    const q = el.getBoundingClientRect(), x = q.left + q.width / 2, y = q.top + q.height / 2;
    const ddx = x - ax, ddy = y - ay;
    if (dx && Math.sign(ddx) !== dx) continue;
    if (dy && Math.sign(ddy) !== dy) continue;
    if (dx && Math.abs(ddx) < 4) continue;
    if (dy && Math.abs(ddy) < 4) continue;
    const d = dx ? Math.abs(ddx) + Math.abs(ddy) * 2.5 : Math.abs(ddy) + Math.abs(ddx) * 2.5;
    if (d < bd) { bd = d; best = el; }
  }
  if (best) { best.focus(); best.scrollIntoView({ block: 'nearest' }); }
}
let prev = [], repeat = 0, combo = false; // combo : Affichage + Menu en cours
function pollPad(now) {
  requestAnimationFrame(pollPad);
  if (!document.hasFocus()) { prev = []; return; }
  const pad = [...(navigator.getGamepads?.() || [])].find((p) => p && p.connected);
  if (!pad) return;
  const b = pad.buttons.map((x) => x.pressed);
  const down = (i) => b[i] && !prev[i];
  combo = b[8] && (combo || b[9]) || (prev[8] && combo);
  if (b.some(Boolean) && input !== 'pad') { input = 'pad'; document.body.classList.add('pad'); renderHints(); }
  const ax = pad.axes || [];
  const dir = [b[14] || ax[0] < -0.6 ? -1 : b[15] || ax[0] > 0.6 ? 1 : 0, b[12] || ax[1] < -0.6 ? -1 : b[13] || ax[1] > 0.6 ? 1 : 0];
  if (dir[0] || dir[1]) {
    if (now >= repeat) { if (OSK.open) oskMove(dir[0], dir[0] ? 0 : dir[1]); else moveFocus(dir[0], dir[0] ? 0 : dir[1]); repeat = now + (repeat ? 150 : 350); }
  } else repeat = 0;
  if (b[8] && b[9] && (down(8) || down(9))) bapi.win('close');
  else if (OSK.open) oskPad(down, null, b); // déplacement dans le clavier : plus haut, avec la répétition
  else if (down(0)) { const a = document.activeElement; if (a && a !== document.body) { if (a.tagName === 'INPUT' && a.type !== 'checkbox') oskOpen(a, a === omni || a.id === 'ntp-input' ? 'url' : 'text'); else a.click(); } }
  else if (down(1)) { if (ov) closeOverlay(); else if (document.activeElement?.closest('#side')) leaveSide(); else if (document.activeElement === omni) { omni.blur(); bapi.tab('focusPage'); } else bapi.tab('back'); }
  else if (down(4)) bapi.tab('prev');
  else if (down(5)) bapi.tab('next');
  else if (down(2)) bapi.tab('new');
  else if (down(3)) focusAddress();
  else if (prev[8] && !b[8] && !combo) { if (document.activeElement?.closest('#side')) leaveSide(); else focusSide(); }
  else if (down(9) && !b[8]) toggleMenu();
  prev = b;
}
requestAnimationFrame(pollPad);

// ---------- démarrage ----------
(async () => {
  S = (await bapi.ready()) || S;
  render();
  renderWin();
  syncTop();
})();
