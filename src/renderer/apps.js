// Page « Applications » : services de streaming officiels (liste : src/apps.js), une carte par service, puis « Ajouter ».
// S.apps : { i, list, side, tab, action } quand la page est ouverte ; même barre de gauche que les consoles
async function openApps() {
  if (S.busy) return;
  const s = (S.apps = { i: S.appsLast || 0, list: [], side: false });
  S.overlay = 'apps';
  document.body.classList.add('consoles-on', 'apps-on'); // mise en page de « Mes consoles »
  $('#apps').classList.remove('hidden');
  sfx.select();
  renderTabs();
  try { s.list = await api.appsList(); } catch (e) { toast(cleanErr(e), true); }
  if (S.apps === s) { renderApps(); updateUI(); }
}
function clearApps() {
  S.appsLast = S.apps?.i || 0;
  S.apps = null;
  S.overlay = null;
  document.body.classList.remove('consoles-on', 'apps-on');
  $('#apps').classList.add('hidden');
  renderTabs();
}
function closeApps() { clearApps(); sfx.back(); updateUI(); }
function appsHeading() {
  const a = S.apps.list[S.apps.i];
  $('#section').innerHTML = `Applications<small>${S.apps.list.length}</small>`;
  $('#cap-title').textContent = a ? a.name : 'Ajouter une application';
  $('#cap-sub').textContent = a ? (a.drm ? 'Vidéos protégées : lecture pas encore possible ici' : a.kind) : 'N’importe quel site, par son adresse';
}
function renderApps() {
  const s = S.apps;
  s.i = clamp(s.i, 0, s.list.length);
  $('#apps-list').innerHTML = s.list.map((a, i) => `<button class="cs-card" data-a="${i}" title="${esc(a.name)}">
      <span class="cs-pic" style="background:${esc(a.bg || '#26323f')};color:${esc(a.fg || '#fff')}"><em translate="no" style="--n:${Math.max(5, a.name.length)}">${esc(a.name)}</em></span><small>${esc(a.kind)}</small></button>`).join('')
    + `<button class="cs-card add" data-a="${s.list.length}"><span class="cs-pic">${ico('plus')}</span><small>Ajouter une application</small></button>`;
  appsHeading();
  paintAppsFocus();
  if (S.overlay === 'apps') renderHints();
}
function paintAppsFocus() {
  const s = S.apps, buttons = [...document.querySelectorAll('#tabs button')];
  const at = buttons.find((b) => b.dataset.tab === s.tab && b.dataset.do === s.action) || $('#tabs .on');
  buttons.forEach((b) => b.classList.toggle('foc', s.side && b === at));
  document.querySelectorAll('#apps .cs-card').forEach((b, i) => b.classList.toggle('foc', !s.side && i === s.i));
}
function appsGrid() { S.apps.side = false; paintAppsFocus(); renderHints(); }
function navApps(btn) {
  const s = S.apps, cards = [...document.querySelectorAll('#apps .cs-card')];
  if (!cards.length) return;
  const cols = cards.filter((c) => c.offsetTop === cards[0].offsetTop).length;
  if (s.side || (btn === 'LEFT' && s.i % cols === 0)) {
    if (btn === 'RIGHT') return appsGrid();
    const buttons = [...document.querySelectorAll('#tabs button')], now = buttons.findIndex((b) => b.classList.contains('foc'));
    const b = buttons[!s.side || now < 0 ? buttons.indexOf($('#tabs .on')) : clamp(now + (btn === 'UP' ? -1 : btn === 'DOWN' ? 1 : 0), 0, buttons.length - 1)];
    Object.assign(s, { side: true, tab: b.dataset.tab, action: b.dataset.do });
    sfx.move();
    paintAppsFocus();
    return renderHints();
  }
  if (btn === 'RIGHT' && s.i % cols === cols - 1) return;
  let i = s.i + { LEFT: -1, RIGHT: 1, UP: -cols, DOWN: cols }[btn];
  if (btn === 'DOWN' && i >= cards.length && Math.floor(s.i / cols) < Math.floor((cards.length - 1) / cols)) i = cards.length - 1; // dernière ligne incomplète
  if (i < 0 || i >= cards.length) return;
  s.i = i;
  sfx.move();
  appsHeading();
  paintAppsFocus();
  renderHints();
  cards[i].scrollIntoView({ block: 'nearest' });
}
async function pickApp() {
  const a = S.apps.list[S.apps.i];
  if (!a) return addApp();
  sfx.select();
  try { await api.appsOpen(a.id); } catch (e) { toast(cleanErr(e), true); }
}
async function addApp() {
  const s = S.apps;
  const url = await askKeyboard('Adresse du site', { value: 'https://', hint: 'Par exemple https://www.tv5mondeplus.com', okLabel: 'Suivant' });
  if (!url || /^https?:\/\/$/i.test(url.trim()) || S.apps !== s) return;
  const name = await askKeyboard('Nom de l’application', { hint: 'Vide : nom du site' });
  if (name === null || S.apps !== s) return;
  try { s.list = await api.appsAdd(name, url.trim()); s.i = s.list.length - 1; toast('Application ajoutée'); } catch (e) { toast(cleanErr(e), true); }
  renderApps();
}
async function removeApp() {
  const s = S.apps, a = s.list[s.i];
  const ok = await askConfirm('Retirer l’application', a.name, 'Retirer');
  if (S.apps !== s) return;
  S.overlay = 'apps';
  if (ok) { s.list = await api.appsRemove(a.id); renderApps(); }
  updateUI();
}
function appsActions() {
  if (S.apps.side) {
    const b = $('#tabs .foc') || $('#tabs .on');
    return [{ btn: 'A', label: b.title, act: () => (b.dataset.do === 'apps' ? appsGrid() : b.click()) }, { btn: 'B', label: 'Revenir à la page', act: appsGrid }];
  }
  const a = S.apps.list[S.apps.i];
  return [
    { btn: 'A', label: a ? 'Ouvrir' : 'Ajouter', act: pickApp },
    a?.custom && { btn: 'X', label: 'Retirer', act: removeApp },
    { btn: 'B', label: 'Retour', act: closeApps },
  ].filter(Boolean);
}
$('#apps').addEventListener('click', (e) => {
  const b = e.target.closest('[data-a]');
  if (!b || S.overlay !== 'apps') return;
  b.blur();
  Object.assign(S.apps, { i: +b.dataset.a, side: false });
  pickApp();
});
