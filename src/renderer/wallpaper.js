// Fond de l'accueil choisi par l'utilisateur, à la place de l'image du jeu sélectionné (voir src/wallpaper.js)
// S.wall : { type, name, url } ou null ; S.engine : fonds de Wallpaper Engine (undefined : pas encore lus)
const WALL_TYPES = { image: 'Image', video: 'Vidéo', web: 'Page HTML' };
async function loadWall() {
  const w = await api.wallGet().catch(() => null);
  if (w?.missing) toast(`Fond introuvable : ${w.missing}`, true, 6000);
  S.wall = w?.url ? w : null;
  $('#wall').replaceChildren();
  document.body.classList.toggle('wall-on', !!S.wall);
  syncWall();
  saveLook();
}
// Affiche le fond seulement quand on le voit : rien ne tourne pendant un jeu ou dans un onglet sans fond
function syncWall() {
  const st = S.settings || {}, box = $('#wall'), w = S.wall;
  document.body.classList.toggle('wall-all', st.wallAll === true);
  box.style.setProperty('--dark', (st.wallDark ?? 20) / 100);
  if (!w) return;
  const seen = !document.hidden && (document.body.classList.contains('home') || st.wallAll === true);
  let el = box.firstChild;
  if (w.type === 'web' && !seen) return box.replaceChildren(); // une page ne peut pas être mise en pause : on l'enlève
  if (!el && seen) {
    el = document.createElement({ image: 'img', video: 'video', web: 'iframe' }[w.type]);
    const bad = () => { if (el.isConnected) toast(`Impossible d’afficher le fond « ${w.name} »`, true, 6000); };
    if (w.type === 'video') Object.assign(el, { loop: true, playsInline: true, muted: true });
    if (w.type === 'web') {
      el.setAttribute('sandbox', 'allow-scripts allow-same-origin'); // son origine (wall://…) n'est pas celle du lanceur
      el.inert = true; // ne prend ni le clavier ni la souris
      el.tabIndex = -1;
    } else el.onerror = bad;
    el.onload = el.onloadeddata = () => el.classList.add('on');
    el.src = w.url;
    box.append(el);
  }
  if (w.type === 'video' && el) {
    el.muted = st.wallSound !== true;
    if (seen && el.paused) el.play().catch(() => {});
    if (!seen) el.pause();
  }
}
document.addEventListener('visibilitychange', syncWall);

async function setWall(change) {
  const settings = await change;
  if (!settings) return; // choix annulé
  S.settings = { ...S.settings, ...settings };
  await loadWall();
  toast(S.wall ? `Fond d’accueil : ${S.wall.name}` : 'Fond d’accueil : image du jeu sélectionné');
}
async function wallSetting(change) {
  S.settings = await api.setSettings(change);
  // le son d'une page est réglé à son chargement
  if ('wallSound' in change && S.wall?.type === 'web') $('#wall').replaceChildren();
  syncWall();
}
function wallItems() {
  if (S.engine === undefined) {
    S.engine = null;
    api.wallEngine().catch(() => []).then((l) => { S.engine = l; if (S.overlay === 'menu' && S.menuPage === 'set:wall') renderMenu(); });
  }
  const st = S.settings, now = st.wallpaper, engine = S.engine || [];
  const mine = now && !engine.some((e) => e.path === now.path); // fichier choisi à la main
  const row = (icon, type, label, desc) => ({ icon, label, desc: mine && now.type === type ? now.name : desc, ...(mine && now.type === type ? { value: 'Actif', ok: true } : {}), act: () => setWall(api.wallPick(type)), keep: true });
  const dark = st.wallDark ?? 20;
  return [
    { icon: 'gamepad', label: 'Image du jeu sélectionné', desc: 'Le fond change avec le jeu', ...(now ? {} : { value: 'Actif', ok: true }), act: () => setWall(api.wallClear()), keep: true },
    row('image', 'image', 'Choisir une image…', 'JPG, PNG, WebP, GIF animé'),
    row('play', 'video', 'Choisir une vidéo…', 'MP4 ou WebM, lue en boucle'),
    row('monitor', 'web', 'Choisir une page HTML…', 'Elle peut utiliser les fichiers de son dossier, mais pas Internet'),
    now && { section: 'Réglages du fond' },
    now && { label: 'Assombrir', desc: 'Pour que les textes restent lisibles', value: `${dark} %`, cycle: true, act: () => wallSetting({ wallDark: dark >= 80 ? 0 : dark + 20 }), keep: true },
    now && { label: 'Aussi dans les autres onglets', desc: 'Sinon, seulement sur l’accueil', toggle: st.wallAll === true, act: () => wallSetting({ wallAll: st.wallAll !== true }), keep: true },
    now && now.type !== 'image' && { label: 'Son du fond', desc: 'Coupé quand le lanceur est réduit', toggle: st.wallSound === true, act: () => wallSetting({ wallSound: st.wallSound !== true }), keep: true },
    engine.length && { section: 'Vos fonds Wallpaper Engine' },
    engine.length && { note: 'Vidéos et pages web. Les « scènes » ont besoin du moteur de Wallpaper Engine : elles ne peuvent pas s’afficher ici.' },
    ...engine.map((e) => ({ img: e.preview, label: e.name, desc: WALL_TYPES[e.type], ...(now?.path === e.path ? { value: 'Actif', ok: true } : {}), act: () => setWall(api.wallUse(e.path)), keep: true })),
  ].filter(Boolean);
}
