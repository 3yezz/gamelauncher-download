// ================= Paramètres › Wi-Fi =================
// Réseaux visibles, connexion (mot de passe au clavier à l'écran), déconnexion, oubli. Sert aussi à l'étape Wi-Fi
// de l'installation de la console (S.wifiSetup : seulement cette page, avec « Continuer l'installation »).
const WIFI_SIGNAL = ['Très faible', 'Faible', 'Moyen', 'Bon', 'Excellent'];
const WIFI_NET = { internet: 'Connecté à Internet', limited: 'Connecté, Internet limité', local: 'Connecté, sans Internet', none: 'Connexion en cours…' };
const WIFI_ERR = {
  NetworkNotAvailable: 'Réseau hors de portée',
  Timeout: 'Le réseau ne répond pas',
  AccessRevoked: 'Accès au Wi-Fi refusé par Windows',
  UnsupportedAuthenticationProtocol: 'Sécurité de ce réseau non prise en charge',
  UnspecifiedFailure: 'Connexion impossible',
};
const onWifiPage = () => S.overlay === 'menu' && S.menuPage === 'set:wifi';

function wifiItems() {
  if (api.isMac) return [{ note: 'Le Wi-Fi se règle dans les Réglages du Mac.' }];
  const w = S.wifi;
  if (!S.wifiLooping) wifiLoop();
  const online = w?.internet === 'internet';
  const head = S.wifiSetup ? [{ note: ' ', hero: { icon: 'wifi', title: 'Connexion à Internet', text: online ? 'Connecté : l’installation peut continuer.' : 'Aucun câble réseau détecté. Choisis ton réseau Wi-Fi pour terminer l’installation.' } }] : [];
  const tail = S.wifiSetup ? [{ icon: online ? 'check' : 'back', label: online ? 'Continuer l’installation' : 'Passer cette étape', desc: online ? '' : 'Tu pourras te connecter plus tard dans Paramètres › Wi-Fi', primary: online, keep: true, act: () => api.wifiSetupDone() }] : [];
  const hero = (title, text) => ({ note: ' ', hero: { icon: 'wifi', title, text } });
  if (!w) return [...head, { note: 'Recherche des réseaux Wi-Fi…' }, ...tail];
  if (w.error) return [...head, { note: 'Wi-Fi indisponible : ' + w.error }, { icon: 'refresh', label: 'Réessayer', keep: true, act: wifiRefresh }, ...tail];
  if (!w.adapter) return [...head, hero('Aucune carte Wi-Fi', 'Ce PC n’a pas de carte Wi-Fi, ou son pilote n’est pas installé. Branchez un câble réseau pour aller sur Internet.'), ...tail];
  if (w.radio === 'Off') return [...head, hero('Wi-Fi désactivé', 'Activez le Wi-Fi pour voir les réseaux autour de vous.'), { icon: 'wifi', label: 'Activer le Wi-Fi', primary: true, keep: true, act: wifiTurnOn }, ...tail];
  if (w.access && w.access !== 'Allowed') {
    return [...head, hero('Accès au Wi-Fi refusé', 'Windows ne montre les réseaux Wi-Fi qu’aux applications autorisées à utiliser la localisation.'),
      S.wifiMachineDeny
        ? { icon: 'shield', label: 'Autoriser pour tout le PC', desc: 'La localisation est bloquée pour tous les comptes : Windows demande l’accord d’un administrateur', primary: true, keep: true, act: () => wifiAllowLocation(true) }
        : { icon: 'check', label: 'Autoriser la localisation', desc: 'Pour que Game Launcher voie les réseaux Wi-Fi', primary: true, keep: true, act: () => wifiAllowLocation(false) },
      { icon: 'refresh', label: 'Actualiser', keep: true, act: wifiRefresh }, ...tail];
  }
  const cur = w.networks.find((n) => n.connected) || (w.connected ? { ssid: w.connected, connected: true, known: true, secure: true, bars: null } : null);
  const others = w.networks.filter((n) => !n.connected);
  return [
    ...head,
    cur && { section: 'Connecté' },
    cur && { icon: 'wifi', label: cur.ssid, desc: WIFI_NET[w.internet] || WIFI_NET.none, value: cur.bars != null ? WIFI_SIGNAL[cur.bars] : '', ok: online, keep: true, act: () => {} },
    cur && { label: 'Se déconnecter', keep: true, act: wifiDisconnect },
    cur && { label: 'Oublier ce réseau', desc: 'Le mot de passe sera redemandé', danger: true, keep: true, act: () => wifiForget(cur.ssid) },
    { section: others.length ? 'Réseaux disponibles' : 'Aucun autre réseau trouvé' },
    ...others.map((n) => ({
      icon: 'wifi', label: n.ssid,
      desc: S.wifiBusy === n.ssid ? 'Connexion…' : [n.secure ? 'Sécurisé' : 'Ouvert', n.known && 'Enregistré'].filter(Boolean).join(' · '),
      value: WIFI_SIGNAL[n.bars] || '', keep: true, act: () => wifiConnect(n),
    })),
    { icon: 'refresh', label: S.wifiLoading ? 'Recherche…' : 'Actualiser', keep: true, act: wifiRefresh },
    ...tail,
  ].filter(Boolean);
}

