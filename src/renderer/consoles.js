// Page « Jouer à votre console à distance » : une carte par console, puis « Connecter une console ».
// S.cons : { i } quand la page est ouverte ; S.consoles : consoles connues ; S.consolesBusy : recherche en cours
const MODELS = {
  // dessins sur une grille 200×200 ; c : classe de couleur (noir ou blanc)
  seriesx: ['Xbox Series X', `<rect x="62" y="26" width="76" height="148" rx="3" fill="url(#cx-dark)"/><rect x="62" y="26" width="76" height="4" rx="2" fill="#7a7c88"/>
    <rect x="69" y="101" width="3.5" height="69" rx="1" fill="#0b0b0d"/><rect x="128" y="158" width="4" height="9" rx="1" fill="#0b0b0d"/><path d="M62 174h76v2.5H62z" fill="#08080a"/>${logo(71, 36, 4)}`],
  seriess: ['Xbox Series S', `<rect x="66" y="30" width="68" height="142" rx="4" fill="url(#cx-light)"/><circle cx="100" cy="78" r="27" fill="#141416"/>
    ${[...Array(7)].map((_, i) => `<path d="M${100 - Math.sqrt(25 ** 2 - (i * 7 - 21) ** 2)} ${57 + i * 7}H${100 + Math.sqrt(25 ** 2 - (i * 7 - 21) ** 2)}" stroke="#3a3a3f" stroke-width="2"/>`).join('')}
    <rect x="124" y="154" width="4" height="9" rx="1" fill="#1b1b1e"/><path d="M66 172h68v2.5H66z" fill="#77797f"/>${logo(76, 41, 4, '#4a4c52')}`],
  onex: ['Xbox One X', `<path d="M36 79h128l17 9H19z" fill="#6b6b6e"/><rect x="19" y="88" width="162" height="20" rx="1" fill="url(#cx-slab)"/><path d="M26 109h148v10H26z" fill="#151517"/>
    <path d="M26 109h74v1.6H26z" fill="#000"/><rect x="34" y="112.5" width="13" height="3.5" rx="1" fill="#39393d"/><rect x="160" y="112.5" width="8" height="3.5" rx="1" fill="#39393d"/>${logo(169, 98, 4)}`],
  ones: ['Xbox One S', `<path d="M36 77h128l15 8H21z" fill="#fff"/><rect x="21" y="85" width="158" height="32" rx="1" fill="url(#cx-light)"/><path d="M100 85v32" stroke="#a6a8ae"/>
    <path d="M32 95h58" stroke="#33343a" stroke-width="1.8"/>${[0, 1, 2, 3].map((r) => [...Array(17)].map((_, i) => `<circle cx="${106 + i * 3}" cy="${92 + r * 6}" r=".8" fill="#8b8d94"/>`).join('')).join('')}<path d="M28 117h144v4H28z" fill="#1b1b1e"/>${logo(168, 93, 4, '#4a4c52')}`],
  one: ['Xbox One', `<path d="M36 70h128l17 9H19z" fill="#4d4d51"/><path d="M106 70h58l17 9H108z" fill="#2c2c30"/><rect x="19" y="79" width="82" height="38" fill="#111113"/><rect x="101" y="79" width="80" height="38" fill="url(#cx-slab)"/>
    <path d="M27 90h64" stroke="#3f3f44" stroke-width="2"/><path d="M26 117h148v5H26z" fill="#060607"/>${logo(169, 98, 4.5)}`],
};
function logo(x, y, r, color = '#fff') {
  return `<g transform="translate(${x} ${y}) scale(${r / 10})"><circle r="10" fill="${color}"/><path d="M-6.5 7.5C-5 3 -2 0 0 -2C2 0 5 3 6.5 7.5M-5.5 -7.5C-3 -7.5 -1 -6 0 -5C1 -6 3 -7.5 5.5 -7.5" fill="none" stroke="#1d1d20" stroke-width="2.6"/></g>`;
}
const modelSvg = (m) => `<svg viewBox="0 0 200 200" role="img" aria-label="${MODELS[m][0]}">${MODELS[m][1]}</svg>`;
// choix fait à la main, sinon modèle donné par le compte, sinon déduit du nom de la console
function modelOf(c) {
  const mine = S.settings.xboxModels?.[c.liveId];
  if (MODELS[mine]) return mine;
  const s = `${c.type || ''}`.toLowerCase().replace('xbox', '');
  if (MODELS[s]) return s;
  const n = c.name.toLowerCase().replace(/[^a-z]/g, '');
  return /seriess|xss/.test(n) ? 'seriess' : /ones$/.test(n) ? 'ones' : /one/.test(n) ? 'onex' : 'seriesx';
}
function consoleStatus(c) {
  if (c.busy) return c.busy;
  if (c.open) return 'Stream ouvert';
  if (c.power === 'On') return 'Disponible : activé';
  if (c.power === 'ConnectedStandby') return 'Disponible : mode veille';
  if (c.online) return 'Disponible : activé';
  return S.consolesBusy ? 'Recherche…' : 'En veille ou éteinte';
}

