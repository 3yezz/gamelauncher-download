// ================= Clavier à l'écran (manette) =================
// askKeyboard(titre, options) : saisie d'un texte (mot de passe Wi-Fi…) à la manette, au clavier ou à la souris.
// Rend le texte, ou null si annulé. AZERTY, majuscules (LB), symboles (RB), texte masqué affichable (Y).
const KB_ROWS = {
  abc: ['1234567890', 'azertyuiop', 'qsdfghjklm', 'wxcvbn@.-_'],
  sym: ['1234567890', '!?#$%&*()=', '+/\\:;"\'<>,', '[]{}~^|`€£'],
};
const KB_BOTTOM = [{ id: 'shift', label: 'Maj' }, { id: 'sym', label: '&123' }, { id: 'space', label: 'Espace' }, { id: 'del', label: 'Effacer' }, { id: 'ok', label: 'Valider' }];
const KB = { r: 1, c: 0, shift: false, sym: false, show: false, opts: null, resolve: null, prev: null };

function askKeyboard(title, opts = {}) {
  if (KB.resolve) closeKeyboard(null);
  return new Promise((resolve) => {
    KB.resolve = resolve;
    KB.opts = { secret: false, value: '', min: 0, okLabel: 'Valider', ...opts, title };
    KB.prev = S.overlay;
    Object.assign(KB, { r: 1, c: 0, shift: false, sym: false, show: false });
    let el = $('#kbd');
    if (!el) {
      el = document.createElement('div');
      el.id = 'kbd';
      el.innerHTML = '<div class="kb-box"><h3></h3><div class="kb-field"><input autocomplete="off" spellcheck="false"><button class="kb-eye" tabindex="-1"></button></div><p class="kb-hint"></p><div class="kb-keys"></div></div>';
      el.addEventListener('click', onKbClick);
      const input = el.querySelector('input');
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); kbSubmit(); }
        if (e.key === 'Escape') { e.preventDefault(); closeKeyboard(null); }
      });
      document.addEventListener('keydown', (e) => {
        // une touche du vrai clavier : la saisie passe directement dans le champ
        if (S.overlay !== 'kbd' || e.target === input || e.ctrlKey || e.altKey || e.metaKey) return;
        if (e.key.length === 1 || e.key === 'Backspace') { setInput('kb'); input.focus(); }
      }, true);
      document.body.appendChild(el);
    }
    el.querySelector('h3').textContent = title;
    el.querySelector('.kb-hint').textContent = KB.opts.hint || '';
    el.querySelector('input').value = KB.opts.value;
    S.overlay = 'kbd';
    document.body.classList.add('kbd-on');
    renderKeyboard();
    el.classList.remove('hidden');
    requestAnimationFrame(() => el.classList.add('on'));
    if (S.input === 'kb') setTimeout(() => el.querySelector('input').focus(), 30);
    sfx.select();
    updateUI();
  });
}
const kbInput = () => $('#kbd input');
const kbRows = () => KB_ROWS[KB.sym ? 'sym' : 'abc'].map((r) => [...r].map((ch) => (KB.shift && !KB.sym ? ch.toUpperCase() : ch)));

