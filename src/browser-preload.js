// Fenêtre navigateur : quelques commandes à la manette (les pages web n'en ont pas)
// B : page précédente (ferme la fenêtre s'il n'y en a plus) ; Select + Start : fermer ; sticks : défiler
const { ipcRenderer } = require('electron');

let prev = [];
function poll() {
  const pad = [...navigator.getGamepads()].find(Boolean);
  if (pad) {
    const now = pad.buttons.map((b) => b.pressed);
    const down = (i) => now[i] && !prev[i];
    if (now[8] && now[9] && (down(8) || down(9))) ipcRenderer.send('browser:close');
    else if (down(1)) ipcRenderer.send('browser:back');
    const dead = (v) => (Math.abs(v) < 0.2 ? 0 : v);
    const y = dead(pad.axes[1] || 0) || dead(pad.axes[3] || 0), x = dead(pad.axes[0] || 0) || dead(pad.axes[2] || 0);
    if (x || y) window.scrollBy(x * 22, y * 22);
    if (now[12]) window.scrollBy(0, -18);
    if (now[13]) window.scrollBy(0, 18);
    prev = now;
  }
  requestAnimationFrame(poll);
}
window.addEventListener('DOMContentLoaded', () => requestAnimationFrame(poll));