function openConsoles() {
  if (S.busy) return;
  S.cons ||= { i: 0, side: false };
  S.overlay = 'consoles';
  S.consoles ||= (S.settings.xboxConsoles || []).map((c) => ({ ...c })); // celles déjà connues, tout de suite
  document.body.classList.add('consoles-on');
  $('#consoles').classList.remove('hidden');
  renderTabs();
  renderConsoles();
  updateUI();
  scanConsoles();
}
function closeConsoles() {
  S.cons = null;
  S.overlay = null;
  document.body.classList.remove('consoles-on');
  $('#consoles').classList.add('hidden');
  renderTabs();
  sfx.back();
  updateUI();
}
function refreshConsoles() {
  if (S.cons) renderConsoles();
  if (S.overlay === 'menu' && ['consoles', 'addconsole'].includes(S.menuPage)) renderMenu();
}
async function scanConsoles() {
  if (S.consolesBusy) return;
  S.consolesBusy = true;
  refreshConsoles();
  try {
    S.xbox = await api.xboxAccount();
    const busy = () => new Map((S.consoles || []).map((c) => [c.liveId, c.busy]));
    const list = await api.xboxScan();
    const was = busy(); // une connexion lancée pendant la recherche garde son état
    S.consoles = list.map((c) => ({ ...c, busy: was.get(c.liveId) }));
  } catch (e) {
    toast(cleanErr(e), true);
  }
  S.consolesBusy = false;
  refreshConsoles();
}
function consoleHeading() {
  const count = S.consoles.length;
  const c = S.consoles[S.cons.i];
  const info = S.consolesBusy ? 'Recherche…' : count + (count > 1 ? ' consoles' : ' console');
  $('#section').innerHTML = 'Mes consoles Xbox<small>' + info + '</small>';
  $('#cap-title').textContent = c ? c.name : 'Connecter une console';
  $('#cap-sub').textContent = c ? consoleStatus(c) : 'Activer les fonctionnalités à distance';
}
function paintConsoleFocus() {
  const buttons = [...document.querySelectorAll('#tabs button')];
  let selected = buttons.find(b => b.dataset.tab === S.cons.tab && b.dataset.do === S.cons.action);
  if (!selected) selected = $('#tabs .on');
  buttons.forEach(b => b.classList.toggle('foc', S.cons.side && b === selected));
  document.querySelectorAll('.cs-card').forEach((b,i) => b.classList.toggle('foc', !S.cons.side && i === S.cons.i));
}
function consoleGrid() {
  S.cons.side = false;
  paintConsoleFocus();
  renderHints();
}
$('#tabs').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || S.overlay !== 'consoles') return;
  e.stopImmediatePropagation();
  if (b.dataset.do === 'consoles') return consoleGrid();
  if (b.dataset.do === 'refresh') return scanConsoles();
  if (b.dataset.do === 'menu') return openMenu('set:account');
  closeConsoles();
  if (b.dataset.do === 'search') return openSearch();
  if (b.dataset.tab !== undefined) goTab(TABS[Number(b.dataset.tab)].id);
}, true);
function renderConsoles() {
  const list = S.consoles || [];
  S.cons.i = clamp(S.cons.i, 0, list.length);
  const card = (i, pic, name, sub, cls = '') => `<button class="cs-card ${cls} ${i === S.cons.i ? 'foc' : ''}" data-c="${i}" title="${esc(`${name} — ${sub}`)}"><span class="cs-pic">${pic}</span><b>${esc(name)}</b><small>${esc(sub)}</small></button>`;
  $('#cs-list').innerHTML = list.map((c, i) => card(i, modelSvg(modelOf(c)), c.name, consoleStatus(c), c.busy ? 'busy' : '')).join('')
    + card(list.length, ico('plus'), 'Connecter une console', 'Configurer la Xbox', 'add');
  consoleHeading();
  paintConsoleFocus();
  if (S.overlay === 'consoles') renderHints();
}
function navConsoles(btn) {
  const cards = [...document.querySelectorAll('.cs-card')];
  const cols = cards.filter((c) => c.offsetTop === cards[0].offsetTop).length;
  if (S.cons.side || (btn === 'LEFT' && S.cons.i % cols === 0)) {
    if (btn === 'RIGHT') return consoleGrid();
    const buttons = [...document.querySelectorAll('#tabs button')];
    const current = buttons.findIndex(b => b.classList.contains('foc'));
    const index = !S.cons.side || current < 0 ? buttons.indexOf($('#tabs .on'))
      : clamp(current + (btn === 'UP' ? -1 : btn === 'DOWN' ? 1 : 0), 0, buttons.length - 1);
    const b = buttons[index];
    Object.assign(S.cons, { side: true, tab: b.dataset.tab, action: b.dataset.do });
    sfx.move();
    paintConsoleFocus();
    renderHints();
    return;
  }
  if (btn === 'RIGHT' && S.cons.i % cols === cols - 1) return;
  const i = S.cons.i + { LEFT: -1, RIGHT: 1, UP: -cols, DOWN: cols }[btn];
  if (i < 0 || i >= cards.length) return;
  S.cons.i = i;
  sfx.move();
  renderConsoles();
  document.querySelector('.cs-card.foc').scrollIntoView({ block: 'nearest' });
}
async function changeModel() {
  const c = S.consoles[S.cons.i], all = Object.keys(MODELS);
  const next = all[(all.indexOf(modelOf(c)) + 1) % all.length];
  S.settings = await api.setSettings({ xboxModels: { ...S.settings.xboxModels, [c.liveId]: next } });
  sfx.move();
  toast(`« ${c.name} » : ${MODELS[next][0]}`);
  refreshConsoles();
}
function pickConsole() {
  const c = (S.consoles || [])[S.cons.i];
  sfx.select();
  if (c) return playConsole(c);
  consolesMenu('addconsole');
}
function consolesMenu(page) {
  openMenu(page);
}
function consolesActions() {
  if (S.cons.side) {
    const b = $('#tabs .foc') || $('#tabs .on');
    return [
      { btn: 'A', label: b.title, act: () => b.click() },
      { btn: 'B', label: 'Retour aux consoles', act: consoleGrid },
    ];
  }
  const n = (S.consoles || []).length, c = (S.consoles || [])[S.cons.i];
  return [
    { btn: 'A', label: c ? 'Jouer' : 'Ouvrir', act: pickConsole },
    n > 1 && { btn: 'Y', label: 'Tout ouvrir', act: playAllConsoles },
    c && { btn: 'X', label: 'Changer l’image', act: changeModel },
    { btn: 'SELECT', label: 'Rechercher', act: scanConsoles },
    { btn: 'START', label: 'Options', act: () => consolesMenu('consoles') },
    { btn: 'B', label: 'Retour', act: closeConsoles },
  ].filter(Boolean);
}
async function connect(c, site) {
  if (c.busy) return;
  const set = (busy) => { // la liste a pu être relue entre-temps
    for (const x of S.consoles) if (x.liveId === c.liveId) { x.busy = busy; if (!busy) x.open = ok; }
    refreshConsoles();
  };
  let ok = false;
  set(site === 'internet' ? 'Connexion directe par Internet…' : c.online || c.open ? 'Connexion…' : api.isMac ? 'Recherche de la console…' : 'Réveil de la console…');
  try { await api.xboxPlay(c.liveId, site); ok = inLauncher(); } finally { set(null); }
}
// sans compte relié, on le propose d'abord au lieu d'ouvrir le site
async function needsAccount(list) {
  S.xbox = await api.xboxAccount();
  if (api.isMac || S.xbox.signedIn || !S.xbox.direct) return false;
  if (S.overlay === 'consoles') { openMenu('consoles'); xboxLogin(list.map((c) => c.liveId)); }
  return true;
}
const openConsolesById = (ids) => playAll((S.consoles || []).filter((c) => ids.includes(c.liveId)));
const openOnSite = (ids) => playAll((S.consoles || []).filter((c) => ids.includes(c.liveId)), true);
async function playConsole(c) {
  try {
    if (await needsAccount([c])) return;
    await connect(c);
  } catch (e) {
    toast(cleanErr(e), true, 9000);
  }
}
async function playAllConsoles() {
  if (!(await needsAccount(S.consoles))) await playAll(S.consoles);
}
async function playAll(list, site) {
  if (!list.length) return;
  const done = await Promise.allSettled(list.map((c) => connect(c, site)));
  const failed = done.filter((r) => r.status === 'rejected').map((r) => cleanErr(r.reason));
  if (failed.length) toast(failed.join(' · '), true, 9000);
  else if (list.length > 1) toast('La manette agit dans la fenêtre active : cliquez sur un stream pour en changer', false, 7000);
}