function renderKeyboard() {
  const el = $('#kbd');
  const input = kbInput();
  input.type = KB.opts.secret && !KB.show ? 'password' : 'text';
  el.querySelector('.kb-eye').innerHTML = KB.opts.secret ? ico('eye') : '';
  el.querySelector('.kb-eye').classList.toggle('hidden', !KB.opts.secret);
  el.querySelector('.kb-eye').classList.toggle('on', KB.show);
  const rows = kbRows();
  el.querySelector('.kb-keys').innerHTML = rows.map((row, r) => row.map((ch, c) =>
    `<button class="kb-k ${KB.r === r && KB.c === c ? 'foc' : ''}" data-r="${r}" data-c="${c}">${esc(ch)}</button>`).join('')).join('')
    + KB_BOTTOM.map((k, i) => `<button class="kb-k kb-wide kb-${k.id} ${KB.r === 4 && Math.floor(KB.c / 2) === i ? 'foc' : ''} ${(k.id === 'shift' && KB.shift) || (k.id === 'sym' && KB.sym) ? 'on' : ''}" data-r="4" data-c="${i * 2}">${esc(k.id === 'ok' ? KB.opts.okLabel : k.id === 'sym' && KB.sym ? 'abc' : k.label)}</button>`).join('');
  renderHints();
}
function kbType(s) {
  const input = kbInput();
  const max = KB.opts.max || 200;
  if (input.value.length + s.length > max) return;
  input.value += s;
  if (KB.shift && !KB.sym && s !== ' ') { KB.shift = false; renderKeyboard(); } // majuscule pour une seule lettre
}
function kbDel() { const input = kbInput(); input.value = input.value.slice(0, -1); }
function kbPress() {
  if (KB.r < 4) { kbType(kbRows()[KB.r][KB.c]); sfx.move(); return; }
  const k = KB_BOTTOM[Math.floor(KB.c / 2)].id;
  if (k === 'shift') { KB.shift = !KB.shift; KB.sym = false; }
  else if (k === 'sym') { KB.sym = !KB.sym; KB.shift = false; }
  else if (k === 'space') kbType(' ');
  else if (k === 'del') kbDel();
  else if (k === 'ok') return kbSubmit();
  sfx.move();
  renderKeyboard();
}
function kbSubmit() {
  const v = kbInput().value;
  if (KB.opts.min && v.length < KB.opts.min) { toast(`Au moins ${KB.opts.min} caractères`, true); return; }
  closeKeyboard(v);
}
function closeKeyboard(value) {
  const resolve = KB.resolve;
  KB.resolve = null;
  if (S.overlay === 'kbd') S.overlay = KB.prev && KB.prev !== 'kbd' ? KB.prev : null;
  document.body.classList.remove('kbd-on');
  const el = $('#kbd');
  if (el) {
    el.querySelector('input').blur();
    el.classList.remove('on');
    setTimeout(() => S.overlay !== 'kbd' && el.classList.add('hidden'), 180);
    el.querySelector('input').value = ''; // un mot de passe ne reste pas dans la page
  }
  if (value == null) sfx.back(); else sfx.select();
  updateUI();
  resolve?.(value);
}
function navKbd(btn) {
  kbInput().blur();
  if (btn === 'LEFT' || btn === 'RIGHT') {
    const step = KB.r === 4 ? 2 : 1, d = btn === 'LEFT' ? -step : step;
    KB.c = (KB.c + d + 10) % 10;
    if (KB.r === 4) KB.c -= KB.c % 2;
  } else {
    KB.r = (KB.r + (btn === 'UP' ? -1 : 1) + 5) % 5;
    if (KB.r === 4) KB.c -= KB.c % 2;
  }
  sfx.move();
  renderKeyboard();
}
function kbToggleShow() { if (!KB.opts.secret) return; KB.show = !KB.show; renderKeyboard(); }
function keyboardActions() {
  return [
    { btn: 'A', label: 'Touche', act: kbPress },
    { btn: 'X', label: 'Effacer', act: () => { kbDel(); sfx.move(); } },
    KB.opts?.secret && { btn: 'Y', label: KB.show ? 'Masquer' : 'Afficher', act: kbToggleShow },
    { btn: 'LB', label: 'Maj', act: () => { KB.shift = !KB.shift; KB.sym = false; renderKeyboard(); } },
    { btn: 'RB', label: KB.sym ? 'Lettres' : 'Symboles', act: () => { KB.sym = !KB.sym; KB.shift = false; renderKeyboard(); } },
    { btn: 'B', label: 'Annuler', act: () => closeKeyboard(null) },
    { btn: 'START', label: KB.opts?.okLabel || 'Valider', act: kbSubmit },
  ].filter(Boolean);
}
function onKbClick(e) {
  if (e.target.closest('.kb-eye')) return kbToggleShow();
  const k = e.target.closest('.kb-k');
  if (k) { KB.r = +k.dataset.r; KB.c = +k.dataset.c; return kbPress(); }
  if (e.target.id === 'kbd') closeKeyboard(null);
}
