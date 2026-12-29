// Boutique : catalogue de jeux à télécharger, publié sur Google Drive (ou n'importe quel serveur HTTPS).
// Le catalogue est un fichier JSON (voir docs/boutique.md) ; chaque jeu est une archive .zip ou .7z
// téléchargée (avec reprise), décompressée dans le dossier choisi à l'installation, puis ajoutée à l'étagère.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const MARK = '.game-launcher-shop.json'; // dans le dossier du jeu : identifie une installation de la boutique

// ---------- Google Drive ----------
// lien de partage (…/file/d/ID/view, …?id=ID) ou identifiant seul → identifiant
function driveId(s) {
  const v = String(s || '').trim();
  const m = v.match(/\/d\/([\w-]{20,})/) || v.match(/[?&]id=([\w-]{20,})/);
  if (m) return m[1];
  return /^[\w-]{20,}$/.test(v) ? v : null;
}
const fileUrl = (s) => (driveId(s) ? `https://drive.usercontent.google.com/download?id=${driveId(s)}&export=download&confirm=t` : String(s || ''));
const imageUrl = (s) => (!s ? '' : driveId(s) ? `https://drive.google.com/thumbnail?id=${driveId(s)}&sz=w1920` : String(s));

const slug = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase();
// nom de dossier valide sous Windows
const folderName = (s) => String(s || 'Jeu').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/[. ]+$/, '').trim() || 'Jeu';

function normalize(raw) {
  const list = Array.isArray(raw) ? raw : raw?.games;
  if (!Array.isArray(list)) throw new Error('Catalogue illisible : il faut une liste « games »');
  const seen = new Set();
  const games = [];
  for (const g of list) {
    if (!g || !g.name || !g.file) continue;
    let id = slug(g.id || g.name);
    while (seen.has(id)) id += '-2';
    seen.add(id);
    games.push({
      id, name: String(g.name), description: String(g.description || ''), category: String(g.category || 'Jeux'),
      developer: String(g.developer || ''), year: g.year ? String(g.year) : '', version: String(g.version || '1'),
      size: Number(g.size) || 0, featured: !!g.featured, file: String(g.file), exe: g.exe ? String(g.exe) : '', args: String(g.args || ''),
      cover: imageUrl(g.cover), banner: imageUrl(g.banner || g.cover), addedAt: g.added ? Date.parse(g.added) || 0 : 0,
    });
  }
  return { name: String(raw?.name || ''), games };
}

