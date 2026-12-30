// Clavier à l'écran du navigateur (manette) : en bas de la fenêtre, la page rétrécit au-dessus (bapi.kbd).
// Cible : un champ de l'interface (barre d'adresse, recherche…) ou le champ actif de la page (bapi.type).
// Manette : croix / stick = touches, A = touche, X = retour arrière, Y = espace, LB = majuscules, RB = symboles,
// Menu = valider, B = fermer. AZERTY en français, QWERTY sinon.
const OSK = { open: false, target: null, kind: 'text', tab: null, r: 1, c: 0, shift: false, sym: false };
const OSK_LETTERS = {
  azerty: ['1234567890', 'azertyuiop', 'qsdfghjklm', "wxcvbn'.-/"],
  qwerty: ['1234567890', 'qwertyuiop', "asdfghjkl'", 'zxcvbnm.-/'],
};
const OSK_SYM = ['1234567890', '@#$%&*()_+', '!?:;"=<>[]', '~^|\\{}€£`,'];
const BACKSPACE = '<svg viewBox="0 0 24 24"><path d="M9 5h11a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H9l-6-7z"/><path d="M12 9l6 6M18 9l-6 6"/></svg>';

function oskRows() {
  const letters = OSK.sym ? OSK_SYM : OSK_LETTERS[/^fr/i.test(I18N?.locale?.() || 'fr') ? 'azerty' : 'qwerty'];
  const rows = letters.map((row) => [...row].map((ch, c) => {
    const v = OSK.shift && !OSK.sym ? ch.toUpperCase() : ch;
    return { ch: v, label: esc(v), c, w: 1 };
  }));
  const dom = OSK.kind === 'email' ? '.fr' : '.com';
  rows.push([
    { act: 'shift', label: '⇧', c: 0, w: 1, on: OSK.shift },
    { act: 'sym', label: OSK.sym ? 'abc' : '&amp;123', c: 1, w: 1, on: OSK.sym },
    { ch: '@', label: '@', c: 2, w: 1 },
    { ch: ' ', label: esc(t('Espace')), c: 3, w: 3 },
    { ch: dom, label: dom, c: 6, w: 1 },
    { act: 'del', label: BACKSPACE, c: 7, w: 1 },
    { act: 'ok', label: esc(OSK.target === omni || OSK.target?.id === 'ntp-input' ? t('Aller') : t('Valider')), c: 8, w: 2 },
  ]);
  return rows;
}
const oskKeyAt = (rows, r, c) => rows[r].find((k) => c >= k.c && c < k.c + k.w) || rows[r][0];

function oskRender() {
  const el = $('#osk');
  const rows = oskRows(), fk = oskKeyAt(rows, OSK.r, OSK.c);
  el.querySelector('.k-keys').innerHTML = rows.map((row, r) => row.map((k) =>
    `<button class="k${k.act ? ' k-' + k.act : ''}${k.ch === ' ' ? ' k-space' : ''}${k.on ? ' on' : ''}${k === fk ? ' foc' : ''}" style="grid-column: span ${k.w}" data-k="${r},${k.c}" tabindex="-1">${k.label}</button>`).join('')).join('');
  el.querySelector('.k-hints').innerHTML = [['A', t('Touche')], ['X', t('Retour arrière')], ['Y', t('Espace')], ['LB', t('Maj')], ['RB', OSK.sym ? t('Lettres') : t('Symboles')], ['MENU', t('Valider')], ['B', t('Fermer')]]
    .map(([b, l]) => `<span>${glyph(b)} ${esc(l)}</span>`).join('');
}

