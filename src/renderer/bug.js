// ================= Signaler un bug =================
// F8, ou L3 + R3 à la manette, sur l'écran qui pose problème (ou Paramètres › Lanceur, pour l'accueil) : capture du
// lanceur, aperçu, description facultative, puis envoi (bug.js du processus principal). Rien ne part sans « Envoyer ».
const BUG = { prev: null, text: '', page: '', busy: false };
const BUG_PAGES = { menu: 'Paramètres', shop: 'Boutique', videos: 'Vidéos', consoles: 'Consoles', files: 'Fichiers', sheet: 'Fiche du jeu', picker: 'Jaquettes', recap: 'Récap', search: 'Recherche', launch: 'Lancement d’un jeu', power: 'Alimentation', booklet: 'Notice' };
// écrans qui attendent une réponse ou peuvent se fermer seuls : pas de signalement par-dessus
const BUG_NOT = ['bug', 'kbd', 'qr', 'modal', 'confirm', 'capture', 'loading'];

function bugActions() {
  if (BUG.busy) return [];
  return [{ btn: 'A', label: 'Envoyer', act: bugSend }, { btn: 'X', label: 'Décrire le problème', act: bugDescribe }, { btn: 'B', label: 'Annuler', act: () => bugClose() }];
}
function bugPage() {
  if (S.overlay === 'menu') { const c = SETTINGS_CATS.find((x) => 'set:' + x.id === S.menuPage); return 'Paramètres' + (c ? ' › ' + c.label : ''); }
  return BUG_PAGES[S.overlay] || S.overlay || TABS[S.tab]?.label || 'Accueil';
}
async function openBug() {
  if (S.wifiSetup || BUG.busy || BUG_NOT.includes(S.overlay)) return;
  BUG.busy = true;
  let src;
  try { src = await api.bugCapture(); } catch (e) { toast(cleanErr(e), true); }
  BUG.busy = false;
  if (!src || BUG_NOT.includes(S.overlay)) return;
  let el = $('#bug');
  if (!el) {
    el = document.createElement('div');
    el.id = 'bug';
    el.innerHTML = '<div class="bug-box"><h3>Signaler un bug</h3><img alt=""><button class="bug-text" tabindex="-1"></button>'
      + '<p>La capture part avec ta description, le code de cette installation, le nom de ce PC et la version.</p>'
      + '<div class="bug-btns"><button class="btn ghost" data-bug="no" tabindex="-1">Annuler</button><button class="btn primary" data-bug="ok" tabindex="-1">Envoyer</button></div></div>';
    el.addEventListener('click', (e) => {
      if (BUG.busy) return;
      if (e.target === el || e.target.dataset.bug === 'no') bugClose();
      else if (e.target.dataset.bug === 'ok') bugSend();
      else if (e.target.closest('.bug-text')) bugDescribe();
    });
    document.body.appendChild(el);
  }
  Object.assign(BUG, { prev: S.overlay, text: '', page: bugPage() });
  el.querySelector('img').src = src;
  S.overlay = 'bug';
  document.body.classList.add('bug-on');
  el.classList.remove('hidden');
  requestAnimationFrame(() => el.classList.add('on'));
  sfx.select();
  bugDraw();
}
function bugDraw() {
  const t = $('#bug .bug-text'), ok = $('#bug [data-bug="ok"]');
  t.textContent = BUG.text || 'Décrire le problème (facultatif)';
  t.classList.toggle('blank', !BUG.text);
  ok.textContent = BUG.busy ? 'Envoi…' : 'Envoyer';
  ok.disabled = BUG.busy;
  updateUI();
}
async function bugDescribe() {
  const v = await askKeyboard('Que se passe-t-il ?', { value: BUG.text, max: 300, okLabel: 'Valider' });
  if (v != null) BUG.text = v.trim();
  if (S.overlay === 'bug') bugDraw();
}
async function bugSend() {
  if (BUG.busy) return;
  BUG.busy = true;
  bugDraw();
  let err = null;
  try { await api.bugSend(BUG.text, BUG.page); } catch (e) { err = e; }
  BUG.busy = false;
  if (!err) { bugClose(true); return toast('Bug envoyé, merci !'); }
  bugDraw(); // la capture est gardée : on peut réessayer
  toast(/fetch failed|timeout|aborted/i.test(String(err)) ? 'Envoi impossible : vérifie la connexion à Internet' : cleanErr(err), true, 5000);
}
function bugClose(sent = false) {
  if (!sent) { api.bugCancel(); sfx.back(); } else sfx.select();
  const el = $('#bug');
  el.classList.remove('on');
  document.body.classList.remove('bug-on');
  S.overlay = BUG.prev;
  setTimeout(() => { if (S.overlay !== 'bug' && !document.body.classList.contains('bug-on')) { el.classList.add('hidden'); el.querySelector('img').removeAttribute('src'); } }, 180);
  updateUI();
}
