// Paramètres en pleine page : catégories à gauche, options à droite. Le contenu des autres catégories
// est dans app.js (settingsCatItems) ; ici, la navigation et la catégorie Compte.
// S.setNav : le curseur est sur les catégories ; S.setCat : dernière catégorie ouverte
// S.me : { gamertag, pic, score } ou { error } ; S.recent : jeux récents du compte, ou { error }
const isSettingsPage = () => S.menuPage?.startsWith('set:') || ['profile', 'add', 'art', 'controls', 'ctl', 'padpair'].includes(S.menuPage) || (S.menuPage === 'xboxlogin' && S.loginFrom === 'set:account');

const settingsCats = () => SETTINGS_CATS.filter((c) => (c.id !== 'game' || current()) && (c.id !== 'wifi' || !api.isMac));
// À la manette, parcourir les catégories n'affiche rien à droite : le contenu vient quand on en choisit une (A ou droite)
const catClosed = () => S.setNav && S.input === 'pad' && !S.wifiSetup && isSettingsPage();
function renderSettingsNav() {
  const me = S.xbox?.signedIn && S.me && !S.me.error ? S.me : null;
  const pic = me?.pic ? ` style="background-image:url(${esc(JSON.stringify(me.pic))})"` : '';
  $('#set-nav').innerHTML = `<div class="set-me"><b class="set-pic"${pic}>${me?.pic ? '' : ico('user')}</b><span>${esc(me?.gamertag || 'Game Launcher')}${me ? `<small>${me.score.toLocaleString(I18N.locale())} G</small>` : ''}</span></div>`
    + settingsCats().map((c) => `<button data-set="${c.id}" class="${c.id === S.setCat ? 'cur' : ''} ${c.id === S.setCat && S.setNav ? 'foc' : ''}"${c.id === S.setCat ? ' aria-current="page"' : ''}>${ico(c.icon)}${esc(c.label)}</button>`).join('')
    + `<button data-set="" class="set-close">${ico('back')}Retour à l’accueil</button>`;
  renderHints();
}
$('#set-nav').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || S.overlay !== 'menu') return;
  if (S.menuPage === 'xboxlogin') api.xboxLoginCancel();
  if (!b.dataset.set) { sfx.back(); return closeMenu(); }
  goCat(b.dataset.set);
  if (catClosed()) enterSettings(); // clic ou doigt alors que la manette était utilisée
});
function goCat(id) {
  sfx.move();
  S.setNav = true;
  setMenuPage(`set:${id}`);
  $('#menu-items').scrollTop = 0;
}
function enterSettings() {
  S.setNav = false;
  S.menuIdx = 0;
  sfx.select();
  renderMenu();
}
// → true si la touche a été utilisée
function navSettings(btn) {
  const top = S.menuPage.startsWith('set:');
  if (btn === 'LEFT') { if (!S.setNav) menuBack(); return true; }
  if (btn === 'RIGHT') { if (S.setNav) enterSettings(); return true; }
  const step = { LB: -1, RB: 1, ...(S.setNav ? { UP: -1, DOWN: 1 } : {}) }[btn];
  if (!step || !top) return false;
  const cats = settingsCats(), i = cats.findIndex((c) => c.id === S.setCat) + step;
  if (cats[i]) goCat(cats[i].id);
  return true;
}

