// Lecteur GBA de Game Launcher : mGBA (WebAssembly) dans la fenêtre, menu de pause au style du lanceur, manette.
// Manette : A/B, LB/RB (et gâchettes) = L/R, Menu = Start, Affichage = Select, Y maintenu = avance rapide,
// bouton Xbox ou Affichage + Menu = menu du jeu. Clavier (mGBA) : flèches, X = A, Z = B, A/S = L/R, Entrée = Start,
// Retour arrière = Select ; Échap = menu du jeu.
import mGBA from './mgba/mgba.wrapper.js';

const t = (s) => (window.I18N ? I18N.t(s) : s);
const $ = (s) => document.querySelector(s);
const canvas = $('#screen');
let M = null, info = null, paths = null;
let menuOpen = false, menuIdx = 0, slot = 1, fast = false, quitting = false;
let input = 'pad';

// ---------- affichage ----------
function fit() {
  const k = Math.min(innerWidth / 240, innerHeight / 160) * 0.96;
  canvas.style.width = Math.floor(240 * k) + 'px';
  canvas.style.height = Math.floor(160 * k) + 'px';
}
addEventListener('resize', fit);
fit();

let toastTimer = 0;
function toast(html, ms = 2600) {
  const el = $('#toast');
  el.innerHTML = html;
  el.classList.remove('hidden', 'fade');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.classList.add('fade'); setTimeout(() => el.classList.add('hidden'), 320); }, ms);
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KEYCAP = { A: 'Entrée', B: 'Échap', MENU: 'Échap', LR: '← →' };
const PADCAP = { A: 'A', B: 'B', MENU: '⊞', LR: '◀ ▶' };
const glyph = (b) => `<span class="glyph g-${b}">${esc((input === 'pad' ? PADCAP : KEYCAP)[b] || b)}</span>`;

function fail(msg) {
  const l = $('#loading');
  l.classList.remove('hidden');
  l.classList.add('error');
  $('#loading-text').innerHTML = `${esc(t('Le jeu n’a pas pu démarrer'))}<br><small>${esc(msg)}</small><br><br>${glyph('B')} ${esc(t('Fermer'))}`;
  quitting = true;
}

// ---------- démarrage ----------
async function start() {
  try {
    info = await gbaApi.start();
    document.title = info.name;
    $('#menu-title').textContent = info.name;
    M = await mGBA({ canvas });
    await M.FSInit();
    paths = M.filePaths();
    const FS = M.FS;
    const put = (file, data) => { try { FS.unlink(file); } catch {} FS.writeFile(file, data); };
    put(`${paths.gamePath}/${info.file}`, info.rom);
    if (info.save) put(`${paths.savePath}/${info.base}.sav`, info.save);
    for (const [n, data] of Object.entries(info.states || {})) put(`${paths.saveStatePath}/${info.base}.ss${n}`, data);
    M.addCoreCallbacks({ saveDataUpdatedCallback: () => scheduleSave() });
    if (!M.loadGame(`${paths.gamePath}/${info.file}`)) throw new Error(t('ROM refusée par l’émulateur'));
    try { M.resumeAudio(); } catch {}
    $('#loading').classList.add('hidden');
    toast(`<b>${esc(info.name)}</b> · ${esc(t('Menu du jeu'))} : ${glyph('MENU')}`, 4200);
    startedAt = performance.now();
    requestAnimationFrame(pollPad);
  } catch (e) {
    console.error(e);
    fail(e?.message || String(e));
  }
}

