const btn = (name) => document.querySelector(`[data-act="${name}"]`);
const set = (name, icon, title) => { btn(name).innerHTML = ico(icon); btn(name).title = title; btn(name).setAttribute('aria-label', title); };
if (navigator.platform.startsWith('Mac')) btn('close').title = 'Quitter (⌘W)';
const STATUS = { ok: 'Page chargée', loading: 'Chargement…', error: 'Connexion impossible' };

document.querySelector('#bar').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) cloudbar.action(b.dataset.act);
});
cloudbar.onState((s) => {
  document.querySelector('#bar').classList.toggle('on', s.shown);
  const launcher = btn('launcher');
  const pads = {waiting:'Initialisation de la manette', missing:'Manette non détectée — appuyez sur un bouton', paused:'Manette en pause', idle:'Manette détectée', pressed:'Commande envoyée'};
  launcher.dataset.pad = s.pad || '';
  launcher.title = (pads[s.pad] ? pads[s.pad] + ' · ' : '') + 'Revenir au lanceur (le jeu reste ouvert)';
  launcher.setAttribute('aria-label', launcher.title);
  set('mute', s.muted ? 'mute' : 'sound', s.muted ? 'Remettre le son' : 'Couper le son');
  set('fullscreen', s.fullscreen ? 'shrink' : 'expand', s.fullscreen ? 'Quitter le plein écran (F11)' : 'Plein écran (F11)');
  set('discreet', s.discreet ? 'eye-off' : 'eye', s.discreet
    ? 'Barre discrète : souris tout en haut pour l’afficher. Cliquer pour l’afficher à chaque mouvement'
    : 'Barre affichée à chaque mouvement de souris. Cliquer pour ne l’afficher que tout en haut');
  btn('mute').classList.toggle('active', s.muted);
  btn('discreet').classList.toggle('active', s.discreet);
  btn('tile').disabled = !s.several;
  btn('consoles').classList.toggle('active', s.remote);
  const dot = document.querySelector('#dot');
  dot.className = s.status;
  dot.title = STATUS[s.status];
});
// capture enregistrée : coche verte un instant
cloudbar.onDone((name) => {
  const b = btn(name), icon = b.dataset.ico;
  b.innerHTML = ico('check');
  b.classList.add('done');
  setTimeout(() => { b.innerHTML = ico(icon); b.classList.remove('done'); }, 1500);
});