// ---------- Manettes ----------
// manettes vues par le lanceur (USB ou sans fil) ; appairage Bluetooth par Windows (bluetooth.js)
// S.bt : dernière recherche { radio, found, paired } ou { error } ; S.btBusy : id en cours d'appairage
const connectedPads = () => [...(navigator.getGamepads?.() || [])].filter(Boolean);
const padName = (p) => String(p.id || '').replace(/\s*\(.*$/, '').trim() || 'Manette';
const onPadsPage = () => S.overlay === 'menu' && (S.menuPage === 'set:pads' || S.menuPage === 'padpair');
addEventListener('gamepadconnected', () => onPadsPage() && renderMenu());
addEventListener('gamepaddisconnected', () => onPadsPage() && renderMenu());

function padItems() {
  const pads = connectedPads();
  if (!S.bt && !api.isMac && !S.btLoading) btRefresh();
  const bt = S.bt;
  // tous les appareils Bluetooth appairés à ce PC (manettes d'abord), gérés ici : rien ne s'ouvre dans Windows
  const paired = bt?.paired || [];
  const btState = api.isMac ? [] : !bt ? [{ note: 'Recherche des appareils Bluetooth…' }]
    : bt.error ? [{ note: `Bluetooth indisponible : ${bt.error}` }, { icon: 'refresh', label: 'Réessayer', keep: true, act: () => { S.bt = null; btRefresh(); } }]
    : bt.radio === 'none' ? [{ note: 'Aucun adaptateur Bluetooth sur ce PC : branchez la manette en USB, ou ajoutez un adaptateur Bluetooth USB.' }]
    : bt.radio !== 'On' ? [{ icon: 'bluetooth', label: 'Activer le Bluetooth', desc: 'Le Bluetooth est désactivé', keep: true, act: btTurnOn }]
    : [
      { section: paired.length ? 'Appareils Bluetooth (A pour oublier)' : 'Aucun appareil Bluetooth appairé' },
      ...paired.map((d) => ({ icon: d.pad ? 'gamepad' : 'bluetooth', label: d.name, desc: d.connected ? 'Connecté' : d.pad ? 'Non connectée : allumez-la pour l’utiliser' : 'Non connecté', value: 'Oublier', keep: true, act: () => forgetPad(d) })),
      { icon: 'refresh', label: S.btLoading ? 'Recherche…' : 'Actualiser', keep: true, act: btRefresh },
    ];
  return [
    !pads.length && { note: ' ', hero: { title: 'Manette non détectée', text: 'Connectez une manette Xbox, une manette PlayStation ou une manette compatible en Bluetooth, ou branchez-la en USB.' } },
    pads.length && { section: 'Manettes détectées' },
    ...pads.map((p) => ({ icon: 'gamepad', label: padName(p), desc: `Manette ${p.index + 1}${p.mapping === 'standard' ? '' : ' · boutons non standard'}`, value: 'Prête', ok: true, act: () => {}, keep: true })),
    { icon: 'bluetooth', label: 'Connecter un appareil', desc: 'Appairer une manette ou un autre appareil sans fil en Bluetooth', primary: !pads.length, arrow: true, keep: true, act: openPadPair },
    !pads.length && { label: 'Je n’ai pas de manette', desc: 'Continuer au clavier et à la souris', keep: true, act: () => { S.setNav = true; } },
    ...btState,
  ].filter(Boolean);
}async function btRefresh() {
  S.btLoading = true;
  try { S.bt = await api.btScan(); } catch (e) { S.bt = { error: cleanErr(e), found: [], paired: [] }; }
  S.btLoading = false;
  if (onPadsPage()) renderMenu();
}
function openPadPair() {
  if (api.isMac) return api.btSettings();
  setMenuPage('padpair');
  btSearch();
}
// recherche en boucle tant que la page est ouverte : la manette apparaît dès qu'elle passe en mode appairage
async function btSearch() {
  if (S.btSearching) return;
  S.btSearching = true;
  while (S.overlay === 'menu' && S.menuPage === 'padpair') {
    if (!S.btBusy) await btRefresh();
    if (S.bt?.radio === 'none' || S.bt?.error) break;
    await new Promise((r) => setTimeout(r, 2500));
  }
  S.btSearching = false;
}
function padPairItems() {
  const bt = S.bt;
  const back = { label: 'Retour', act: () => setMenuPage('set:pads'), keep: true, back: true };
  const hero = { note: ' ', hero: { icon: 'bluetooth', title: 'Mettez la manette en mode appairage',
    text: 'Xbox : maintenez le bouton d’appairage jusqu’à ce que le logo clignote vite. PlayStation : maintenez PS + Create (ou Share) jusqu’à ce que la barre lumineuse clignote. Switch Pro : maintenez le bouton de synchronisation.' } };
  if (bt?.error) return [hero, { note: `Bluetooth indisponible : ${bt.error}` }, { icon: 'refresh', label: 'Réessayer', keep: true, act: () => { S.bt = null; btSearch(); } }, back];
  if (bt?.radio === 'none') return [hero, { note: 'Aucun adaptateur Bluetooth sur ce PC : branchez la manette en USB, ou ajoutez un adaptateur Bluetooth USB.' }, back];
  if (bt && bt.radio !== 'On') return [hero, { note: 'Le Bluetooth est désactivé.' }, { icon: 'bluetooth', label: 'Activer le Bluetooth', keep: true, act: btTurnOn }, back];
  const found = bt?.found || [];
  const item = (d) => ({ icon: d.pad ? 'gamepad' : 'bluetooth', label: d.name, value: S.btBusy === d.id ? 'Connexion…' : 'Connecter', keep: true, act: () => pairPad(d) });
  return [
    hero,
    { section: found.some((d) => d.pad) ? 'Manettes trouvées' : 'Recherche des manettes…' },
    ...found.filter((d) => d.pad).map(item),
    found.some((d) => !d.pad) && { section: 'Autres appareils Bluetooth' },
    ...found.filter((d) => !d.pad).map(item),
    back,
  ].filter(Boolean);
}
async function pairPad(d) {
  if (S.btBusy) return;
  S.btBusy = d.id;
  renderMenu();
  let r;
  try { r = await api.btPair(d.id); } catch (e) { r = { ok: false, status: cleanErr(e) }; }
  S.btBusy = null;
  if (r.ok) {
    toast(`${d.name} est connectée`);
    await btRefresh();
    if (S.menuPage === 'padpair') setMenuPage('set:pads');
  } else {
    toast(`Connexion impossible (${r.status || 'refusée'}) : remettez la manette en mode appairage et réessayez`, true, 6000);
    renderMenu();
  }
}
async function forgetPad(d) {
  const ok = await askConfirm('Oublier cette manette ?', `${d.name} ne se connectera plus à ce PC tant qu’elle ne sera pas appairée à nouveau.`, 'Oublier');
  S.overlay = 'menu';
  if (!ok) return renderMenu();
  let r;
  try { r = await api.btUnpair(d.id); } catch (e) { r = { ok: false, status: cleanErr(e) }; }
  toast(r.ok ? `${d.name} est oubliée` : `Impossible d’oublier la manette (${r.status})`, !r.ok);
  await btRefresh();
}
async function btTurnOn() {
  let r;
  try { r = await api.btOn(); } catch (e) { r = { ok: false, status: cleanErr(e) }; }
  if (!r.ok) toast(`Impossible d’activer le Bluetooth (${r.status})`, true, 6000);
  S.bt = null;
  btSearch();
}

// ---------- Compte ----------
async function loadAccount() {
  S.xbox = await api.xboxAccount();
  const show = () => S.overlay === 'menu' && isSettingsPage() && renderMenu();
  show();
  if (!S.xbox.signedIn || (S.me && !S.me.error)) return syncAvatar();
  const me = await api.xboxProfile().catch((e) => ({ error: cleanErr(e) }));
  S.xbox = await api.xboxAccount(); // connexion expirée ou compte déconnecté entre-temps
  S.me = S.xbox.signedIn ? me : null;
  syncAvatar();
  show();
}
function accountItems() {
  const open = (page) => () => api.xboxOpen(page, S.me?.gamertag);
  const pages = [
    ...(api.isMac ? [{ icon: 'list', label: 'Voir les consoles de mon compte', desc: 'Jouer à distance avec le compte relié', arrow: true, act: listAccountConsoles, keep: true }] : []),
    ...(api.isMac ? [{ icon: 'cloud', label: 'Compte sur le site Xbox',
      desc: cloudMode() === 'launcher' ? 'Connexion commune au Cloud Gaming et au jeu à distance dans le site intégré' : 'Connexion dans votre navigateur pour le Cloud Gaming et le jeu à distance',
      arrow: true, keep: true, act: () => api.cloudAccount().catch(e => toast(cleanErr(e), true)) }] : []),
    { icon: 'gift', label: 'Échanger un code', ext: true, act: open('redeem'), keep: true },
    { icon: 'edit', label: 'Changer de Gamertag', ext: true, act: open('gamertag'), keep: true },
    { icon: 'shield', label: 'Confidentialité et sécurité', ext: true, act: open('privacy'), keep: true },
    { icon: 'list', label: 'Abonnements', ext: true, act: open('subscriptions'), keep: true },
  ];
  if (!S.xbox?.signedIn) return [
    { icon: 'key', label: 'Relier mon compte Microsoft', desc: 'Profil, succès, consoles et Cloud Gaming sur Mac', arrow: true, act: () => xboxLogin(), keep: true },
    ...pages,
  ];
  return [
    S.me?.error && { note: `Profil indisponible : ${S.me.error}` },
    { icon: 'trophy', label: 'Récemment joués', desc: 'Vos derniers jeux Xbox et leurs succès', arrow: true, act: openProfile, keep: true },
    S.me?.gamertag && { icon: 'user', label: 'Afficher le profil', ext: true, act: open('profile'), keep: true },
    { icon: 'console', label: 'Mes consoles Xbox', arrow: true, act: () => openConsoles() },
    { icon: 'tv', label: api.isMac ? 'Essayer le réseau local en priorité' : 'Se connecter aux consoles sans passer par le site', toggle: S.xbox.direct, act: toggleXboxDirect, keep: true },
    ...pages,
    { icon: 'power', label: 'Se déconnecter du lanceur', desc: 'Pour quitter aussi le site Xbox, déconnectez-vous depuis son menu de profil', act: xboxLogout, keep: true },
  ].filter(Boolean);
}
async function openProfile() {
  setMenuPage('profile');
  if (Array.isArray(S.recent)) return;
  S.recent = null;
  renderMenu();
  const list = await api.xboxRecent().catch((e) => ({ error: cleanErr(e) }));
  S.recent = list;
  if (S.overlay === 'menu' && S.menuPage === 'profile') { S.menuIdx = 0; renderMenu(); }
}
function profileItems() {
  const back = { label: 'Retour', act: () => setMenuPage('set:account'), keep: true, back: true };
  const list = S.recent;
  if (!Array.isArray(list)) return [{ note: list?.error ? `Jeux récents indisponibles : ${list.error}` : 'Lecture de vos jeux récents…' }, back];
  if (!list.length) return [{ note: 'Aucun jeu récent sur ce compte.' }, back];
  const day0 = new Date().setHours(0, 0, 0, 0);
  const groupOf = (at) => {
    const days = Math.round((day0 - new Date(at).setHours(0, 0, 0, 0)) / 86400e3);
    return days <= 0 ? 'Aujourd’hui' : days === 1 ? 'Hier' : days < 7 ? 'Ces 7 derniers jours' : days < 31 ? 'Ces 30 derniers jours' : 'Plus tôt';
  };
  const DEV = { XboxSeries: 'Xbox Series X|S', XboxOne: 'Xbox One', Xbox360: 'Xbox 360', PC: 'PC', Win32: 'PC', Mobile: 'Mobile' };
  let group = '';
  return [...list.flatMap((t) => {
    const g = groupOf(t.at), head = g === group ? [] : [{ section: g }];
    group = g;
    // Xbox Live ne donne pas toujours le nombre total de succès : il reste alors le pourcentage
    return [...head, { img: t.img, label: t.name, desc: new Date(t.at).toLocaleDateString(I18N.locale()), value: [...new Set(t.devices.map((d) => DEV[d]).filter(Boolean))].slice(0, 2).join(', '),
      progress: t.total || t.earned ? { text: t.total ? `${t.earned}/${t.total}` : String(t.earned), percent: t.percent } : null, act: () => openRecentGame(t), keep: true }];
  }), back];
}
function openRecentGame(t) {
  const g = [...S.games, ...S.store].find((x) => norm(x.name) === norm(t.name));
  if (!g) return toast(`« ${t.name} » n’est pas dans le lanceur`);
  closeMenu();
  openSheet(g);
}