// ---------- Menus de la page ----------
const accountItem = () => ({ icon: 'key', label: 'Relier mon compte Microsoft', desc: 'Pour se connecter aux consoles sans passer par le site', arrow: true, act: xboxLogin, keep: true });
function addConsoleItems() {
  return [
    { section: 'Sur la console' },
    { note: '1. Allumez la console, sur le même réseau que ce PC.' },
    { note: '2. Ouvrez Paramètres › Appareils et connexions › Fonctionnalités à distance, puis cochez « Activer ».' },
    { note: '3. Dans les options d’alimentation, choisissez « Veille » pour pouvoir la réveiller d’ici.' },
    { section: 'Sur ce PC' },
    { icon: 'refresh', label: S.consolesBusy ? 'Recherche en cours…' : 'Rechercher ma console', desc: `${(S.consoles || []).length} console(s) trouvée(s)`, act: scanConsoles, keep: true },
    S.xbox && !S.xbox.signedIn && accountItem(),
    { label: 'Retour', act: () => {}, back: true },
  ].filter(Boolean);
}
function xboxSiteItem() {
  return { icon: 'monitor', label: api.isMac ? 'Ouvrir le site Xbox' : 'Voir les consoles de mon compte',
    desc: api.isMac ? 'Le site peut demander une nouvelle connexion Microsoft.' : 'Page Jouer à distance de play.xbox.com',
    act: () => api.xboxList().catch(e => toast(cleanErr(e), true)) };
}

