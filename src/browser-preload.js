// Pages du navigateur : commandes à la manette (les pages web n'en ont pas)
// Stick gauche : curseur (A = clic) · stick droit / croix : défiler · B : page précédente (ferme l'onglet s'il n'y en a
// plus) · LB / RB : onglet précédent / suivant · Y : barre d'adresse · X : nouvel onglet · Menu : menu du navigateur ·
// Affichage : menu de gauche (Game Launcher) · Affichage + Menu : fermer le navigateur. Un clic de la manette dans un champ de texte ouvre le clavier à l'écran
// (interface du navigateur) ; le texte tapé arrive ici (browser:type) et s'insère dans ce champ.
const { ipcRenderer } = require('electron');

let prev = [], combo = false;
let cur = null, cx = 0, cy = 0, shown = 0;
function cursor() {
  if (cur) return cur;
  cur = document.createElement('div');
  cur.setAttribute('aria-hidden', 'true');
  cur.style.cssText = 'position:fixed;left:0;top:0;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;z-index:2147483647;pointer-events:none;'
    + 'background:rgba(214,58,85,.35);border:2px solid #fff;box-shadow:0 0 0 2px #d63a55,0 4px 14px rgba(0,0,0,.45);transition:opacity .25s;opacity:0';
  (document.body || document.documentElement).appendChild(cur);
  cx = innerWidth / 2; cy = innerHeight / 2;
  return cur;
}
// champ de saisie (texte, mot de passe, zone de texte, contenu modifiable)
const NOTEXT = /^(button|submit|reset|checkbox|radio|range|color|file|image|hidden|date|datetime-local|month|week|time)$/i;
const editable = (el) => !!el && !el.disabled && !el.readOnly && (el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !NOTEXT.test(el.type)));
const deep = () => { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; return a; };
let field = null;
function fieldKind(el) {
  const ty = (el.type || '').toLowerCase(), im = (el.inputMode || '').toLowerCase();
  if (ty === 'password') return 'password';
  if (ty === 'email' || im === 'email') return 'email';
  if (ty === 'url' || im === 'url') return 'url';
  if (ty === 'number' || ty === 'tel' || im === 'numeric' || im === 'decimal' || im === 'tel') return 'number';
  return 'text';
}
ipcRenderer.on('browser:type', (_e, cmd, text) => {
  const el = field?.isConnected ? field : deep();
  if (!editable(el)) return;
  if (cmd === 'reveal') { el.scrollIntoView({ block: 'center', inline: 'nearest' }); return; }
  if (deep() !== el) el.focus({ preventScroll: true });
  if (cmd === 'text') {
    // execCommand : comme une vraie frappe (événements beforeinput / input des sites, annulation)
    if (!document.execCommand('insertText', false, text) && 'setRangeText' in el) {
      try { el.setRangeText(text, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length, 'end'); } catch { el.value += text; }
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    }
  } else if (cmd === 'del') {
    if (!document.execCommand('delete') && 'value' in el) { el.value = el.value.slice(0, -1); el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' })); }
  } else if (cmd === 'enter') {
    const o = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
    const go = el.dispatchEvent(new KeyboardEvent('keydown', o));
    el.dispatchEvent(new KeyboardEvent('keypress', o));
    el.dispatchEvent(new KeyboardEvent('keyup', o));
    if (!go) return;
    if (el.tagName === 'TEXTAREA' || el.isContentEditable) document.execCommand('insertText', false, '\n');
    else if (el.form) { try { el.form.requestSubmit(); } catch { el.form.submit(); } }
  }
});
// élément défilant sous le curseur (listes, panneaux), sinon la page
function scrollable(el) {
  for (; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    const s = getComputedStyle(el);
    if (/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 2) return el;
  }
  return null;
}
function poll(now) {
  requestAnimationFrame(poll);
  if (!document.hasFocus()) { prev = []; return; }
  const pad = [...(navigator.getGamepads?.() || [])].find((p) => p && p.connected);
  if (!pad) return;
  const b = pad.buttons.map((x) => x.pressed);
  const down = (i) => b[i] && !prev[i];
  combo = b[8] && (combo || b[9]) || (prev[8] && combo);
  const dead = (v) => (Math.abs(v || 0) < 0.18 ? 0 : v);
  if (b[8] && b[9] && (down(8) || down(9))) ipcRenderer.send('browser:close');
  else if (down(1)) ipcRenderer.send('browser:back');
  else if (down(4)) ipcRenderer.send('browser:pad', 'prev');
  else if (down(5)) ipcRenderer.send('browser:pad', 'next');
  else if (down(3)) ipcRenderer.send('browser:pad', 'omnibox');
  else if (down(2)) ipcRenderer.send('browser:pad', 'newtab');
  else if (prev[8] && !b[8] && !combo) ipcRenderer.send('browser:pad', 'side'); // au relâchement : pas pendant Affichage + Menu
  else if (down(9) && !b[8]) ipcRenderer.send('browser:pad', 'menu');
  // curseur
  const lx = dead(pad.axes[0]), ly = dead(pad.axes[1]);
  if (lx || ly) {
    const c = cursor();
    const sp = 14 * (b[10] ? 2 : 1);
    cx = Math.max(0, Math.min(innerWidth - 1, cx + lx * Math.abs(lx) * sp));
    cy = Math.max(0, Math.min(innerHeight - 1, cy + ly * Math.abs(ly) * sp));
    c.style.transform = `translate(${cx}px, ${cy}px)`;
    c.style.opacity = '1';
    shown = now;
  } else if (cur && now - shown > 4000) cur.style.opacity = '0';
  if (down(0) && cur && cur.style.opacity === '1') {
    shown = now;
    ipcRenderer.send('browser:click', Math.round(cx), Math.round(cy));
    // clic dans un champ de texte : clavier à l'écran
    setTimeout(() => { const el = deep(); if (editable(el)) { field = el; ipcRenderer.send('browser:pad', 'keyboard:' + fieldKind(el)); } }, 120);
  }
  // défilement
  const rx = dead(pad.axes[2]), ry = dead(pad.axes[3]);
  const sy = ry * 26 + (b[12] ? -20 : 0) + (b[13] ? 20 : 0) + (pad.buttons[6]?.value > 0.1 ? -pad.buttons[6].value * 40 : 0) + (pad.buttons[7]?.value > 0.1 ? pad.buttons[7].value * 40 : 0);
  const sx = rx * 26 + (b[14] ? -20 : 0) + (b[15] ? 20 : 0);
  if (sx || sy) {
    const el = cur && cur.style.opacity === '1' ? scrollable(document.elementFromPoint(cx, cy)) : null;
    (el || window).scrollBy(sx, sy);
  }
  prev = b;
}
window.addEventListener('DOMContentLoaded', () => requestAnimationFrame(poll));
