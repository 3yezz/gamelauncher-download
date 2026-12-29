// ================= Explorateur de fichiers intégré (Windows) =================
// Remplace la fenêtre de choix de Windows (dossier de jeux, fond d'accueil, exécutable, image, émulateur) et
// l'Explorateur (« Ouvrir le dossier » d'un jeu, en lecture seule). Même présentation que les Paramètres :
// emplacements à gauche, contenu du dossier à droite ; manette, clavier et souris.
const FX = { req: null, dir: null, items: [], idx: 0, zone: 'list', nav: [], navIdx: 0, prev: null, last: {}, drives: [], places: [] };
const FX_EXT = { image: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'], play: ['mp4', 'webm', 'm4v', 'mkv', 'avi', 'mov'], gamepad: ['exe', 'lnk', 'bat', 'url'], monitor: ['html', 'htm'], sound: ['mp3', 'wav', 'flac', 'ogg'] };
const FX_PLACE = { desktop: 'monitor', documents: 'books', downloads: 'download', pictures: 'image', videos: 'play', music: 'sound' };
const fxExt = (name) => (name.includes('.') ? name.split('.').pop().toLowerCase() : '');
const fxIcon = (e) => (e.dir ? 'folder' : Object.keys(FX_EXT).find((k) => FX_EXT[k].includes(fxExt(e.name))) || 'list');
const fxNum = (v) => v.toFixed(1).replace('.', ',').replace(',0', '');
const fxSize = (n) => (n == null ? '' : n >= 1e9 ? fxNum(n / 1e9) + ' Go' : n >= 1e6 ? fxNum(n / 1e6) + ' Mo' : Math.max(1, Math.round(n / 1e3)) + ' Ko');
const fxDate = (t) => (t ? new Date(t).toLocaleDateString(I18N.locale(), { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
const fxKey = () => FX.req.kind || (FX.req.folder ? 'dossier' : 'fichier');
const fxFocusable = (m) => m && !m.section && !m.note;

api.onFilesOpen?.((r) => openFiles(r));

async function openFiles(r) {
  if (S.overlay === 'files') finishFiles(null); // une nouvelle demande remplace l'ancienne
  FX.req = r;
  FX.prev = S.overlay;
  document.activeElement?.blur?.(); // champ du formulaire : les touches iraient à la saisie
  let el = $('#files');
  if (!el) {
    el = document.createElement('div');
    el.id = 'files';
    el.className = 'menu setpage hidden';
    el.innerHTML = '<nav class="fx-nav" aria-label="Emplacements"></nav><h3></h3><div class="fx-path"></div><div class="fx-list"></div>';
    el.addEventListener('click', onFilesClick);
    el.addEventListener('mousemove', onFilesHover);
    document.body.appendChild(el);
  }
  S.overlay = 'files';
  document.body.classList.add('files-on');
  const roots = await api.filesList(null);
  FX.drives = roots?.drives || [];
  FX.places = roots?.places || [];
  FX.nav = [{ name: 'Ce PC', icon: 'pc', path: null }, ...FX.places.map((p) => ({ name: p.name, icon: FX_PLACE[p.key] || 'folder', path: p.path })),
    ...FX.drives.map((d) => ({ name: 'Disque ' + d.name, icon: 'pc', path: d.path })), { name: 'Annuler', icon: 'back', cancel: true }];
  FX.zone = 'list';
  await goFiles(r.start || FX.last[fxKey()] || null);
  el.classList.remove('hidden');
  requestAnimationFrame(() => el.classList.add('on'));
  sfx.select();
  updateUI();
}

async function goFiles(dir, focusPath) {
  const d = dir ? await api.filesList(dir) : null;
  if (S.overlay !== 'files') return;
  FX.dir = d ? d.dir : null;
  FX.items = filesItems(d);
  const at = focusPath ? FX.items.findIndex((m) => m.path === focusPath) : -1;
  FX.idx = at >= 0 ? at : Math.max(0, FX.items.findIndex(fxFocusable));
  renderFiles();
}

function filesItems(d) {
  const req = FX.req;
  if (!d) {
    return [
      ...(FX.places.length ? [{ section: 'Emplacements' }] : []),
      ...FX.places.map((p) => ({ icon: FX_PLACE[p.key] || 'folder', name: p.name, desc: p.path, path: p.path, dir: true })),
      { section: 'Disques' },
      ...FX.drives.map((v) => ({ icon: 'pc', name: 'Disque ' + v.name, desc: v.total ? `${fxSize(v.free)} libres sur ${fxSize(v.total)}` : '', path: v.path, dir: true })),
    ];
  }
  const out = [];
  if (req.folder && !req.browse) out.push({ icon: 'check', name: 'Choisir ce dossier', desc: d.dir, primary: true, choose: d.dir });
  if (d.parent !== undefined) out.push({ icon: 'back', name: 'Dossier parent', up: true, dir: true, path: d.parent });
  if (d.error) out.push({ note: d.error });
  let shown = 0;
  for (const e of d.entries) {
    const okFile = !req.folder && (!req.exts?.length || req.exts.includes(fxExt(e.name)));
    if (!e.dir && !req.browse && !okFile) continue;
    out.push({ icon: fxIcon(e), name: e.name, desc: e.dir ? '' : [fxSize(e.size), fxDate(e.mtime)].filter(Boolean).join(' · '), path: e.path, dir: e.dir, pick: !e.dir && okFile && !req.browse });
    shown++;
  }
  if (!d.error && !shown) out.push({ note: d.entries.length ? `Aucun ${req.kind ? 'fichier « ' + req.kind + ' »' : 'élément à choisir'} dans ce dossier` : 'Dossier vide' });
  if (d.truncated) out.push({ note: 'Dossier très grand : seuls les 3 000 premiers éléments sont affichés' });
  return out;
}

function renderFiles() {
  const el = $('#files'), req = FX.req;
  const navCur = FX.nav.reduce((best, n, i) => {
    if (n.cancel) return best;
    const hit = n.path === null ? FX.dir === null : FX.dir && (FX.dir + '\\').toLowerCase().startsWith(n.path.replace(/\\?$/, '\\').toLowerCase());
    return hit && (best < 0 || (n.path || '').length > (FX.nav[best].path || '').length) ? i : best;
  }, -1);
  el.querySelector('.fx-nav').innerHTML = `<div class="set-me"><b class="set-pic">${ico('folder')}</b><span>Fichiers<small>${esc(req.browse ? 'Lecture seule' : req.folder ? 'Choisir un dossier' : req.kind || 'Choisir un fichier')}</small></span></div>`
    + FX.nav.map((n, i) => `<button data-n="${i}" class="${n.cancel ? 'set-close' : ''} ${i === navCur ? 'cur' : ''} ${FX.zone === 'nav' && i === FX.navIdx ? 'foc' : ''}">${ico(n.icon)}${esc(n.cancel && req.browse ? 'Fermer' : n.name)}</button>`).join('');
  el.querySelector('h3').textContent = req.title || (req.folder ? 'Choisir un dossier' : 'Choisir un fichier');
  el.querySelector('.fx-path').textContent = FX.dir ? 'Ce PC › ' + FX.dir.replace(/\\$/, '').split('\\').join(' › ') : 'Ce PC';
  el.querySelector('.fx-list').innerHTML = FX.items.map((m, i) => m.section ? `<div class="mi-section">${esc(m.section)}</div>`
    : m.note ? `<div class="mi-note">${esc(m.note)}</div>`
    : `<button class="mi ${m.desc ? 'two' : ''} ${m.primary ? 'primary' : ''} ${m.up ? 'fx-up' : ''} ${!m.dir && !m.pick && !m.primary ? 'fx-dim' : ''}" data-i="${i}"><b class="mi-ico">${ico(m.icon)}</b><span>${esc(m.name)}${m.desc ? `<small>${esc(m.desc)}</small>` : ''}</span>${m.dir && !m.up ? '<i class="mi-arrow">›</i>' : ''}</button>`).join('');
  el.querySelector('.fx-list').scrollTop = 0;
  focusFiles();
}
function focusFiles() {
  const el = $('#files');
  el.querySelectorAll('.fx-list .mi').forEach((b) => b.classList.toggle('on', FX.zone === 'list' && +b.dataset.i === FX.idx));
  el.querySelectorAll('.fx-nav [data-n]').forEach((b) => b.classList.toggle('foc', FX.zone === 'nav' && +b.dataset.n === FX.navIdx));
  (FX.zone === 'list' ? el.querySelector('.fx-list .mi.on') : el.querySelector('.fx-nav .foc'))?.scrollIntoView({ block: 'nearest' });
  renderHints();
}

// A / clic : ouvrir un dossier, choisir un fichier, ou « Choisir ce dossier »
async function activateFiles(m) {
  if (!m) return;
  if (m.choose) return finishFiles(m.choose);
  if (m.dir) { sfx.select(); return goFiles(m.path, m.up ? FX.dir : null); }
  if (m.pick) return finishFiles(m.path);
  sfx.back?.();
}
function upFiles() {
  if (FX.dir === null) return finishFiles(null);
  sfx.move();
  const d = FX.items.find((m) => m.up);
  return goFiles(d ? d.path : null, FX.dir);
}
async function finishFiles(p) {
  const req = FX.req;
  if (!req) return;
  if (p && req.id) {
    const ok = await api.filesDone(req.id, p);
    if (!ok) { toast?.('Ce choix ne convient pas'); return; }
  } else if (req.id) api.filesDone(req.id, null);
  if (FX.dir) FX.last[fxKey()] = p && !req.folder ? p.replace(/\\[^\\]+$/, '') : FX.dir;
  FX.req = null;
  if (S.overlay === 'files') S.overlay = FX.prev && FX.prev !== 'files' ? FX.prev : null;
  document.body.classList.remove('files-on');
  const el = $('#files');
  el.classList.remove('on');
  setTimeout(() => S.overlay !== 'files' && el.classList.add('hidden'), 200);
  if (p) sfx.select(); else sfx.back?.();
  updateUI();
}

function navFiles(btn) {
  if (FX.zone === 'list') {
    if (btn === 'LEFT') { FX.zone = 'nav'; FX.navIdx = Math.max(0, $('#files .fx-nav .cur') ? +$('#files .fx-nav .cur').dataset.n : 0); sfx.move(); return focusFiles(); }
    if (btn === 'RIGHT') return;
    const n = FX.items.length, step = { UP: -1, DOWN: 1, LB: -10, RB: 10 }[btn];
    let i = FX.idx;
    if (Math.abs(step) === 1) { do i = (i + step + n) % n; while (!fxFocusable(FX.items[i]) && i !== FX.idx); }
    else { i = clamp(i + step, 0, n - 1); while (i < n - 1 && !fxFocusable(FX.items[i])) i++; while (i > 0 && !fxFocusable(FX.items[i])) i--; }
    if (i !== FX.idx && fxFocusable(FX.items[i])) { FX.idx = i; sfx.move(); focusFiles(); }
    return;
  }
  if (btn === 'RIGHT') { FX.zone = 'list'; sfx.move(); return focusFiles(); }
  if (btn === 'UP' || btn === 'DOWN') { FX.navIdx = (FX.navIdx + (btn === 'UP' ? -1 : 1) + FX.nav.length) % FX.nav.length; sfx.move(); focusFiles(); }
}
function activateNav(i) {
  const n = FX.nav[i];
  if (!n) return;
  if (n.cancel) return finishFiles(null);
  FX.zone = 'list';
  sfx.select();
  goFiles(n.path);
}
function filesActions() {
  if (FX.zone === 'nav') return [{ btn: 'A', label: 'Ouvrir', act: () => activateNav(FX.navIdx) }, { btn: 'B', label: FX.req?.browse ? 'Fermer' : 'Annuler', act: () => finishFiles(null) }];
  const m = FX.items[FX.idx];
  const a = [];
  if (m && (m.dir || m.pick || m.choose)) a.push({ btn: 'A', label: m.choose ? 'Choisir ce dossier' : m.pick ? 'Choisir' : 'Ouvrir', act: () => activateFiles(FX.items[FX.idx]) });
  if (FX.req?.folder && !FX.req.browse && FX.dir) a.push({ btn: 'X', label: 'Choisir ce dossier', act: () => finishFiles(FX.dir) });
  a.push({ btn: 'B', label: FX.dir === null ? (FX.req?.browse ? 'Fermer' : 'Annuler') : 'Dossier parent', act: upFiles });
  a.push({ btn: 'START', label: FX.req?.browse || FX.dir === null ? '' : 'Annuler', act: () => finishFiles(null) });
  return a;
}
function onFilesClick(e) {
  const n = e.target.closest('[data-n]');
  if (n) return activateNav(+n.dataset.n);
  const b = e.target.closest('.fx-list .mi');
  if (b) { FX.zone = 'list'; FX.idx = +b.dataset.i; activateFiles(FX.items[FX.idx]); }
}
function onFilesHover(e) {
  const b = e.target.closest('.fx-list .mi');
  if (b && (FX.zone !== 'list' || +b.dataset.i !== FX.idx)) { FX.zone = 'list'; FX.idx = +b.dataset.i; focusFiles(); }
}
