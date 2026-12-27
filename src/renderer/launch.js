// Écran de lancement : image du jeu en plein écran et barre de progression, jusqu'à l'arrivée de la fenêtre du jeu.
// La durée réelle est inconnue : la barre avance de plus en plus lentement, et se remplit quand le jeu est là.
// S.launch : { id, timer }
const LAUNCH_TEXT = {
  steam: 'Steam prépare le jeu…', epic: 'Epic Games prépare le jeu…', xbox: 'Windows prépare le jeu…', manual: 'Le jeu démarre…',
};
function showLaunch(g) {
  hideLaunch();
  const cloud = g.source === 'cloud' || CLOUD_LINK.test(g.link || '');
  const l = (S.launch = { id: g.id });
  S.overlay = 'launch';
  $('#ln-title').textContent = cloud ? 'Lancement sur le Cloud Gaming…' : `Lancement de ${g.name}…`;
  $('#ln-text').textContent = cloud ? `Connexion au serveur de jeu pour « ${g.name} »` : LAUNCH_TEXT[g.source] || `Ouverture de l’émulateur ${SRC[g.source] === 'SWITCH 2' ? 'Switch 2' : SRC[g.source] || ''}…`;
  $('#ln-time').textContent = g.playtime >= 60 ? `${fmtPlaytime(g.playtime)} de jeu` : '';
  const bg = $('#ln-bg');
  bg.className = '';
  bg.style.backgroundImage = '';
  bg.innerHTML = '';
  artFor(g).then((a) => {
    const img = a.hero || a.cover;
    if (S.launch !== l || !img) return;
    const css = `url(${JSON.stringify(img.url)})`;
    bg.style.backgroundImage = css;
    if (img.ratio >= 1.4) return;
    // pas d'image large : jaquette entière à droite, sur son propre fond flou
    bg.className = 'tall';
    const c = document.createElement('div');
    c.style.backgroundImage = css;
    bg.append(c);
  });
  const el = $('#launch');
  el.classList.remove('hidden', 'done');
  document.body.classList.add('launch-on');
  l.timer = setTimeout(hideLaunch, 45000);
  updateUI();
}
function hideLaunch() {
  if (!S.launch) return;
  clearTimeout(S.launch.timer);
  S.launch = null;
  if (S.overlay === 'launch') S.overlay = null;
  $('#launch').classList.add('hidden');
  document.body.classList.remove('launch-on');
  updateUI();
}
api.onLaunchDone(() => {
  const l = S.launch;
  if (!l) return;
  $('#launch').classList.add('done');
  setTimeout(() => { if (S.launch === l) hideLaunch(); }, 900);
});