async function wifiRefresh() {
  if (S.wifiLoading) return;
  S.wifiLoading = true;
  if (onWifiPage()) renderMenu();
  try { S.wifi = await api.wifiStatus(); } catch (e) { S.wifi = { error: cleanErr(e), networks: [] }; }
  // console : localisation du compte refusée par Windows (réglage de confidentialité des nouveaux comptes) : autorisée
  // d'office une fois par session, sans attendre le bouton (celle du PC, si un administrateur l'a bloquée, reste au bouton)
  if ((S.consoleMode || S.wifiSetup) && !S.wifiAutoLoc && S.wifi?.adapter && S.wifi.access && S.wifi.access !== 'Allowed') {
    S.wifiAutoLoc = true;
    try {
      const r = await api.wifiLocation(false);
      S.wifiMachineDeny = r.machine === 'Deny';
      S.wifi = await api.wifiStatus();
    } catch {}
  }
  S.wifiLoading = false;
  if (onWifiPage()) renderMenu();
}
// actualisé toutes les 8 s tant que la page est ouverte (réseaux qui apparaissent, Internet qui arrive)
async function wifiLoop() {
  S.wifiLooping = true;
  while (onWifiPage() || S.overlay === 'kbd') {
    if (!S.wifiBusy && S.overlay !== 'kbd') await wifiRefresh();
    await new Promise((r) => setTimeout(r, 8000));
  }
  S.wifiLooping = false;
}
async function wifiConnect(n, retry = false) {
  if (S.wifiBusy) return;
  let pw = null;
  if (n.secure && (!n.known || retry)) {
    pw = await askKeyboard(`Mot de passe de « ${n.ssid} »`, { secret: true, min: 8, max: 63, okLabel: 'Se connecter' });
    if (pw == null) return;
  }
  S.wifiBusy = n.ssid;
  if (onWifiPage()) renderMenu();
  let r;
  try { r = await api.wifiConnect(n.ssid, pw); } catch (e) { r = { ok: false, status: cleanErr(e) }; }
  S.wifiBusy = null;
  if (r.ok) toast(`Connecté à ${n.ssid}`);
  else if (r.status === 'InvalidCredential') { toast('Mot de passe incorrect', true); return wifiConnect(n, true); }
  else toast(WIFI_ERR[r.status] || `Connexion impossible (${r.status || 'erreur'})`, true);
  await wifiRefresh();
  if (r.ok) setTimeout(wifiRefresh, 4000); // l'accès à Internet arrive quelques secondes après la connexion
}
async function wifiDisconnect() {
  try { await api.wifiDisconnect(); toast('Wi-Fi déconnecté'); } catch (e) { toast(cleanErr(e), true); }
  wifiRefresh();
}
async function wifiForget(ssid) {
  const ok = await askConfirm('Oublier ce réseau', `« ${ssid} » ne sera plus rejoint automatiquement et son mot de passe sera effacé.`, 'Oublier');
  S.overlay = 'menu';
  if (!ok) return renderMenu();
  try { const r = await api.wifiForget(ssid); toast(r.ok ? `« ${ssid} » oublié` : 'Réseau introuvable', !r.ok); } catch (e) { toast(cleanErr(e), true); }
  wifiRefresh();
}
async function wifiTurnOn() {
  try { const r = await api.wifiOn(); if (!r.ok) toast('Impossible d’activer le Wi-Fi', true); } catch (e) { toast(cleanErr(e), true); }
  wifiRefresh();
}
async function wifiAllowLocation(admin) {
  let r;
  try { r = await api.wifiLocation(admin); } catch (e) { return toast(cleanErr(e), true); }
  S.wifiMachineDeny = r.machine === 'Deny';
  await wifiRefresh();
  if (S.wifi?.access === 'Allowed') toast('Localisation autorisée : recherche des réseaux');
  else if (admin && S.wifiMachineDeny) toast('Autorisation refusée', true);
}