async function listAccountConsoles(preferredId) {
  const request = S.accountList = { loading: true };
  if (S.overlay === 'menu') setMenuPage('accountConsoles');
  else openMenu('accountConsoles');
  try {
    S.xbox = await api.xboxAccount();
    if (S.accountList !== request || S.overlay !== 'menu' || S.menuPage !== 'accountConsoles') return;
    if (!S.xbox.signedIn) return xboxLogin([], null, true);
    request.items = await api.accountConsoles();
  } catch (e) { request.error = cleanErr(e); }
  request.loading = false;
  if (S.accountList !== request || S.overlay !== 'menu' || S.menuPage !== 'accountConsoles') return;
  S.menuIdx = Math.max(0, request.items?.findIndex(c => c.liveId === preferredId) ?? 0);
  renderMenu();
}
function accountConsoleItems() {
  const list = S.accountList;
  return [
    list.loading && { note: 'Recherche des consoles du compte Xbox…' },
    list.error && { note: list.error },
    list.items?.length === 0 && { note: 'Aucune console trouvée sur ce compte. Vérifiez les fonctionnalités à distance sur votre Xbox.' },
    ...(list.items || []).map(c => ({ icon: 'console', label: c.name || c.type || 'Xbox',
      desc: consoleStatus(c) + ' · Jouer avec le compte relié', keep: true,
      act: async () => {
        if (list.starting) return;
        list.starting = true;
        try {
          await api.accountPlay(c.liveId);
          if (S.menuPage === 'accountConsoles' && S.overlay === 'menu') closeMenu();
        } catch (e) { toast(cleanErr(e), true); }
        finally { list.starting = false; }
      } })),
    !list.loading && { icon: 'refresh', label: 'Actualiser', act: listAccountConsoles, keep: true },
    !list.loading && xboxSiteItem(),
    { label: 'Retour', act: menuBack, keep: true, back: true },
  ].filter(Boolean);
}
api.onAccountConsoles(() => {
  hideLaunch();
  listAccountConsoles();
});

