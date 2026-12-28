// Explorateur de fichiers intégré (Windows) : contenu des dossiers pour la fenêtre de choix au style de l'app,
// à la place de la fenêtre de Windows. Lecture seule : rien n'est créé, déplacé ni supprimé.
const fs = require('fs');
const path = require('path');

const MAX = 3000; // un dossier énorme reste lisible : le reste est signalé (truncated)
// fichiers système que l'Explorateur de Windows cache aussi
const HIDDEN = new Set(['desktop.ini', 'thumbs.db', 'ntuser.dat', 'system volume information', '$recycle.bin', '$windows.~bt', '$winreagent', 'config.msi', 'recovery', 'pagefile.sys', 'swapfile.sys', 'hiberfil.sys', 'dumpstack.log.tmp']);
const hidden = (name) => HIDDEN.has(name.toLowerCase()) || /^ntuser\./i.test(name) || name.startsWith('.');

function drives() {
  const out = [];
  for (let c = 67; c <= 90; c++) { // C: à Z: (A: et B: : anciens lecteurs de disquettes, lents à interroger)
    const root = String.fromCharCode(c) + ':\\';
    try {
      fs.accessSync(root);
      let free = null, total = null;
      try { const s = fs.statfsSync(root); free = s.bavail * s.bsize; total = s.blocks * s.bsize; } catch {}
      out.push({ name: root.slice(0, 2), path: root, free, total });
    } catch {}
  }
  return out;
}

function places(app) {
  const list = [['Bureau', 'desktop'], ['Documents', 'documents'], ['Téléchargements', 'downloads'], ['Images', 'pictures'], ['Vidéos', 'videos'], ['Musique', 'music']];
  return list.map(([name, key]) => { try { return { name, key, path: app.getPath(key) }; } catch { return null; } })
    .filter((p) => p && fs.existsSync(p.path));
}

// contenu d'un dossier : dossiers d'abord, puis fichiers, par nom
function list(dir) {
  const abs = path.resolve(String(dir));
  const parent = path.dirname(abs) === abs ? null : path.dirname(abs);
  let ents;
  try { ents = fs.readdirSync(abs, { withFileTypes: true }); }
  catch (e) { return { dir: abs, parent, entries: [], error: e.code === 'EPERM' || e.code === 'EACCES' ? 'Accès refusé' : e.code === 'ENOENT' ? 'Dossier introuvable' : 'Dossier illisible' }; }
  const entries = [];
  for (const e of ents) {
    if (hidden(e.name)) continue;
    const full = path.join(abs, e.name);
    let isDir = e.isDirectory(), size = null, mtime = null;
    if (e.isSymbolicLink() || !isDir) {
      try { const s = fs.statSync(full); isDir = s.isDirectory(); if (!isDir) { size = s.size; mtime = s.mtimeMs; } } catch { if (e.isSymbolicLink()) continue; }
      // liens vers des dossiers (« Application Data », « Cookies », « Mes documents »…) : cachés par Windows
      if (isDir && e.isSymbolicLink()) continue;
    }
    if (!isDir && !e.isFile() && !e.isSymbolicLink()) continue;
    entries.push({ name: e.name, path: full, dir: isDir, size, mtime });
  }
  entries.sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, 'fr', { numeric: true, sensitivity: 'base' }));
  return { dir: abs, parent, entries: entries.slice(0, MAX), truncated: entries.length > MAX };
}

// dossier de départ : celui donné (ou le dossier du fichier donné) s'il existe
function startDir(p) {
  if (!p) return null;
  try { const s = fs.statSync(p); return s.isDirectory() ? path.resolve(p) : path.dirname(path.resolve(p)); } catch { return null; }
}

// le choix renvoyé par la page est revérifié ici : bon type (dossier ou fichier) et bonne extension
function valid(p, { folder, exts }) {
  if (typeof p !== 'string' || !path.isAbsolute(p)) return false;
  try {
    const s = fs.statSync(p);
    if (folder) return s.isDirectory();
    if (!s.isFile()) return false;
    return !exts.length || exts.includes(path.extname(p).slice(1).toLowerCase());
  } catch { return false; }
}

module.exports = { drives, places, list, startDir, valid };