// ---------- sauvegardes (pile de la cartouche) ----------
let saveTimer = 0;
function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(flushSave, 1500); }
async function flushSave() {
  clearTimeout(saveTimer);
  try { const s = M?.getSave(); if (s?.length) await gbaApi.save(new Uint8Array(s)); } catch (e) { console.error('sauvegarde', e); }
}
function stateFile(n) {
  const want = `${info.base}.ss${n}`;
  try {
    const names = M.FS.readdir(paths.saveStatePath);
    if (names.includes(want)) return `${paths.saveStatePath}/${want}`;
    const any = names.find((f) => f.endsWith(`.ss${n}`));
    if (any) return `${paths.saveStatePath}/${any}`;
  } catch {}
  return null;
}
async function saveState() {
  if (!M.saveState(slot)) return toast(esc(t('Impossible de sauvegarder l’état')));
  const f = stateFile(slot);
  if (f) await gbaApi.state(slot, new Uint8Array(M.FS.readFile(f)));
  info.states[slot] = true;
  closeMenu();
  toast(esc(t(`État sauvegardé (emplacement ${slot})`)));
}
function loadState() {
  if (!info.states?.[slot]) return toast(esc(t('Emplacement vide')));
  if (!M.loadState(slot)) return toast(esc(t('Impossible de charger l’état')));
  closeMenu();
  toast(esc(t(`État chargé (emplacement ${slot})`)));
}
async function quit() {
  if (quitting && M) return;
  quitting = true;
  try { M?.pauseGame(); } catch {}
  await flushSave();
  gbaApi.quit();
}
addEventListener('beforeunload', () => { try { const s = M?.getSave(); if (s?.length) gbaApi.save(new Uint8Array(s)); } catch {} });

// ---------- menu du jeu ----------
function items() {
  return [
    { label: 'Reprendre', act: closeMenu },
    { label: 'Emplacement', value: String(slot), arrows: true, left: () => { slot = slot === 1 ? 3 : slot - 1; }, right: () => { slot = slot === 3 ? 1 : slot + 1; },
      sub: info?.states?.[slot] ? 'Un état est enregistré ici' : 'Vide' },
    { label: 'Sauvegarder l’état', act: saveState },
    { label: 'Charger l’état', act: loadState, off: !info?.states?.[slot] },
    { label: 'Avance rapide', value: fast ? 'Oui' : 'Non', act: () => setFast(!fast), sub: 'Aussi en maintenant Y' },
    { label: 'Plein écran', act: () => gbaApi.fullscreen() },
    { label: 'Recommencer', act: () => { M.quickReload(); closeMenu(); } },
    { label: 'Quitter le jeu', danger: true, act: quit, sub: 'La partie sauvegardée dans le jeu est gardée' },
  ];
}
function renderMenu() {
  const list = items();
  menuIdx = Math.max(0, Math.min(menuIdx, list.length - 1));
  $('#menu-list').innerHTML = list.map((it, i) => `<li data-i="${i}" class="${i === menuIdx ? 'foc' : ''} ${it.danger ? 'danger' : ''} ${it.off ? 'off' : ''}">
    <span class="lab">${esc(t(it.label))}${it.sub ? `<span class="sub">${esc(t(it.sub))}</span>` : ''}</span>
    ${it.value ? `<em class="${it.arrows ? 'arrows' : ''}">${esc(t(it.value))}</em>` : ''}</li>`).join('');
  $('#hints').innerHTML = `<span>${glyph('LR')} ${esc(t('Choisir'))}</span><span>${glyph('A')} ${esc(t('Valider'))}</span><span>${glyph('B')} ${esc(t('Reprendre'))}</span>`;
}
function openMenu() {
  if (!M || menuOpen || quitting) return;
  menuOpen = true;
  releaseAll();
  try { M.toggleInput(false); M.pauseGame(); } catch {}
  menuIdx = 0;
  renderMenu();
  $('#menu').classList.remove('hidden');
  $('#hints').classList.remove('hidden');
}
function closeMenu() {
  if (!menuOpen) return;
  menuOpen = false;
  $('#menu').classList.add('hidden');
  $('#hints').classList.add('hidden');
  try { M.toggleInput(true); M.resumeGame(); M.resumeAudio(); } catch {}
}
function menuMove(d) { menuIdx = (menuIdx + d + items().length) % items().length; renderMenu(); }
function menuSide(d) { const it = items()[menuIdx]; const f = d < 0 ? it.left : it.right; if (f) { f(); renderMenu(); } }
async function menuOk() { const it = items()[menuIdx]; if (it.off) return; if (it.act) await it.act(); else menuSide(1); if (menuOpen) renderMenu(); }
function setFast(on) { fast = on; try { M.setFastForwardMultiplier(on ? 3 : 1); } catch {} }