function consolesItems() {
  const lost = S.consolesBusy ? [] : (S.consoles || []).filter((c) => !c.online && !c.account && !c.open);
  return [
    { section: 'Connexion directe' },
    ...(S.xbox?.signedIn
      ? [
        { label: api.isMac ? 'Essayer le réseau local en priorité' : 'Se connecter sans passer par le site', desc: api.isMac ? 'En cas d’échec, connexion directe par Internet avec le compte du lanceur.' : 'Le stream s’ouvre directement dans le lanceur', toggle: S.xbox.direct, act: toggleXboxDirect, keep: true },
        ...(api.isMac ? [{ icon: 'key', label: 'Reconnecter mon compte avec macOS', desc: 'Valider le compte du lanceur auprès de Microsoft', act: () => xboxLogin(), keep: true }] : []),
        { icon: 'power', label: 'Déconnecter mon compte Microsoft', act: xboxLogout, keep: true },
      ]
      : [accountItem()]),
    { section: api.isMac ? 'Jouer à distance' : 'Site Xbox' },
    api.isMac && { icon: 'list', label: 'Voir les consoles de mon compte', desc: 'Connexion par code ou compte déjà relié, même hors du réseau local', act: listAccountConsoles, keep: true },
    ...(api.isMac ? (S.consoles || []).filter(c => !c.open && c.liveId).map(c => ({
      icon: 'monitor', label: 'Lecteur Xbox intégré — ' + c.name,
      desc: 'Ouvrir cette console dans Game Launcher avec le lecteur officiel',
      act: () => connect(c, true).catch(e => toast(cleanErr(e), true)),
    })) : []),
    ...(api.isMac ? (S.consoles || []).filter(c => !c.open && c.liveId).map(c => ({
      icon: 'gamepad', label: 'Connexion directe par Internet — ' + c.name,
      desc: 'Utiliser le compte du lanceur sans ouvrir le site Xbox',
      act: () => connect(c, 'internet').catch(e => toast(cleanErr(e), true)),
    })) : []),
    xboxSiteItem(),
    lost.length && { section: 'Consoles absentes' },
    ...lost.map((c) => ({ icon: 'close', label: `Oublier « ${c.name} »`, act: async () => { await api.xboxForget(c.liveId); await scanConsoles(); }, keep: true, danger: true })),
    { label: 'Retour', act: () => {}, back: true },
  ].filter(Boolean);
}

$('#consoles').addEventListener('click', (e) => {
  const b = e.target.closest('[data-c]');
  if (!b || S.overlay !== 'consoles') return;
  S.cons.side = false;
  S.cons.i = +b.dataset.c;
  renderConsoles();
  pickConsole();
});
// bouton « consoles » de la barre d'un stream : on arrive directement sur la page
api.onConsolesOpen(() => {
  if (S.overlay === 'menu') closeMenu();
  if (S.overlay === 'sheet') closeSheet(true);
  if (S.overlay === 'recap') closeRecap();
  if (!S.overlay || S.overlay === 'consoles') openConsoles();
});
api.onCloudClosed(() => { if (S.cons) scanConsoles(); });
