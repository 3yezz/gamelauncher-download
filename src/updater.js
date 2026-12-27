// Mises à jour de Game Launcher, depuis les Releases GitHub du dépôt de téléchargement.
//  - Installé avec l'installateur : electron-updater (télécharge, installe à la fermeture ou tout de suite).
//  - Mode console (C:\Console\Game Launcher, sans installateur ; les profils n'ont pas le droit d'y écrire) : la tâche
//    « Console Profils » (SYSTEM) télécharge app-<version>.asar de la dernière Release ; quand Game Launcher se ferme
//    avec le code 7, la console demande à la tâche de le mettre en place puis relance Game Launcher.
const { app, net } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const REPO = '3yezz/gamelauncher-download';
const DATA = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Console');
const newer = (a, b) => {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

let state = { status: 'idle' }; // idle | checking | none | available | downloading | ready | error | dev
let notify = () => {};
let consoleMode = false;
let updater = null;
function set(s) { state = { ...s, current: app.getVersion() }; notify(state); return state; }

// ---- mode console : demandes à la tâche SYSTEM (même mécanisme que les profils de la console) ----
async function consoleRequest(op) {
  const id = Date.now().toString(36) + crypto.randomBytes(6).toString('hex');
  fs.writeFileSync(path.join(DATA, 'requests', id + '.json'), JSON.stringify({ op }));
  await new Promise((ok, ko) => execFile('schtasks.exe', ['/run', '/tn', 'Console Profils'], { windowsHide: true }, (e) => (e ? ko(new Error('tâche de la console introuvable')) : ok())));
  const res = path.join(DATA, 'results', id + '.json');
  for (let t = 0; t < 600; t++) { // jusqu'à 3 minutes (téléchargement)
    await new Promise((r) => setTimeout(r, 300));
    try { return JSON.parse(fs.readFileSync(res, 'utf8').replace(/^\uFEFF/, '')); } catch {}
  }
  throw new Error('la tâche de la console ne répond pas');
}
async function latestRelease() {
  const r = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Game-Launcher' } });
  if (!r.ok) throw new Error(`GitHub a répondu ${r.status}`);
  const rel = await r.json();
  const asset = (rel.assets || []).find((a) => /^app-\d+\.\d+\.\d+\.asar$/.test(a.name));
  return { version: String(rel.tag_name || '').replace(/^v/, ''), asset };
}

async function check() {
  if (!app.isPackaged) return set({ status: 'dev' });
  if (['checking', 'downloading'].includes(state.status)) return state;
  if (state.status === 'ready') return state;
  set({ status: 'checking' });
  try {
    if (consoleMode) {
      const rel = await latestRelease();
      if (!rel.version || !newer(rel.version, app.getVersion())) return set({ status: 'none' });
      if (!rel.asset) return set({ status: 'error', error: `La version ${rel.version} n’a pas de mise à jour pour la console` });
      return set({ status: 'available', version: rel.version });
    }
    const r = await updater.checkForUpdates();
    const v = r?.updateInfo?.version;
    if (!v || !newer(v, app.getVersion())) return set({ status: 'none' });
    return state.status === 'checking' ? set({ status: 'downloading', version: v, percent: 0 }) : state; // téléchargement automatique
  } catch (e) { return set({ status: 'error', error: e.message || String(e) }); }
}

// console : téléchargement par la tâche ; installé : déjà téléchargé par electron-updater
async function download() {
  if (!consoleMode || state.status !== 'available') return state;
  const version = state.version;
  set({ status: 'downloading', version });
  try {
    const r = await consoleRequest('update');
    if (r.error) return set({ status: 'error', error: r.error });
    return set({ status: 'ready', version: r.version || version });
  } catch (e) { return set({ status: 'error', error: e.message }); }
}

// redémarrage pour installer ; quitApp(code) ferme Game Launcher (code de sortie rendu à la console)
function install(quitApp) {
  if (state.status !== 'ready') return false;
  if (consoleMode) quitApp(7);
  else updater.quitAndInstall(false, true);
  return true;
}

function init(opts) {
  consoleMode = !!opts.consoleMode;
  notify = opts.onState || notify;
  if (!app.isPackaged) { state = { status: 'dev', current: app.getVersion() }; return; }
  if (!consoleMode) {
    try { ({ autoUpdater: updater } = require('electron-updater')); } catch { state = { status: 'error', error: 'Module de mise à jour absent' }; return; }
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    updater.on('download-progress', (p) => set({ status: 'downloading', version: state.version, percent: Math.round(p.percent || 0) }));
    updater.on('update-downloaded', (info) => set({ status: 'ready', version: info.version }));
    updater.on('error', (e) => { if (state.status !== 'idle') set({ status: 'error', error: e?.message || String(e) }); });
  }
  // vérification au démarrage (console : seulement l'annonce, le téléchargement se fait à la demande)
  setTimeout(() => check().catch(() => {}), 8000);
}

module.exports = { init, check, download, install, get state() { return { ...state, current: app.getVersion() }; } };