module.exports = function shop({ app, ipcMain, send, fromWin, getLibrary, saveLibrary, pickPath, drives, refreshShelf }) {
  const cacheFile = () => path.join(app.getPath('userData'), 'shop-catalog.json');
  const jobs = new Map(); // id → { abort, child, state }
  let catalog = null;

  const settings = () => getLibrary().settings || {};
  const installs = () => settings().shopInstalls || {};
  function setInstall(id, v) {
    const lib = getLibrary();
    const all = { ...installs() };
    if (v) all[id] = v; else delete all[id];
    lib.settings = { ...lib.settings, shopInstalls: all };
    saveLibrary(lib);
  }

  async function loadCatalog(force) {
    const url = settings().shopUrl;
    if (!url) return { games: [], error: null, url: '' };
    if (catalog && !force) return catalog;
    try {
      const r = await fetch(fileUrl(url), { signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`le serveur a répondu ${r.status}`);
      const text = await r.text();
      let raw;
      try { raw = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Error('ce lien ne donne pas un fichier JSON (fichier partagé « Tous les utilisateurs disposant du lien » ?)'); }
      catalog = { ...normalize(raw), url, error: null, at: Date.now() };
      try { fs.writeFileSync(cacheFile(), JSON.stringify(raw)); } catch {}
    } catch (e) {
      // hors ligne : dernier catalogue connu
      let cached = null;
      try { cached = normalize(JSON.parse(fs.readFileSync(cacheFile(), 'utf8'))); } catch {}
      catalog = { ...(cached || { games: [] }), url, error: 'Catalogue indisponible : ' + e.message, offline: !!cached };
    }
    return catalog;
  }

  function stateOf(g) {
    const job = jobs.get(g.id);
    if (job) return job.state;
    const inst = installs()[g.id];
    if (inst && fs.existsSync(inst.exePath || '')) return { phase: inst.version !== g.version ? 'update' : 'installed', dir: inst.dir };
    return { phase: 'none' };
  }
  const view = (c) => ({ name: c.name, url: c.url, error: c.error, offline: c.offline, games: c.games.map((g) => ({ ...g, state: stateOf(g) })) });

  function progress(id, state) {
    const job = jobs.get(id);
    if (job) job.state = state;
    send('shop:progress', { id, state });
  }

  // ---------- téléchargement (reprise si un .part existe déjà) ----------
  async function download(url, dest, id, signal) {
    const part = dest + '.part';
    let got = fs.existsSync(part) ? fs.statSync(part).size : 0;
    const res = await fetch(url, { headers: got ? { Range: `bytes=${got}-` } : {}, signal });
    if (res.status === 416) { fs.renameSync(part, dest); return; } // déjà complet
    if (!res.ok) throw new Error(`téléchargement refusé (${res.status})`);
    if (/text\/html/i.test(res.headers.get('content-type') || '')) {
      throw new Error('Google Drive refuse le fichier : vérifie qu’il est partagé à « Tous les utilisateurs disposant du lien », ou le quota de téléchargement du jour est dépassé (réessaie plus tard)');
    }
    if (res.status === 200) got = 0; // le serveur ne reprend pas : on recommence
    const total = got + Number(res.headers.get('content-length') || 0);
    // écriture synchrone : dans le processus principal d'Electron, les écritures asynchrones (WriteStream, fs.promises)
    // restent bloquées tant que la réponse arrive
    const out = fs.openSync(part, got ? 'a' : 'w');
    let last = 0, lastGot = got, speed = 0;
    try {
      for await (const chunk of res.body) {
        fs.writeSync(out, chunk);
        got += chunk.length;
        const now = Date.now();
        if (now - last > 400) {
          if (last) speed = ((got - lastGot) * 1000) / (now - last);
          last = now; lastGot = got;
          progress(id, { phase: 'download', got, total, speed });
        }
      }
    } finally {
      fs.closeSync(out);
    }
    if (total && got < total) throw new Error('téléchargement interrompu');
    fs.renameSync(part, dest);
  }

  function extract(archive, dir, job) {
    return new Promise((resolve, reject) => {
      const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
      const child = spawn(tar, ['-xf', archive, '-C', dir], { windowsHide: true });
      job.child = child;
      let err = '';
      child.stderr.on('data', (d) => { err += d; });
      child.on('error', reject);
      child.on('close', (code) => (code === 0 ? resolve() : reject(new Error('décompression impossible' + (err.trim() ? ' : ' + err.trim().split('\n').pop() : '')))));
    });
  }

  // archive faite d'un seul dossier (« Jeu\… ») : son contenu remonte dans le dossier d'installation
  function flatten(dir) {
    const items = fs.readdirSync(dir).filter((n) => n !== MARK);
    if (items.length !== 1) return;
    const sub = path.join(dir, items[0]);
    if (!fs.statSync(sub).isDirectory()) return;
    const tmp = path.join(dir, '.gl-' + crypto.randomBytes(4).toString('hex'));
    fs.renameSync(sub, tmp);
    for (const n of fs.readdirSync(tmp)) fs.renameSync(path.join(tmp, n), path.join(dir, n));
    fs.rmdirSync(tmp);
  }

  // suppression par rd (les suppressions asynchrones de Node restent bloquées dans le processus principal d'Electron)
  function removeDir(dir) {
    return new Promise((resolve) => {
      const cmd = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
      const child = spawn(cmd, ['/d', '/c', 'rd', '/s', '/q', dir], { windowsHide: true });
      child.on('error', () => resolve());
      child.on('close', () => resolve());
    });
  }

  // exécutable principal : celui du catalogue, sinon le plus gros .exe (hors installeurs et outils)
  function findExe(dir, wanted) {
    if (wanted) {
      const p = path.join(dir, wanted);
      if (fs.existsSync(p)) return p;
      // l'archive contient souvent un dossier racine
      for (const d of fs.readdirSync(dir, { withFileTypes: true })) if (d.isDirectory() && fs.existsSync(path.join(dir, d.name, wanted))) return path.join(dir, d.name, wanted);
    }
    const skip = /unins|setup|install|redist|vc_?redist|dxsetup|directx|crash|report|helper|prereq|update|launcherpatch/i;
    let best = null;
    const walk = (d, depth) => {
      let list = [];
      try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of list) {
        const p = path.join(d, e.name);
        if (e.isDirectory() && depth < 3) walk(p, depth + 1);
        else if (e.isFile() && /\.exe$/i.test(e.name) && !skip.test(e.name)) {
          const size = fs.statSync(p).size;
          if (!best || size > best.size) best = { p, size };
        }
      }
    };
    walk(dir, 0);
    return best?.p || null;
  }

  async function install(id, base) {
    const c = await loadCatalog();
    const g = c.games.find((x) => x.id === id);
    if (!g) throw new Error('Jeu absent du catalogue');
    if (jobs.has(id)) return;
    if (!base || !path.isAbsolute(base)) throw new Error('Dossier d’installation non valide');
    fs.mkdirSync(base, { recursive: true });
    if (g.size) {
      try {
        const s = fs.statfsSync(base), free = s.bavail * s.bsize;
        if (free < g.size * 2.1) throw new Error(`Pas assez de place sur ce disque : il faut environ ${(g.size * 2.1 / 1e9).toFixed(1)} Go (archive + jeu), ${(free / 1e9).toFixed(1)} Go libres`);
      } catch (e) { if (/place/.test(e.message)) throw e; }
    }
    const ctrl = new AbortController();
    const job = { abort: () => { ctrl.abort(); job.child?.kill(); }, state: { phase: 'download', got: 0, total: g.size, speed: 0 } };
    jobs.set(id, job);
    progress(id, job.state);
    const old = installs()[id];
    const dir = old?.dir && fs.existsSync(old.dir) ? old.dir : path.join(base, folderName(g.name));
    const archive = path.join(base, `.${id}.download`);
    (async () => {
      try {
        await download(fileUrl(g.file), archive, id, ctrl.signal);
        progress(id, { phase: 'extract' });
        fs.mkdirSync(dir, { recursive: true });
        await extract(archive, dir, job);
        fs.rmSync(archive, { force: true });
        flatten(dir);
        const exePath = findExe(dir, g.exe);
        if (!exePath) throw new Error('aucun exécutable trouvé dans l’archive (indique « exe » dans le catalogue)');
        fs.writeFileSync(path.join(dir, MARK), JSON.stringify({ id, version: g.version, exe: path.relative(dir, exePath) }));
        // sur l'étagère (ou mise à jour de la fiche existante)
        const lib = getLibrary();
        const entry = { name: g.name, exePath, args: g.args, cover: g.cover || undefined, hero: g.banner || undefined, shopId: id };
        const i = lib.games.findIndex((x) => x.shopId === id);
        if (i >= 0) lib.games[i] = { ...lib.games[i], ...entry };
        else lib.games.push({ id: crypto.randomUUID(), source: 'manual', favorite: false, playtime: 0, lastPlayed: null, addedAt: Date.now(), ...entry });
        saveLibrary(lib);
        setInstall(id, { dir, exePath, version: g.version, at: Date.now() });
        jobs.delete(id);
        progress(id, { phase: 'installed', dir });
        refreshShelf();
      } catch (e) {
        jobs.delete(id);
        const cancelled = ctrl.signal.aborted;
        progress(id, cancelled ? { phase: 'none', cancelled: true } : { phase: 'error', error: e.message });
        if (!cancelled) console.error('Boutique :', g.name, e);
      }
    })();
  }

  ipcMain.handle('shop:get', async (event, force) => (fromWin(event) ? view(await loadCatalog(force)) : null));
  ipcMain.handle('shop:setUrl', async (event, url) => {
    if (!fromWin(event)) return null;
    const lib = getLibrary();
    lib.settings = { ...lib.settings, shopUrl: String(url || '').trim() };
    saveLibrary(lib);
    catalog = null;
    return view(await loadCatalog(true));
  });
  // où installer : disques avec leur place libre, et le dernier dossier choisi
  ipcMain.handle('shop:places', (event) => (fromWin(event) ? { drives: drives(), last: settings().shopDir || '' } : null));
  ipcMain.handle('shop:pickDir', async (event) => (fromWin(event) ? pickPath({ title: 'Dossier d’installation du jeu', folder: true, defaultPath: settings().shopDir }) : null));
  ipcMain.handle('shop:install', async (event, id, base) => {
    if (!fromWin(event)) return false;
    const lib = getLibrary();
    lib.settings = { ...lib.settings, shopDir: base };
    saveLibrary(lib);
    await install(id, base);
    return true;
  });
  ipcMain.handle('shop:cancel', (event, id) => { if (fromWin(event)) jobs.get(id)?.abort(); return true; });
  ipcMain.handle('shop:uninstall', async (event, id) => {
    if (!fromWin(event)) return false;
    const inst = installs()[id];
    if (inst?.dir && fs.existsSync(path.join(inst.dir, MARK))) await removeDir(inst.dir);
    const lib = getLibrary();
    lib.games = lib.games.filter((x) => x.shopId !== id);
    saveLibrary(lib);
    setInstall(id, null);
    refreshShelf();
    return true;
  });
  // fermer Game Launcher pendant un téléchargement : on arrête proprement (le .part reste pour la reprise)
  app.on('before-quit', () => { for (const j of jobs.values()) j.abort(); });
  return { driveId, fileUrl, imageUrl, normalize };
};
