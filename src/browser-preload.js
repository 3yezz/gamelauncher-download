// Pages du navigateur : commandes à la manette (les pages web n'en ont pas)
// Stick gauche : curseur (A = clic) · stick droit / croix : défiler · B : page précédente (ferme l'onglet s'il n'y en a
// plus) · LB / RB : onglet précédent / suivant · Y : barre d'adresse · X : nouvel onglet · Menu : menu du navigateur ·
// Affichage + Menu : fermer le navigateur
const { ipcRenderer } = require('electron');

let prev = [];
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
  const dead = (v) => (Math.abs(v || 0) < 0.18 ? 0 : v);
  if (b[8] && b[9] && (down(8) || down(9))) ipcRenderer.send('browser:close');
  else if (down(1)) ipcRenderer.send('browser:back');
  else if (down(4)) ipcRenderer.send('browser:pad', 'prev');
  else if (down(5)) ipcRenderer.send('browser:pad', 'next');
  else if (down(3)) ipcRenderer.send('browser:pad', 'omnibox');
  else if (down(2)) ipcRenderer.send('browser:pad', 'newtab');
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
  if (down(0) && cur && cur.style.opacity === '1') { shown = now; ipcRenderer.send('browser:click', Math.round(cx), Math.round(cy)); }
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