// target : un <input> de l'interface, ou 'page' (champ de la page touché à la manette)
function oskOpen(target, kind = 'text') {
  if (OSK.open && OSK.target === target) return;
  Object.assign(OSK, { open: true, target, kind, tab: S.active, r: 1, c: 0, shift: false, sym: kind === 'number' });
  const el = $('#osk');
  el.classList.remove('hidden');
  document.body.classList.add('kbd-on');
  oskRender();
  if (kind === 'url' && target?.select) target.select(); // adresse : la frappe la remplace, comme dans un navigateur
  requestAnimationFrame(() => {
    if (!OSK.open) return;
    const h = el.offsetHeight;
    document.documentElement.style.setProperty('--kbh', h + 'px');
    bapi.kbd(h, target === 'page');
  });
  renderHints();
}
function oskClose(focusPage = true) {
  if (!OSK.open) return;
  const target = OSK.target;
  OSK.open = false;
  OSK.target = null;
  $('#osk').classList.add('hidden');
  document.body.classList.remove('kbd-on');
  document.documentElement.style.setProperty('--kbh', '0px');
  bapi.kbd(0, false);
  if (target === 'page' && focusPage) bapi.tab('focusPage');
  renderHints();
}

function oskSend(cmd, text) {
  const el = OSK.target;
  if (el === 'page') { bapi.type(cmd, text); if (cmd === 'enter') oskClose(); return; }
  if (!el?.isConnected) return oskClose(false);
  if (document.activeElement !== el) el.focus();
  if (cmd === 'enter') {
    oskClose(false);
    if (el.form) el.form.requestSubmit();
    else el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    return;
  }
  let s = el.selectionStart ?? el.value.length, e = el.selectionEnd ?? s;
  if (cmd === 'del' && s === e) s = Math.max(0, s - 1);
  el.setRangeText(cmd === 'text' ? text : '', s, e, 'end');
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
function oskPress(k) {
  if (k.ch != null) {
    oskSend('text', k.ch);
    if (OSK.shift && !OSK.sym) { OSK.shift = false; oskRender(); } // majuscule pour une seule lettre
    return;
  }
  if (k.act === 'shift') { OSK.shift = !OSK.shift; OSK.sym = false; }
  else if (k.act === 'sym') { OSK.sym = !OSK.sym; OSK.shift = false; }
  else if (k.act === 'del') oskSend('del');
  else if (k.act === 'ok') return oskSend('enter');
  oskRender();
}
function oskMove(dx, dy) {
  const rows = oskRows();
  const k = oskKeyAt(rows, OSK.r, OSK.c);
  if (dx) {
    const row = rows[OSK.r], i = row.indexOf(k);
    OSK.c = row[(i + dx + row.length) % row.length].c;
  } else {
    // même colonne (milieu de la touche large) dans la rangée voisine
    const mid = k.c + Math.floor((k.w - 1) / 2);
    OSK.r = (OSK.r + dy + rows.length) % rows.length;
    OSK.c = oskKeyAt(rows, OSK.r, Math.max(k.c, Math.min(mid, k.c + k.w - 1))).c;
  }
  oskRender();
}
// B : ferme le clavier ; dans la barre d'adresse, comme Échap (adresse rétablie, retour à la page)
function oskCancel() {
  const el = OSK.target;
  oskClose(el === 'page');
  if (el === omni) omni.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
}
// boutons de la manette quand le clavier est ouvert (pollPad de browser.js)
function oskPad(down, dir, b) {
  if (dir) oskMove(dir[0], dir[0] ? 0 : dir[1]);
  if (down(0)) { const rows = oskRows(); oskPress(oskKeyAt(rows, OSK.r, OSK.c)); }
  else if (down(1)) oskCancel();
  else if (down(2)) oskSend('del');
  else if (down(3)) oskSend('text', ' ');
  else if (down(4)) { OSK.shift = !OSK.shift; OSK.sym = false; oskRender(); }
  else if (down(5)) { OSK.sym = !OSK.sym; OSK.shift = false; oskRender(); }
  else if (down(9) && !b[8]) oskSend('enter');
}

$('#osk .k-close').innerHTML = ico('close');
$('#osk .k-close').title = t('Fermer le clavier');
// souris : les touches ne prennent pas le focus (le champ le garde)
$('#osk').addEventListener('mousedown', (e) => e.preventDefault());
$('#osk').addEventListener('click', (e) => {
  if (e.target.closest('.k-close')) return oskCancel();
  const b = e.target.closest('[data-k]');
  if (!b) return;
  const [r, c] = b.dataset.k.split(',').map(Number);
  OSK.r = r; OSK.c = c;
  oskPress(oskKeyAt(oskRows(), r, c));
});