$('#menu-list').addEventListener('click', (e) => { const li = e.target.closest('li'); if (!li) return; menuIdx = +li.dataset.i; menuOk(); });
$('#menu').addEventListener('click', (e) => { if (e.target.id === 'menu') closeMenu(); });
addEventListener('mousemove', () => { document.body.classList.add('mouse'); clearTimeout(window.__m); window.__m = setTimeout(() => document.body.classList.remove('mouse'), 2000); });

addEventListener('keydown', (e) => {
  if (input !== 'key') { input = 'key'; if (menuOpen) renderMenu(); }
  if (quitting && !M) { if (e.key === 'Escape') gbaApi.quit(); return; }
  if (e.key === 'F11') { e.preventDefault(); gbaApi.fullscreen(); return; }
  if (!menuOpen) { if (e.key === 'Escape') { e.preventDefault(); openMenu(); } return; }
  e.preventDefault();
  e.stopPropagation();
  if (e.key === 'ArrowUp') menuMove(-1);
  else if (e.key === 'ArrowDown') menuMove(1);
  else if (e.key === 'ArrowLeft') menuSide(-1);
  else if (e.key === 'ArrowRight') menuSide(1);
  else if (e.key === 'Enter' || e.key === ' ') menuOk();
  else if (e.key === 'Escape' || e.key === 'Backspace') closeMenu();
}, true);

// ---------- manette (API Gamepad, disposition standard) ----------
const MAP = { 0: 'A', 1: 'B', 4: 'L', 5: 'R', 6: 'L', 7: 'R', 8: 'Select', 9: 'Start', 12: 'Up', 13: 'Down', 14: 'Left', 15: 'Right' };
const held = new Set();
let prev = [], repeatAt = 0, ffHeld = false;
function releaseAll() { for (const b of held) { try { M.buttonUnpress(b); } catch {} } held.clear(); if (ffHeld) { ffHeld = false; setFast(false); } }
function pollPad(now) {
  requestAnimationFrame(pollPad);
  const pad = [...(navigator.getGamepads?.() || [])].find((p) => p && p.connected);
  if (!pad) return;
  const b = pad.buttons.map((x) => x.pressed || x.value > 0.5);
  const ax = pad.axes || [];
  const down = (i) => b[i] && !prev[i];
  if (b.some(Boolean) && input !== 'pad') { input = 'pad'; if (menuOpen) renderMenu(); }
  if (quitting && !M) { if (down(1)) gbaApi.quit(); prev = b; return; }

  if (down(16) || (b[8] && b[9] && (down(8) || down(9)))) { menuOpen ? closeMenu() : openMenu(); prev = b; return; }
  if (menuOpen) {
    const up = b[12] || ax[1] < -0.6, dn = b[13] || ax[1] > 0.6, lf = b[14] || ax[0] < -0.6, rt = b[15] || ax[0] > 0.6;
    const any = up || dn || lf || rt;
    if (any && now >= repeatAt) {
      repeatAt = now + (repeatAt && prev.dir ? 140 : 320);
      if (up) menuMove(-1); else if (dn) menuMove(1); else if (lf) menuSide(-1); else if (rt) menuSide(1);
    }
    if (!any) repeatAt = 0;
    if (down(0)) menuOk();
    if (down(1)) closeMenu();
    prev = b; prev.dir = any;
    return;
  }
  // jeu : boutons + stick gauche comme croix
  const want = new Set();
  for (const [i, name] of Object.entries(MAP)) if (b[i] && !(b[8] && b[9])) want.add(name);
  if (ax[0] < -0.5) want.add('Left'); if (ax[0] > 0.5) want.add('Right');
  if (ax[1] < -0.5) want.add('Up'); if (ax[1] > 0.5) want.add('Down');
  for (const name of want) if (!held.has(name)) { M.buttonPress(name); held.add(name); }
  for (const name of [...held]) if (!want.has(name)) { M.buttonUnpress(name); held.delete(name); }
  if (b[3] !== ffHeld) { ffHeld = !!b[3]; if (!fast) try { M.setFastForwardMultiplier(ffHeld ? 3 : 1); } catch {} }
  prev = b;
}

let startedAt = 0;
// fenêtre quittée (Alt+Tab, bouton Xbox) : le jeu se met en pause dans le menu
addEventListener('blur', () => { if (M && !menuOpen && !quitting && performance.now() - startedAt > 3000) openMenu(); });
start();
