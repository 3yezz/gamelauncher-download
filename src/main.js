const { app, BrowserWindow, ipcMain, dialog, shell, crashReporter } = require('electron');
// plantages internes : rapports gardés sur le PC (userData\Crashpad\reports) ; sur une console, la tâche système les
// envoie (rapport-plantages.ps1 de Boot Selector). Rien n'est envoyé ailleurs.
crashReporter.start({ uploadToServer: false });
const path = require('path');
const fs = require('fs');
const { spawn, execFile } = require('child_process');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const isMac = process.platform === 'darwin';
const mac = require('./mac');
const browser = require('./browser');
let win;
const DATA_FILE = () => path.join(app.getPath('userData'), 'library.json');
const COVERS_DIR = () => path.join(app.getPath('userData'), 'covers');
const running = new Map(); // id -> start timestamp
const i18n = require('./renderer/i18n.js');
// langue choisie dans Game Launcher : appliquée à Chromium (navigator.language, menus, dates) avant le démarrage
try {
  const l = JSON.parse(fs.readFileSync(DATA_FILE(), 'utf8').replace(/^\uFEFF/, '')).settings?.lang;
  if (l) app.commandLine.appendSwitch('lang', { fr: 'fr-FR', en: 'en-US', es: 'es-ES' }[l] || l);
} catch {}

// ---------- Stockage ----------
function loadLibrary() {
  const empty = { games: [], settings: { minimizeOnLaunch: true } };
  if (!fs.existsSync(DATA_FILE())) return empty;
  try {
    const lib = JSON.parse(fs.readFileSync(DATA_FILE(), 'utf8').replace(/^﻿/, ''));
    return { ...empty, ...lib, settings: { ...empty.settings, ...lib.settings } };
  } catch (e) {
    // fichier illisible : on le met de côté au lieu de l'écraser
    const backup = DATA_FILE().replace(/\.json$/, `.corrompu-${Date.now()}.json`);
    try { fs.copyFileSync(DATA_FILE(), backup); } catch {}
    console.error('Bibliothèque illisible, copie gardée dans', backup, e);
    return empty;
  }
}
function saveLibrary(lib) {
  fs.mkdirSync(path.dirname(DATA_FILE()), { recursive: true });
  fs.writeFileSync(DATA_FILE(), JSON.stringify(lib, null, 2));
  if (lib === library) try { history.track(playable()); } catch (e) { console.error('Historique de jeu :', e); }
}
let library;
// Historique daté des parties (pour le récap de l'année)
const history = require('./history')(() => path.join(app.getPath('userData'), 'history.json'));
const playable = () => [...library.games, ...storeList()];

const files = require('./files');
function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

// Copie une image choisie par l'utilisateur dans le dossier de l'app
function importImage(src) {
  if (!src || /^(https?:|data:|file:)/.test(src)) return src;
  fs.mkdirSync(COVERS_DIR(), { recursive: true });
  const dest = path.join(COVERS_DIR(), crypto.randomUUID() + path.extname(src));
  fs.copyFileSync(src, dest);
  return pathToFileURL(dest).href;
}

// ---------- Scan Steam ----------
function regQuery(key, value) {
  return new Promise((resolve) => {
    execFile('reg', ['query', key, '/v', value], (err, out) => {
      if (err) return resolve(null);
      const m = out.match(new RegExp(value + '\\s+REG_\\w+\\s+(.+)'));
      resolve(m ? m[1].trim() : null);
    });
  });
}

// Dossiers de bibliothèque Steam de ce PC
async function steamRoot() {
  if (isMac) return path.join(app.getPath('appData'), 'Steam');
  return (await regQuery('HKCU\\Software\\Valve\\Steam', 'SteamPath')) || 'C:\\Program Files (x86)\\Steam';
}
async function steamLibs() {
  const steamPath = await steamRoot();
  const vdf = path.join(steamPath, 'steamapps', 'libraryfolders.vdf');
  const libs = new Set([path.normalize(steamPath)]);
  if (fs.existsSync(vdf)) {
    const txt = fs.readFileSync(vdf, 'utf8');
    for (const m of txt.matchAll(/"path"\s+"([^"]+)"/g)) libs.add(path.normalize(m[1].replace(/\\\\/g, '\\')));
  }
  // Steam écrit parfois le même dossier avec des majuscules différentes
  return [...new Map([...libs].map((l) => [l.toLowerCase(), l])).values()];
}
async function scanSteam() {
  const libs = await steamLibs();
  const IGNORE = new Set(['228980', '1070560', '1391110', '1628350', '1493710']); // redistribuables / runtimes
  const found = [];
  for (const lib of libs) {
    const dir = path.join(lib, 'steamapps');
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!/^appmanifest_\d+\.acf$/.test(f)) continue;
      const txt = fs.readFileSync(path.join(dir, f), 'utf8');
      const appId = txt.match(/"appid"\s+"(\d+)"/)?.[1];
      const name = txt.match(/"name"\s+"([^"]+)"/)?.[1];
      if (!appId || !name || IGNORE.has(appId) || /redistributable|proton|steamvr/i.test(name)) continue;
      const cdn = `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}`;
      found.push({
        source: 'steam',
        appId,
        name,
        launchUri: `steam://rungameid/${appId}`,
        cover: `${cdn}/library_600x900.jpg`,
        hero: `${cdn}/library_hero.jpg`,
        fallback: `${cdn}/header.jpg`,
      });
    }
  }
  return found;
}

// ---------- Scan Epic ----------
function scanEpic() {
  const dir = isMac ? '/Users/Shared/Epic Games/EpicGamesLauncher/Data/Manifests' : 'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests';
  if (!fs.existsSync(dir)) return [];
  const found = [];
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.item')) continue;
    try {
      const m = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (!m.DisplayName || (m.AppCategories || []).includes('plugins')) continue;
      found.push({
        source: 'epic',
        appId: m.AppName,
        name: m.DisplayName,
        exePath: m.InstallLocation && m.LaunchExecutable ? path.join(m.InstallLocation, m.LaunchExecutable) : '',
        launchUri: `com.epicgames.launcher://apps/${m.CatalogNamespace}%3A${m.CatalogItemId}%3A${m.AppName}?action=launch&silent=true`,
      });
    } catch {}
  }
  return found;
}

// ---------- Scan Xbox (app Xbox / Game Pass PC) ----------
// Chaque disque contient un fichier caché ".GamingRoot" qui indique le dossier des jeux Xbox
function xboxRoots() {
  const roots = [];
  for (let c = 67; c <= 90; c++) { // C: à Z:
    const drive = String.fromCharCode(c) + ':\\';
    try {
      const b = fs.readFileSync(drive + '.GamingRoot');
      const rel = b.subarray(8).toString('utf16le').replace(/\0.*$/s, '').trim();
      if (rel) roots.push(path.join(drive, rel));
    } catch {}
  }
  return roots;
}

// Paquets installés pour l'utilisateur : nom -> famille (ex. "Microsoft.4297127D64EC6_8wekyb3d8bbwe")
function xboxPackages() {
  const key = 'HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\Repository\\Packages';
  return new Promise((resolve) => {
    execFile('reg', ['query', key], { maxBuffer: 8 << 20 }, (err, out) => {
      const map = new Map();
      if (!err) for (const m of out.matchAll(/\\Packages\\([^_\\\r\n]+)_[^_]*_[^_]*_[^_]*_(\w+)\s*$/gm)) map.set(m[1].toLowerCase(), `${m[1]}_${m[2]}`);
      resolve(map);
    });
  });
}

// Trouve un logo déclaré (ex. "Logo.png") ou sa variante "Logo.scale-200.png" la plus grande
function xboxLogo(dir, rel) {
  if (!rel || rel.startsWith('ms-')) return null;
  const full = path.join(dir, rel);
  if (fs.existsSync(full)) return full;
  const base = path.basename(rel, path.extname(rel)).toLowerCase();
  const sub = path.dirname(full);
  try {
    return fs.readdirSync(sub)
      .filter((f) => f.toLowerCase().startsWith(base + '.') && /\.(png|jpe?g)$/i.test(f))
      .map((f) => path.join(sub, f))
      .sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0] || null;
  } catch { return null; }
}

async function scanXbox() {
  if (isMac) return [];
  const pkgs = await xboxPackages();
  const found = [];
  const attr = (txt, tag, name) => txt.match(new RegExp(`<${tag}\\b[^>]*\\b${name}="([^"]*)"`, 'i'))?.[1];
  for (const root of xboxRoots()) {
    let dirs = [];
    try { dirs = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { continue; }
    for (const d of dirs) {
      const content = [path.join(root, d.name, 'Content'), path.join(root, d.name)].find((p) => fs.existsSync(path.join(p, 'appxmanifest.xml')));
      if (!content) continue;
      try {
        const manifest = fs.readFileSync(path.join(content, 'appxmanifest.xml'), 'utf8');
        let config = '';
        const cfgFile = fs.readdirSync(content).find((f) => f.toLowerCase() === 'microsoftgame.config');
        if (cfgFile) config = fs.readFileSync(path.join(content, cfgFile), 'utf8');
        const idName = attr(manifest, 'Identity', 'Name');
        const appId = attr(manifest, 'Application', 'Id');
        const family = idName && pkgs.get(idName.toLowerCase());
        if (!family || !appId) continue; // pas installé pour ce compte Windows : impossible à lancer
        let name = attr(config, 'ShellVisuals', 'DefaultDisplayName') || manifest.match(/<DisplayName>([^<]+)<\/DisplayName>/)?.[1];
        if (!name || name.startsWith('ms-resource')) name = d.name;
        const exe = attr(config, 'Executable', 'Name');
        const logo = xboxLogo(content, attr(config, 'ShellVisuals', 'Square480x480Logo'))
          || xboxLogo(content, attr(config, 'ShellVisuals', 'Square150x150Logo'))
          || xboxLogo(content, attr(manifest, 'uap:VisualElements', 'Square150x150Logo'));
        found.push({
          source: 'xbox',
          appId: family,
          name,
          publisher: attr(config, 'ShellVisuals', 'PublisherDisplayName') || manifest.match(/<PublisherDisplayName>([^<]+)</)?.[1] || '',
          version: attr(manifest, 'Identity', 'Version') || '',
          launchUri: `shell:AppsFolder\\${family}!${appId}`,
          installDir: content,
          exeName: exe ? path.basename(exe) : '',
          logoPath: logo || '',
        });
      } catch {}
    }
  }
  return found;
}

// Icône du jeu Xbox en attendant une vraie jaquette
function fillXboxArt() {
  for (const g of library.games) {
    if (g.source !== 'xbox' || g.cover || !g.logoPath || !fs.existsSync(g.logoPath)) continue;
    try {
      fs.mkdirSync(COVERS_DIR(), { recursive: true });
      const dest = path.join(COVERS_DIR(), `xbox-${g.appId.replace(/[^\w.-]/g, '_')}${path.extname(g.logoPath).toLowerCase()}`);
      fs.copyFileSync(g.logoPath, dest);
      g.cover = pathToFileURL(dest).href;
    } catch {}
  }
}

// Les jeux Xbox démarrent via Windows : on suit leur processus pour compter le temps de jeu
function trackByName(g) {
  if (!g.exeName) return;
  const id = g.id;
  const isRunning = () => new Promise((res) =>
    execFile('tasklist', ['/FI', `IMAGENAME eq ${g.exeName}`, '/NH', '/FO', 'CSV'], (err, out) =>
      res(!err && out.toLowerCase().includes(`"${g.exeName.toLowerCase()}"`))));
  running.set(id, Date.now());
  send('game:status', { id, running: true });
  let seen = false;
  const t0 = Date.now();
  const tick = async () => {
    const on = await isRunning();
    if (on && !seen) { seen = true; running.set(id, Date.now()); }
    if (on || (!seen && Date.now() - t0 < 120000)) return setTimeout(tick, 4000);
    const start = running.get(id);
    running.delete(id);
    if (seen && start) g.playtime = (g.playtime || 0) + Math.round((Date.now() - start) / 1000);
    saveLibrary(library);
    send('game:status', { id, running: false, playtime: g.playtime });
    if (seen && win && win.isMinimized()) win.restore();
  };
  setTimeout(tick, 3000);
}

// ---------- Jeux non installés (bibliothèque Steam, catalogue PC Game Pass) ----------
// Compte Steam utilisé en dernier sur ce PC (SteamID64)
function steamUserId(steamPath) {
  try {
    const txt = fs.readFileSync(path.join(steamPath, 'config', 'loginusers.vdf'), 'utf8');
    let best = null;
    for (const m of txt.matchAll(/"(\d{17})"\s*\{([^}]*)\}/g)) {
      const recent = /"MostRecent"\s*"1"/.test(m[2]);
      const ts = +(m[2].match(/"timestamp"\s*"(\d+)"/)?.[1] || 0);
      const score = (recent ? 1e12 : 0) + ts;
      if (!best || score > best.score) best = { id: m[1], score };
    }
    return best?.id || null;
  } catch { return null; }
}

async function steamOwned() {
  const key = library.settings?.steamApiKey;
  if (!key) throw new Error('NO_STEAM_KEY');
  const steamPath = await steamRoot();
  const sid = library.settings?.steamId || steamUserId(steamPath);
  if (!sid) throw new Error('Compte Steam introuvable sur ce PC');
  const r = await fetch(`https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${encodeURIComponent(key)}&steamid=${sid}&include_appinfo=1&include_played_free_games=1&format=json`);
  if (r.status === 401 || r.status === 403) throw new Error('Clé Steam refusée : vérifiez-la dans le menu');
  if (!r.ok) throw new Error('Steam : erreur ' + r.status);
  const games = (await r.json()).response?.games || [];
  return games.map((x) => {
    const cdn = `https://cdn.cloudflare.steamstatic.com/steam/apps/${x.appid}`;
    return {
      source: 'steam', appId: String(x.appid), name: x.name, playtime: (x.playtime_forever || 0) * 60,
      lastPlayed: x.rtime_last_played ? x.rtime_last_played * 1000 : null,
      cover: `${cdn}/library_600x900.jpg`, hero: `${cdn}/library_hero.jpg`, fallback: `${cdn}/header.jpg`,
    };
  });
}

// Catalogue public « Tous les jeux PC » du Game Pass, avec noms et images en français
async function gamePassCatalog() {
  const ids = (await (await fetch('https://catalog.gamepass.com/sigls/v2?id=fdd9e2a7-0fee-49f6-ad69-4354098401ff&language=fr-fr&market=FR')).json())
    .map((x) => x.id).filter(Boolean);
  return (await storeProducts(ids)).map((g) => ({ ...g, origin: 'gamepass' }));
}

// Bibliothèque Xbox du compte connecté à l'app Xbox (jeux achetés, gratuits ajoutés…),
// lue dans le cache local de l'app Xbox : pas besoin de se connecter dans le lanceur
const XBOX_APP_CACHE = () => path.join(process.env.LOCALAPPDATA || '', 'Packages', 'Microsoft.GamingApp_8wekyb3d8bbwe', 'LocalState', 'AsyncCache.db');
// cloud = true : jeux de la bibliothèque jouables en Cloud Gaming (même ceux réservés aux consoles)
function xboxOwnedIds(cloud = false) {
  if (isMac) return [];
  const src = XBOX_APP_CACHE();
  if (!fs.existsSync(src)) throw new Error("App Xbox introuvable : ouvrez-la une fois, connecté à votre compte");
  // copie temporaire : l'app Xbox garde la base ouverte
  const tmp = path.join(app.getPath('temp'), `xbox-cache-${process.pid}.db`);
  fs.copyFileSync(src, tmp);
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(tmp, { readOnly: true });
  try {
    const row = db.prepare("select value from AsyncCache where scope='entitlement_data'").get();
    if (!row) return [];
    const summary = db.prepare("select value from AsyncCache where scope='product_summary' and key=?");
    const out = [];
    for (const [id, e] of Object.entries(JSON.parse(row.value))) {
      const d = e?.data || {};
      if (d.status !== 'Active' || d.isTrial) continue;
      let ps = null;
      try { ps = JSON.parse(summary.get(id)?.value || 'null')?.data; } catch {}
      if (ps && ps.productKind && ps.productKind !== 'GAME') continue;
      if (cloud) {
        if (!ps?.availablePlatforms?.includes('XCloud')) continue;
      } else if (ps?.availablePlatforms && !ps.availablePlatforms.includes('PC')) continue; // console uniquement
      out.push(id);
    }
    return out;
  } finally {
    db.close();
    fs.rmSync(tmp, { force: true });
  }
}
async function xboxLibrary() {
  return (await storeProducts(xboxOwnedIds(), true)).map((g) => ({ ...g, origin: 'owned' }));
}

// Xbox Cloud Gaming : vos jeux jouables en cloud + le catalogue cloud du Game Pass
// (le jeu tourne sur les serveurs Microsoft, rien à installer)
const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'jeu';
async function cloudCatalog() {
  let owned = [];
  try { owned = xboxOwnedIds(true); } catch {}
  const gp = library.settings?.showGamePass === false ? [] :
    (await (await fetch('https://catalog.gamepass.com/sigls/v2?id=29a81209-df6f-41fd-a528-2ae6b91f719c&language=fr-fr&market=FR')).json())
      .map((x) => x.id).filter(Boolean);
  const mine = new Set(owned);
  const ids = [...new Set([...owned, ...gp])];
  return (await storeProducts(ids, false, true)).map((g) => ({
    ...g,
    source: 'cloud',
    appId: g.productId,
    origin: mine.has(g.productId) ? 'owned' : 'gamepass',
    cloudUrl: `https://www.xbox.com/fr-FR/play/launch/${slug(g.name)}/${g.productId}`,
  }));
}

// Jeux Xbox possédés mais jouables seulement sur console (ni PC, ni Cloud Gaming) :
//  - achats lus dans le cache de l'app Xbox (il n'est plus toujours mis à jour par l'app)
//  - jeux ajoutés à la main depuis un lien du Store (précommandes, achats récents…)
function consoleOnlyIds() {
  const src = XBOX_APP_CACHE();
  const out = new Set(library.settings?.consoleIds || []);
  if (isMac || !fs.existsSync(src)) return [...out];
  const tmp = path.join(app.getPath('temp'), `xbox-cache-c-${process.pid}.db`);
  fs.copyFileSync(src, tmp);
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(tmp, { readOnly: true });
  try {
    const row = db.prepare("select value from AsyncCache where scope='entitlement_data'").get();
    const summary = db.prepare("select value from AsyncCache where scope='product_summary' and key=?");
    for (const [id, e] of Object.entries(JSON.parse(row?.value || '{}'))) {
      const d = e?.data || {};
      if (d.status !== 'Active' || d.isTrial) continue;
      let ps = null;
      try { ps = JSON.parse(summary.get(id)?.value || 'null')?.data; } catch {}
      const plats = ps?.availablePlatforms || [];
      if (ps?.productKind && ps.productKind !== 'GAME') continue;
      if (plats.length && !plats.includes('PC') && !plats.includes('XCloud')) out.add(id);
    }
  } finally {
    db.close();
    fs.rmSync(tmp, { force: true });
  }
  return [...out];
}
async function consoleCatalog(ids) {
  return (await storeProducts(ids, false, true)).map((g) => ({
    ...g,
    source: 'console',
    appId: g.productId,
    origin: 'owned',
    storeUrl: `https://www.xbox.com/fr-FR/games/store/${slug(g.name)}/${g.productId}`,
  }));
}

// Noms, éditeurs et images des produits du Microsoft Store (catalogue public)
async function storeProducts(ids, pcOnly, gamesOnly) {
  const out = [];
  for (let i = 0; i < ids.length; i += 20) {
    const r = await fetch(`https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${ids.slice(i, i + 20).join(',')}&market=FR&languages=fr-fr`);
    if (!r.ok) continue;
    for (const p of (await r.json()).Products || []) {
      if ((pcOnly || gamesOnly) && p.ProductType && p.ProductType !== 'Game') continue; // contenus additionnels, packs de skins…
      if (pcOnly) {
        const plats = (p.DisplaySkuAvailabilities || []).flatMap((s) => s.Availabilities || [])
          .flatMap((a) => a.Conditions?.ClientConditions?.AllowedPlatforms || []).map((x) => x.PlatformName);
        if (plats.length && !plats.some((n) => /Windows\.(Desktop|Universal)/.test(n))) continue;
      }
      const lp = p.LocalizedProperties?.[0] || {};
      const img = (purpose) => {
        const u = (lp.Images || []).find((x) => x.ImagePurpose === purpose)?.Uri;
        if (!u) return '';
        const url = u.startsWith('//') ? 'https:' + u : u;
        return /store-images\.s-microsoft\.com/.test(url) ? url + (purpose === 'Poster' ? '?w=600' : '?w=1600') : url;
      };
      const family = p.Properties?.PackageFamilyName;
      out.push({
        source: 'xbox', appId: family || p.ProductId, productId: p.ProductId, name: lp.ProductTitle || p.ProductId,
        publisher: lp.PublisherName || '',
        cover: img('Poster') || img('BoxArt'), hero: img('SuperHeroArt') || img('TitledHeroArt'),
      });
    }
  }
  return out;
}

// Nouveau catalogue Cloud : garde la dernière session et le temps de jeu notés sur l'ancien
function keepPlayed(before = [], games) {
  const old = new Map(before.map((g) => [g.appId, g]));
  for (const g of games) {
    const o = old.get(g.appId);
    if (o?.lastPlayed) g.lastPlayed = o.lastPlayed;
    if (o?.playtime) g.playtime = o.playtime;
  }
  return games;
}

// Rafraîchit la liste des jeux non installés (une fois par jour, ou à la demande)
async function refreshStore(force) {
  const cat = library.catalog || {};
  const old = (k, hours = 24) => !cat[k] || Date.now() - (cat[k].at || 0) > hours * 3600e3;
  const errors = [];
  // bibliothèque Steam : une seule requête, relue souvent pour voir vite un nouvel achat
  if (library.settings?.steamApiKey && (force || old('steam', 0.15))) {
    try { cat.steam = { at: Date.now(), games: await steamOwned() }; } catch (e) { errors.push(e.message); }
  }
  if (!isMac && library.settings?.showGamePass !== false && (force || old('xbox'))) {
    try { cat.xbox = { at: Date.now(), games: await gamePassCatalog() }; } catch (e) { errors.push('Game Pass : ' + e.message); }
  }
  if (!isMac && library.settings?.showXboxLibrary !== false) {
    try {
      // la liste locale est relue à chaque fois : un jeu acheté apparaît sans attendre un jour
      const ids = xboxOwnedIds().sort();
      const same = cat.xboxOwned && JSON.stringify(cat.xboxOwned.ids) === JSON.stringify(ids);
      if (force || old('xboxOwned') || !same) cat.xboxOwned = { at: Date.now(), ids, games: await xboxLibrary() };
    } catch (e) {
      if (force) errors.push('Bibliothèque Xbox : ' + e.message);
    }
  }
  if (library.settings?.showCloud !== false) {
    try {
      let ids = [];
      try { ids = xboxOwnedIds(true).sort(); } catch {}
      const same = cat.cloud && JSON.stringify(cat.cloud.ids) === JSON.stringify(ids) && cat.cloud.gp === (library.settings?.showGamePass !== false);
      if (force || old('cloud') || !same) cat.cloud = { at: Date.now(), ids, gp: library.settings?.showGamePass !== false, games: keepPlayed(cat.cloud?.games, await cloudCatalog()) };
    } catch (e) {
      errors.push('Cloud Gaming : ' + e.message);
    }
  }
  if (library.settings?.showConsole !== false) {
    try {
      const ids = consoleOnlyIds().sort();
      const same = cat.console && JSON.stringify(cat.console.ids) === JSON.stringify(ids);
      if (force || old('console') || !same) cat.console = { at: Date.now(), ids, games: await consoleCatalog(ids) };
    } catch (e) {
      if (force) errors.push('Jeux console : ' + e.message);
    }
  }
  library.catalog = cat;
  saveLibrary(library);
  return { catalog: storeList(), errors };
}

// Jeux du catalogue qui ne sont pas déjà sur l'étagère
function storeList() {
  const have = new Set([
    ...library.games.map((g) => `${g.source}:${String(g.appId).toLowerCase()}`),
    ...[...removedSet()].map((k) => k.toLowerCase()), // jeux retirés par l'utilisateur
  ]);
  const out = [];
  // la bibliothèque Xbox passe avant le Game Pass : un jeu présent dans les deux reste « dans votre bibliothèque »
  for (const k of ['steam', 'xboxOwned', 'xbox', 'cloud', 'console']) {
    if (isMac && (k === 'xbox' || k === 'xboxOwned')) continue;
    if (k === 'console' && library.settings?.showConsole === false) continue;
    if (k === 'xbox' && library.settings?.showGamePass === false) continue;
    if (k === 'cloud' && library.settings?.showCloud === false) continue;
    if (k === 'xboxOwned' && library.settings?.showXboxLibrary === false) continue;
    if (k === 'steam' && !library.settings?.steamApiKey) continue;
    for (const g of library.catalog?.[k]?.games || []) {
      const key = `${g.source}:${String(g.appId).toLowerCase()}`;
      if (have.has(key)) continue;
      if (k === 'cloud' && g.origin === 'gamepass' && library.settings?.showGamePass === false) continue;
      have.add(key);
      out.push({ origin: g.source === 'xbox' ? 'gamepass' : 'owned', ...g, id: `dl:${g.source}:${g.appId}`, notInstalled: true });
    }
  }
  return out;
}

function storeGame(source, appId) {
  return ['steam', 'xboxOwned', 'xbox', 'cloud', 'console'].flatMap((k) => library.catalog?.[k]?.games || [])
    .find((x) => x.source === source && x.appId === appId);
}

function installGame(g) {
  if (isMac && g.source === 'xbox') return openXboxStore(g);
  if (g.source === 'steam') return shell.openExternal(`steam://install/${g.appId}`);
  if (g.source === 'xbox') return shell.openExternal(`msxbox://game/?productId=${g.productId}`);
  // jeu console : jouer à distance sur sa Xbox (Remote Play)
  if (g.source === 'console') return openConsole(g, 'remote');
  if (g.source === 'cloud') {
    // lien de lancement du flux : https://www.xbox.com/fr-FR/play/launch/<slug>/<id> ; on convertit aussi
    // les anciens liens enregistrés (…/play/games|product|stream/<slug>/<id>, play.xbox.com/stream/<id>/<slug>)
    const old = g.cloudUrl.match(/\/play\/(?:games|product|launch|stream)\/([^/?#]+)\/([A-Z0-9]{12})\b/i);
    const neu = g.cloudUrl.match(/play\.xbox\.com\/stream\/([A-Z0-9]{12})\/([^/?#]+)/i);
    if (neu) g.cloudUrl = `https://www.xbox.com/fr-FR/play/launch/${neu[2]}/${neu[1]}`;
    else if (old) g.cloudUrl = `https://www.xbox.com/fr-FR/play/launch/${old[1]}/${old[2]}`;
    g.lastPlayed = Date.now();
    saveLibrary(library);
    const mode = cloudMode();
    if (mode === 'xboxapp') {
      // application Xbox de Windows : page du jeu, avec le bouton « Jouer » en Cloud Gaming
      const id = g.productId || g.cloudUrl.match(/\b([A-Z0-9]{12})\b/)?.[1] || g.appId;
      shell.openExternal(`msxbox://game/?productId=${id}`);
      leaveForGame();
      return;
    }
    if (mode === 'launcher') return openCloudWindow(g);
    if (mode === 'app') return openCloudAppWindow(g);
    return shell.openExternal(g.cloudUrl);
  }
}

// Jeux « Sur console » :
//  'remote'  : play.xbox.com/remoteplay → Jouer à distance sur sa Xbox (allumée ou en veille « Prêt à l'emploi »),
//              ouvert comme le Cloud Gaming (fenêtre du lanceur ou navigateur)
//  'install' : page Store du jeu sur xbox.com (bouton « Installer sur » → téléchargement sur la console)
//  'app'     : page du jeu dans l'application Xbox
function openConsole(g, how) {
  if (how === 'install' || (isMac && how === 'app')) return shell.openExternal(g.storeUrl);
  if (how === 'app') return shell.openExternal(`msxbox://game/?productId=${g.productId}`);
  // page des consoles du lanceur ; le site seulement si la connexion directe est désactivée
  if (isMac && library.settings?.xboxDirect === false && cloudMode() === 'launcher') return send('consoles:account');
  if (library.settings?.xboxDirect !== false) return send('consoles:open');
  return openRemotePlay(g.name, g.id);
}

// ---------- Jouer à distance (consoles Xbox du réseau local) ----------
// L'ancienne adresse www.xbox.com/…/play/consoles redirige désormais vers play.xbox.com/…/remoteplay.
// Avec l'identifiant d'une console, le flux s'ouvre directement ; sans lui, la page liste les consoles du compte.
const REMOTE_PLAY_URL = 'https://play.xbox.com/fr-FR/remoteplay';
function openRemotePlay(name, id, liveId, site = false) {
  const rp = remotePlayPage(name, id, liveId);
  if (liveId && !site && xboxDirect()) return openCloudWindow({ ...rp, direct: liveId, name });
  const mode = cloudMode();
  if (isMac || mode === 'launcher') return openCloudWindow(rp, true);
  if (mode === 'app') return openCloudAppWindow(rp);
  return shell.openExternal(rp.cloudUrl); // navigateur (l'app Xbox PC n'ouvre pas le Jouer à distance par lien)
}
function remotePlayPage(name, id, liveId) {
  return {
    id, appId: null, key: liveId ? `rp:${liveId}` : 'rp', title: `${name} — Jouer à distance`, allowPreview: true, fullscreen: true,
    cloudUrl: liveId ? `${REMOTE_PLAY_URL}/${liveId}` : REMOTE_PLAY_URL,
  };
}

// Mode d'ouverture du Cloud Gaming :
//  'app'      : navigateur par défaut (Brave, Chrome, Edge…) en fenêtre d'application, sans onglets ni barre d'adresse
//               → même session que le navigateur, où le Cloud Gaming fonctionne déjà
//  'launcher' : fenêtre du lanceur (expérimental : Microsoft peut refuser l'offre Cloud Gaming)
//  'browser'  : onglet normal du navigateur
//  'xboxapp'  : application Xbox de Windows (par défaut : le site play.xbox.com refuse l'offre Cloud Gaming)
function cloudMode() {
  const s = library.settings || {};
  const mode = (s.cloudModeV2 && s.cloudMode) || 'xboxapp';
  if (!isMac) return mode;
  return mode === 'browser' || mode === 'app' ? 'browser' : 'launcher';
}

// Navigateur basé sur Chromium capable d'ouvrir une « fenêtre d'application » (--app)
function chromiumBrowser() {
  return new Promise((resolve) => {
    const key = 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice';
    execFile('reg', ['query', key, '/v', 'ProgId'], (err, out) => {
      const progId = !err && out.match(/ProgId\s+REG_\w+\s+(\S+)/)?.[1];
      const fallback = () => {
        const known = [
          path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft\\Edge\\Application\\msedge.exe'),
          path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft\\Edge\\Application\\msedge.exe'),
          path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
        ];
        resolve(known.find((p) => fs.existsSync(p)) || null);
      };
      if (!progId) return fallback();
      execFile('reg', ['query', `HKCR\\${progId}\\shell\\open\\command`, '/ve'], (e2, o2) => {
        const exe = !e2 && o2.match(/REG_\w+\s+"([^"]+\.exe)"/i)?.[1];
        // seuls les navigateurs Chromium savent faire --app (pas Firefox)
        if (exe && /(brave|chrome|msedge|vivaldi|opera|chromium)\.exe$/i.test(exe) && fs.existsSync(exe)) resolve(exe);
        else fallback();
      });
    });
  });
}
async function openCloudAppWindow(g) {
  const exe = await chromiumBrowser();
  if (!exe) return shell.openExternal(g.cloudUrl);
  // nouvelle fenêtre normale : le mode « --app » reste sur une page blanche avec le lecteur Cloud Gaming
  spawn(exe, ['--new-window', g.cloudUrl], { detached: true, stdio: 'ignore' }).unref();
  leaveForGame();
}

// ---------- Fenêtre Cloud Gaming (xbox.com/play dans le lanceur) ----------
// Session à part et conservée : on reste connecté à son compte Microsoft d'une partie à l'autre.
const CLOUD_PARTITION = 'persist:xcloud';
// Fenêtres ouvertes : une par console (« rp:<identifiant> »), une pour la liste des consoles, une pour le Cloud
const cloudWins = new Map(); // clé → { cw, g } ; g : ce que la fenêtre affiche
const cloudOf = (wc) => [...cloudWins.values()].find((s) => s.cw.webContents === wc);
let cloudSessionReady = false;
function cloudUserAgent() {
  if (isMac) return app.userAgentFallback.replace(/ (?:Electron|Game-Launcher|game-launcher)\/[^ ]+/gi, '');
  // xbox.com/play n'accepte que les navigateurs connus : on se présente comme Microsoft Edge (même moteur)
  const v = process.versions.chrome.split('.')[0];
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v}.0.0.0 Safari/537.36 Edg/${v}.0.0.0`;
}
// play.xbox.com = la préversion du nouveau site ; on reste sur www.xbox.com/…/play
const PREVIEW_SITE = /^https:\/\/play\.xbox\.com(\/|$)/i;
function prepareCloudSession() {
  if (cloudSessionReady) return;
  cloudSessionReady = true;
  const { session } = require('electron');
  const ses = session.fromPartition(CLOUD_PARTITION);
  // au niveau réseau : toute page (ou cadre) play.xbox.com est bloquée, quelle que soit la façon dont elle est demandée
  if (!isMac) ses.webRequest.onBeforeRequest({ urls: ['https://play.xbox.com/*'] }, (d, cb) =>
    cb({ cancel: !cloudOf(d.webContents)?.g.allowPreview && (d.resourceType === 'mainFrame' || d.resourceType === 'subFrame') }));
  // Les cookies « de session » de xbox.com (dont le choix « Quitter l'aperçu ») sont effacés à la fermeture
  // du lanceur : on les rend durables (30 jours) pour que ces choix restent en mémoire.
  if (!isMac) ses.cookies.on('changed', (_e, c, _cause, removed) => {
    if (removed || c.session === false || c.expirationDate || !/(^|\.)xbox\.com$/i.test(c.domain || '')) return;
    const host = (c.domain || '').replace(/^\./, '');
    ses.cookies.set({
      url: `https://${host}${c.path || '/'}`,
      name: c.name, value: c.value, path: c.path,
      ...(c.hostOnly ? {} : { domain: c.domain }),
      secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite,
      expirationDate: Date.now() / 1000 + 30 * 86400,
    }).catch(() => {});
  });
  ses.setUserAgent(cloudUserAgent());
  const allowed = new Set(['fullscreen', 'pointerLock', 'keyboardLock', 'clipboard-sanitized-write']);
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(allowed.has(perm)));
}
// Lien Cloud Gaming collé ou passé au démarrage (Game Launcher.exe "https://www.xbox.com/fr-FR/play/launch/…")
function cloudLinkFrom(text) {
  const m = String(text || '').match(/https:\/\/www\.xbox\.com\/[a-z]{2}-[a-z]{2}\/play\/launch\/([^/?#\s]+)\/([A-Z0-9]{12})\b[^\s]*/i);
  if (!m) return null;
  const name = m[1].replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  return { name, cloudUrl: m[0] };
}
// Sur Mac, la barre du lecteur bascule sans créer un autre bureau macOS.
// Le bouton vert de la fenêtre peut aussi avoir activé le plein écran natif.
function streamFull(cw) {
  return cw.isFullScreen() || (isMac && cw.isSimpleFullScreen());
}
function enterCloudFullscreen(cw) {
  if (!isMac) return cw.setFullScreen(true);
  if (!cw.isFocused()) cw.focus();
  cw.setSimpleFullScreen(true);
}
function leaveCloudFullscreen(cw) {
  // la page peut avoir demandé elle-même le plein écran : on l'en fait sortir aussi
  cw.webContents.executeJavaScript('document.fullscreenElement && document.exitFullscreen()').catch(() => {});
  if (isMac && cw.isSimpleFullScreen()) cw.setSimpleFullScreen(false);
  else cw.setFullScreen(false);
}
function toggleCloudFullscreen(cw) {
  clearInterval(tileTimer); // choix de l'utilisateur : le rangement en cours ne doit pas l'annuler
  const on = !streamFull(cw);
  if (on) enterCloudFullscreen(cw);
  else leaveCloudFullscreen(cw);
  library.settings = { ...library.settings, cloudFullscreen: on };
}
// Place d'une nouvelle fenêtre de stream ; celles déjà ouvertes ne bougent pas
const streamPlace = require('./streamplace');
function placeStream(key, full) {
  const { screen } = require('electron');
  const open = [...cloudWins.values()].map((s) => s.cw).filter((cw) => !cw.isDestroyed() && !cw.isMinimized());
  const home = win && !win.isDestroyed() ? screen.getDisplayMatching(win.getNormalBounds()) : screen.getPrimaryDisplay();
  return streamPlace.place({
    displays: screen.getAllDisplays(), home: home.id, full, saved: library.settings?.streamWindows?.[key],
    busy: open.map((cw) => screen.getDisplayMatching(cw.getBounds()).id),
  });
}
function rememberStream(key, cw) {
  const full = streamFull(cw);
  // en plein écran, c'est l'écran qui compte (la fenêtre a pu en changer depuis)
  const b = full ? streamPlace.centered(require('electron').screen.getDisplayMatching(cw.getBounds()).workArea) : cw.getNormalBounds();
  library.settings = { ...library.settings, streamWindows: { ...library.settings?.streamWindows, [key]: { x: b.x, y: b.y, width: b.width, height: b.height, full } } };
}
// Mosaïque (seulement à la demande, bouton de la barre) : toutes les fenêtres côte à côte sur l'écran du lanceur
let tileTimer = null;
function tileCloudWindows() {
  const list = [...cloudWins.values()].map((s) => s.cw);
  if (!list.length) return;
  const { screen } = require('electron');
  const area = screen.getDisplayMatching((win && !win.isDestroyed() ? win : list[0]).getNormalBounds()).workArea;
  const cols = Math.ceil(Math.sqrt(list.length));
  const rows = Math.ceil(list.length / cols);
  const slots = list.map((cw, i) => {
    const row = Math.floor(i / cols);
    const inRow = row === rows - 1 ? list.length - row * cols : cols; // la dernière rangée occupe toute la largeur
    const width = Math.floor(area.width / inRow), height = Math.floor(area.height / rows);
    if (cw.isMinimized()) cw.restore();
    if (streamFull(cw)) leaveCloudFullscreen(cw);
    cw.moveTop();
    return { cw, x: area.x + (i % cols) * width, y: area.y + row * height, width, height };
  });
  // En quittant le plein écran ou la réduction, Windows remet l'ancienne taille un peu plus tard :
  // on replace les fenêtres jusqu'à ce qu'elles restent en place (2,5 s au maximum)
  let tries = 0, stable = 0;
  const settle = () => {
    let ok = true;
    for (const { cw, ...b } of slots) {
      if (cw.isDestroyed()) continue;
      const now = cw.getBounds();
      if (!streamFull(cw) && !cw.isMaximized() && Object.keys(b).every((k) => Math.abs(now[k] - b[k]) <= 2)) continue;
      ok = false;
      if (streamFull(cw)) leaveCloudFullscreen(cw);
      else {
        if (cw.isMaximized()) cw.unmaximize();
        cw.setBounds(b);
      }
    }
    stable = ok ? stable + 1 : 0;
    if (stable >= 5 || ++tries >= 25) clearInterval(tileTimer);
  };
  clearInterval(tileTimer);
  tileTimer = setInterval(settle, 100);
  settle();
}
// L'écran de lancement reste affiché jusqu'à ce que la fenêtre du jeu prenne la main ; le lanceur se réduit ensuite
let stopLeaving = null;
function leaveForGame(ms = 30000) {
  stopLeaving?.();
  if (!win || win.isDestroyed()) return;
  const w = win;
  const stop = () => { clearTimeout(timer); w.off('blur', done); stopLeaving = null; };
  const done = () => {
    stop();
    send('launch:done');
    // le temps que la barre se remplisse
    if (library.settings?.minimizeOnLaunch) setTimeout(() => { if (!w.isDestroyed()) w.minimize(); }, 500);
  };
  const timer = setTimeout(done, w.isFocused() ? ms : 1500); // déjà en arrière-plan : le jeu est devant
  w.on('blur', done);
  stopLeaving = stop;
}
function showLauncher() {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.focus();
}
// Barre flottante (souris) au-dessus du jeu : revenir au lanceur, réduire, plein écran, quitter…
function attachCloudBar(cw) {
  const wc = cw.webContents;
  const discreet = () => library.settings?.cloudBarDiscreet === true;
  const bar = require('./cloudbar').attachBar(cw, {
    discreet,
    state: () => ({
      pad: cloudOf(wc)?.pad, muted: wc.isAudioMuted(), fullscreen: streamFull(cw), discreet: discreet(), several: cloudWins.size > 1,
      remote: (!!cloudOf(wc)?.g.direct && !cloudOf(wc)?.g.cloudProduct) || /^https:\/\/play\.xbox\.com\/([\w-]+\/)?remoteplay/i.test(wc.getURL()),
    }),
    actions: {
      launcher: () => {
        if (streamFull(cw)) cw.minimize(); // sinon le stream reste visible à côté
        showLauncher();
      },
      // le menu du lanceur, pour ouvrir une autre console sans quitter celle-ci
      consoles: () => {
        if (streamFull(cw)) cw.minimize();
        showLauncher();
        send('consoles:open');
      },
      tile: tileCloudWindows,
      mute: () => wc.setAudioMuted(!wc.isAudioMuted()),
      capture: async () => {
        const dir = path.join(app.getPath('pictures'), 'Game Launcher');
        const img = await wc.capturePage();
        if (img.isEmpty()) throw new Error('capture vide');
        fs.mkdirSync(dir, { recursive: true });
        const d = new Date();
        const stamp = new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 23).replace('T', ' ').replace(/[:.]/g, '-');
        // le nom du jeu en tête : la capture apparaît dans sa fiche
        const g = cloudOf(wc)?.g || {};
        const name = (g.name || g.title?.split(' — ')[0] || 'Capture').replace(/[<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').trim();
        fs.writeFileSync(path.join(dir, `${name} ${stamp}.png`), img.toPNG());
        return true;
      },
      reload: () => wc.reload(),
      discreet: () => {
        library.settings = { ...library.settings, cloudBarDiscreet: !discreet() };
        saveLibrary(library);
      },
      minimize: () => cw.minimize(),
      fullscreen: () => toggleCloudFullscreen(cw),
      close: () => cw.close(),
    },
  });
  const entry = cloudOf(wc);
  if (!entry?.g.direct) return;
  entry.updateBar = bar.update;
  entry.pad = 'waiting';
  // La vue de la barre peut garder le focus DOM dans la fenêtre active.
  const notifyActive = () => {
    if (!cw.isDestroyed() && !wc.isDestroyed()) wc.send('stream:active', cw.isFocused() && !cw.isMinimized());
  };
  wc.on('did-finish-load', notifyActive);
  for (const event of ['focus','blur','minimize','restore']) cw.on(event, notifyActive);
}
// Le site et les fenêtres Microsoft partagent la partition persistante du streaming.
function saveWebSession(ses) {
  ses.flushStorageData();
  ses.cookies.flushStore().catch(err => console.warn('Session Xbox', err.message));
}
let xboxWebWindow;
function openXboxWebAccount() {
  if (cloudMode() !== 'launcher') return shell.openExternal('https://play.xbox.com/fr-FR');
  if (xboxWebWindow && !xboxWebWindow.isDestroyed()) {
    if (xboxWebWindow.isMinimized()) xboxWebWindow.restore();
    xboxWebWindow.show();
    return;
  }
  prepareCloudSession();
  const account = xboxWebWindow = new BrowserWindow({
    title: 'Compte Xbox sur le site', width: 1080, height: 760,
    webPreferences: { partition: CLOUD_PARTITION, contextIsolation: true, sandbox: true }
  });
  if (isMac) require('./mac-xbox').watchLogin(account, () => 'https://play.xbox.com/fr-FR', { dialog, shell });
  const ses = account.webContents.session;
  account.webContents.setWindowOpenHandler(({url}) => {
    if (!/^https:\/\/([\w-]+\.)*(live\.com|microsoft\.com|microsoftonline\.com|xbox\.com|xboxlive\.com)\//i.test(url))
      return { action: 'deny' };
    return { action: 'allow', overrideBrowserWindowOptions: { webPreferences: { partition: CLOUD_PARTITION, sandbox: true } } };
  });
  account.once('closed', () => { xboxWebWindow = null; saveWebSession(ses); });
  return account.loadURL('https://play.xbox.com/fr-FR');
}
ipcMain.handle('cloud:account', openXboxWebAccount);

function openCloudWindow(g, webOnly = false) {
  if (isMac && !webOnly && !g.direct && library.settings?.cloudDirect !== false && xboxAccount.signedIn()) {
    const productId = xboxStream.cloudProduct(g.cloudUrl);
    if (productId) {
      // Ne jamais réutiliser une fenêtre avec le preload du site pour le lecteur local.
      g = { ...g, key: 'xcloud:' + productId, direct: true, cloudProduct: productId };
    }
  }
  prepareCloudSession();
  const key = g.key || 'cloud';
  const open = cloudWins.get(key);
  if (open) {
    open.g = g;
    open.cw.setTitle(g.title || `${g.name} — Cloud Gaming`);
    if (!g.direct) open.cw.loadURL(g.cloudUrl);
    if (open.cw.isMinimized()) open.cw.restore();
    open.cw.show();
    open.cw.focus();
    return;
  }
  const several = cloudWins.size > 0;
  const start = Date.now();
  const { full, ...bounds } = placeStream(key, !!(g.fullscreen || !g.allowPreview) && library.settings?.cloudFullscreen !== false);
  const later = !several && !g.direct; // affichée une fois la page prête : l'écran de lancement reste devant d'ici là
  const cw = new BrowserWindow({
    show: !later,
    ...bounds, minWidth: 520, minHeight: 320,
    title: g.title || `${g.name} — Cloud Gaming`,
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    fullscreen: full && !later && !isMac,
    webPreferences: {
      ...(g.direct ? {} : { partition: CLOUD_PARTITION }), contextIsolation: true, sandbox: true,
      preload: path.join(__dirname, g.direct ? 'xboxstream-preload.js' : 'stream-preload.js'),
      backgroundThrottling: false, // l'image ne ralentit pas quand une autre fenêtre est active
    },
  });
  const entry = { cw, g, online: g.online === true };
  cloudWins.set(key, entry);
  if (isMac && !g.direct) require('./mac-xbox').watchLogin(cw, () => entry.g.cloudUrl, { dialog, shell: key === 'rp' || key.startsWith('rp:') ? null : shell });
  cw.setMenu(null);
  cw.on('page-title-updated', (e) => e.preventDefault());
  const wc = cw.webContents;
  wc.on('will-prevent-unload', (e) => e.preventDefault()); // la page ne peut pas empêcher la fermeture
  // connexion Microsoft dans une petite fenêtre (même session) ; autres liens dans le navigateur
  wc.setWindowOpenHandler(({ url }) => {
    if (g.direct) return { action: 'deny' };
    if (!isMac && PREVIEW_SITE.test(url)) return { action: 'deny' }; // la préversion essaie aussi de s'ouvrir en nouvelle fenêtre
    if (/^https:\/\/([\w-]+\.)*(live\.com|microsoft\.com|microsoftonline\.com|xbox\.com|xboxlive\.com)\//.test(url)) {
      return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 680, autoHideMenuBar: true, webPreferences: { partition: CLOUD_PARTITION } } };
    }
    if (!(isMac && (key === 'rp' || key.startsWith('rp:')))) shell.openExternal(url);
    return { action: 'deny' };
  });
  // le site classique (www.xbox.com/…/play/launch/…) renvoie les comptes inscrits à la préversion vers
  // play.xbox.com, qui refuse l'offre Cloud Gaming : on reste sur le site classique
  const stayClassic = (e, url) => { if (!isMac && !entry.g.allowPreview && PREVIEW_SITE.test(url)) e.preventDefault(); };
  wc.on('will-navigate', stayClassic);
  wc.on('will-redirect', stayClassic);
  wc.on('will-frame-navigate', (e) => stayClassic(e, e.url));
  // filet de sécurité : si la préversion s'affiche quand même, on revient au lien classique demandé
  let back = 0;
  wc.on('did-navigate', (_e, url) => {
    if (isMac || entry.g.allowPreview || !PREVIEW_SITE.test(url) || back++ > 2) return;
    wc.loadURL(entry.g.cloudUrl);
  });
  // F11 : plein écran ; Ctrl+W ou Alt+F4 : quitter le jeu et revenir au lanceur
  wc.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11' || (isMac && input.control && input.meta && input.key.toLowerCase() === 'f')) {
      e.preventDefault();
      if (!input.isAutoRepeat) toggleCloudFullscreen(cw);
    }
    if ((input.control || (isMac && input.meta)) && input.key.toLowerCase() === 'w') { cw.close(); e.preventDefault(); }
  });
  attachCloudBar(cw);
  if (isMac && full && !later) cw.once('ready-to-show', () => {
    if (!cw.isDestroyed() && !streamFull(cw)) enterCloudFullscreen(cw);
  });
  if (later) {
    const reveal = () => {
      clearTimeout(slow);
      if (cw.isDestroyed() || cw.isVisible()) return;
      cw.show();
      if (full) enterCloudFullscreen(cw);
    };
    const slow = setTimeout(reveal, 8000);
    cw.once('ready-to-show', reveal);
  }
  if (g.direct) {
    wc.on('will-navigate', event => event.preventDefault());
    cw.loadFile(path.join(__dirname, 'renderer', 'stream.html'), { query: { mode: g.cloudProduct ? 'cloud' : entry.online ? 'online' : 'home', ...(g.localFirst ? { fallback: 'online' } : {}) } });
  }
  else cw.loadURL(g.cloudUrl);
  leaveForGame();
  cw.on('close', () => {
    if (!entry.g.direct) saveWebSession(wc.session);
    rememberStream(key, cw);
  });
  cw.on('closed', () => {
    cloudWins.delete(key);
    closeStream(entry);
    // temps de jeu (fenêtre ouverte), retenu sur la fiche Cloud du jeu
    const cg = storeGame('cloud', entry.g.appId);
    const since = entry.g.cloudProduct ? entry.playingAt : start;
    if (cg && since) cg.playtime = (cg.playtime || 0) + Math.round((Date.now() - since) / 1000);
    saveLibrary(library);
    if (entry.switching) return;
    if (!cloudWins.size) showLauncher(); // le lanceur revient quand le dernier jeu est fermé
    send('cloud:closed', entry.g.id);
  });
}

// ---------- Switch 2 (émulateur lichii) ----------
// Fritchii livré avec Game Launcher (installateur : resources\switch2, sans recettes ni clés), copié au premier usage
// dans les données de Game Launcher (dossier modifiable : clés, sauvegardes et réglages vont dans son dossier user)
const SWITCH2_BUNDLED = !isMac && process.resourcesPath ? path.join(process.resourcesPath, 'switch2') : '';
const SWITCH2_LOCAL = path.join(app.getPath('userData'), 'emulators', 'switch2', 'lichii.exe');
const SWITCH2_DEFAULT = isMac ? mac.application('lichii')
  : ['C:\\Console\\emulators\\Switch 2\\lichii.exe', 'E:\\Games\\Switch 2\\lichii.exe', SWITCH2_LOCAL].find((f) => fs.existsSync(f))
    || (SWITCH2_BUNDLED && fs.existsSync(path.join(SWITCH2_BUNDLED, 'lichii.exe')) ? SWITCH2_LOCAL : 'E:\\Games\\Switch 2\\lichii.exe'); // console, dossier habituel, sinon celui livré
let switch2Copy = null;
function switch2Ready() {
  if (isMac || emuPath() !== SWITCH2_LOCAL || fs.existsSync(SWITCH2_LOCAL) || !SWITCH2_BUNDLED || !fs.existsSync(path.join(SWITCH2_BUNDLED, 'lichii.exe'))) return Promise.resolve();
  return (switch2Copy ||= new Promise((resolve, reject) => {
    const c = spawn('robocopy.exe', [SWITCH2_BUNDLED, path.dirname(SWITCH2_LOCAL), '/E', '/R:1', '/W:1', '/NFL', '/NDL', '/NJH', '/NJS', '/NP'], { windowsHide: true });
    c.on('error', reject);
    c.on('close', (code) => (code < 8 ? resolve() : reject(new Error(`copie de l'émulateur Switch 2 impossible (${code})`))));
  }).finally(() => { switch2Copy = null; }));
}
const ROM_EXT = new Set(['.nup', '.nsp', '.xci', '.nro']);
const emuPath = () => library.settings?.switch2Emu || SWITCH2_DEFAULT;
const emuUser = () => isMac ? path.join(app.getPath('appData'), 'lichii') : path.join(path.dirname(emuPath()), 'user');

// Dossiers de jeux déclarés dans la config de l'émulateur (+ son dossier "games")
function emuGameDirs() {
  const dirs = new Set([isMac ? path.join(app.getPath('home'), 'Games', 'Switch 2') : path.join(path.dirname(emuPath()), 'games')]);
  try {
    const ini = fs.readFileSync(path.join(emuUser(), 'config', 'qt-config.ini'), 'utf8');
    for (const m of ini.matchAll(/^Paths\\gamedirs\\\d+\\path=(.+)$/gm)) {
      const p = m[1].trim().replace(/^"|"$/g, '');
      if (!/^(SDMC|UserNAND|SysNAND)$/i.test(p)) dirs.add(path.normalize(p));
    }
  } catch {}
  return [...dirs];
}

// Temps de jeu (play_time/playtime.bin : [title id u64][secondes u64]) et dernières sessions (launched.json)
function emuPlayData() {
  const times = {}, launched = {};
  try {
    const b = fs.readFileSync(path.join(emuUser(), 'play_time', 'playtime.bin'));
    for (let o = 0; o + 16 <= b.length; o += 16) {
      times[b.readBigUInt64LE(o).toString(16).padStart(16, '0')] = Number(b.readBigUInt64LE(o + 8));
    }
  } catch {}
  try {
    const j = JSON.parse(fs.readFileSync(path.join(emuUser(), 'cache', 'launched.json'), 'utf8'));
    for (const [id, v] of Object.entries(j)) launched[id.toLowerCase()] = v.timestamp * 1000;
  } catch {}
  return { times, launched };
}

// Title ID tiré du nom de fichier ; tolère un caractère en trop (ex. "[04004860224DEC000]")
function resolveTitleId(raw, known) {
  if (!raw) return null;
  raw = raw.toLowerCase();
  if (raw.length === 16) return raw;
  for (let i = 0; i < raw.length; i++) {
    const c = raw.slice(0, i) + raw.slice(i + 1);
    if (known.has(c)) return c;
  }
  return null;
}

function nameFromFile(f) {
  const base = path.basename(f, path.extname(f));
  return base.replace(/\[[^\]]*\]/g, '').replace(/_+/g, ' ').trim();
}

function scanSwitch2() {
  if (!fs.existsSync(emuPath())) return [];
  const { times, launched } = emuPlayData();
  const known = new Set([...Object.keys(times), ...Object.keys(launched)]);
  const found = [];
  for (const dir of emuGameDirs()) {
    let files;
    try { files = fs.readdirSync(dir); } catch { continue; }
    for (const f of files) {
      if (!ROM_EXT.has(path.extname(f).toLowerCase())) continue;
      const base = path.basename(f, path.extname(f));
      const idm = base.match(/\[([0-9a-f]{16,17})\]/i) || base.match(/^([0-9a-f]{16})(?:_v\d+)?$/i);
      const titleId = resolveTitleId(idm?.[1], known);
      const name = nameFromFile(f);
      const romPath = path.join(dir, f);
      found.push({ source: 'switch2', appId: romPath.toLowerCase(), name, romPath, titleId, unnamed: /^[0-9a-f]{16}( v\d+)?$/i.test(name) });
    }
  }
  // un fichier nommé seulement par son ID reprend le nom d'un autre fichier du même jeu
  for (const g of found.filter((x) => x.unnamed)) {
    g.name = found.find((x) => !x.unnamed && x.titleId && x.titleId === g.titleId)?.name || `Jeu Switch 2 (${g.titleId || g.name})`;
  }
  return found.map(({ unnamed, ...g }) => g);
}

// Les fichiers .nup se terminent par une suite d'entrées [type u32][taille u32][données] :
// 3 = icône JPEG, 4 = version, 5 = nom, 6 = éditeur. On la retrouve en partant de l'icône.
function parseNupFooter(buf) {
  const end = buf.length;
  for (let p = 0; p + 11 < end; p++) {
    if (buf[p + 8] !== 0xff || buf[p + 9] !== 0xd8 || buf[p + 10] !== 0xff) continue;
    if (buf.readUInt32LE(p) !== 3) continue;
    const entries = [];
    let q = p;
    while (q + 8 <= end) {
      const t = buf.readUInt32LE(q), l = buf.readUInt32LE(q + 4);
      if (t > 64 || q + 8 + l > end) break;
      entries.push([t, buf.subarray(q + 8, q + 8 + l)]);
      q += 8 + l;
    }
    if (q !== end) continue; // la chaîne doit se terminer pile à la fin du fichier
    const get = (t) => entries.find((e) => e[0] === t)?.[1];
    return {
      icon: get(3),
      version: get(4)?.toString('utf8'),
      name: get(5)?.toString('utf8'),
      publisher: get(6)?.toString('utf8'),
    };
  }
  return null;
}
function nupMeta(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    for (const span of [1 << 20, 8 << 20]) {
      const n = Math.min(span, size);
      const buf = Buffer.alloc(n);
      fs.readSync(fd, buf, 0, n, size - n);
      const meta = parseNupFooter(buf);
      if (meta || n === size) return meta;
    }
  } catch {
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  return null;
}

// .nsp : métadonnées chiffrées, lues avec les clés de l'émulateur (user/keys/prod.keys)
function nspMetaSafe(file) {
  const keys = path.join(emuUser(), 'keys', 'prod.keys');
  if (!fs.existsSync(keys)) return null;
  try {
    return require('./nsp').nspMeta(file, keys);
  } catch (e) {
    console.error('Lecture .nsp impossible :', file, e.message);
    return null;
  }
}

// Récupère l'icône, le vrai nom, l'éditeur et la version des jeux Switch 2 (.nup et .nsp)
const META_V = 2; // incrémenter pour relire les métadonnées de tous les jeux
function fillSwitch2Art() {
  for (const g of library.games) {
    if (g.source !== 'switch2' || !g.romPath || g.metaV === META_V) continue;
    const isNup = /\.nup$/i.test(g.romPath), isNsp = /\.nsp$/i.test(g.romPath);
    if (!isNup && !isNsp) continue;
    const m = isNup ? nupMeta(g.romPath) : nspMetaSafe(g.romPath);
    g.metaV = META_V;
    if (!m) continue;
    if (m.titleId && !g.titleId) g.titleId = m.titleId; // permet de retrouver le temps de jeu de l'émulateur
    g.searchName = (m.nameEn || m.name || '').trim() || undefined; // nom anglais : meilleur pour chercher les jaquettes
    if (g.cover) m.icon = null; // ne remplace pas une jaquette existante
    if (m.icon?.length) {
      fs.mkdirSync(COVERS_DIR(), { recursive: true });
      const key = g.titleId || crypto.createHash('md5').update(g.romPath).digest('hex');
      const dest = path.join(COVERS_DIR(), `switch2-${key}.jpg`);
      fs.writeFileSync(dest, m.icon);
      g.cover = pathToFileURL(dest).href;
    }
    // remplace le nom tiré du fichier (ex. "Pokopia") sauf si l'utilisateur l'a renommé
    if (m.name && g.name === nameFromFile(g.romPath)) g.name = m.name.trim();
    if (m.publisher) g.publisher = m.publisher.trim();
    if (m.version) g.version = m.version.trim();
  }
}

// Enlève les jeux Switch 2 dont le fichier a été supprimé (seulement si leur dossier est accessible,
// pour ne pas vider l'étagère quand un disque externe est débranché)
function pruneMissingSwitch2() {
  const before = library.games.length;
  library.games = library.games.filter(
    (g) => !(g.source === 'switch2' || EMU_OF[g.source]) || !g.romPath || fs.existsSync(g.romPath) || !fs.existsSync(path.dirname(g.romPath))
  );
  return before - library.games.length;
}

// Reprend le temps de jeu et la dernière session enregistrés par l'émulateur
function syncSwitch2Stats() {
  const { times, launched } = emuPlayData();
  for (const g of library.games) {
    if (g.source !== 'switch2' || !g.titleId) continue;
    if (times[g.titleId] != null) g.playtime = Math.max(times[g.titleId], 0);
    if (launched[g.titleId]) g.lastPlayed = Math.max(g.lastPlayed || 0, launched[g.titleId]);
  }
}

// ---------- Émulateurs rétro (GBA : VisualBoyAdvance-M, GameCube/Wii : Dolphin) ----------
// émulateurs installés avec le système de la console (C:\Console\emulators), sinon dossiers habituels
const CONSOLE_EMUS = 'C:\\Console\\emulators';
const firstExisting = (...p) => p.find((f) => fs.existsSync(f)) || p[p.length - 1];
const EMUS = {
  gba: {
    exe: 'E:\\Games\\GBA\\visualboyadvance-m.exe',
    ext: ['.gba', '.gbc', '.gb'],
    args: (_full, rom) => [rom], // plein écran : voir vbaFullscreen()
  },
  dolphin: {
    exe: firstExisting(`${CONSOLE_EMUS}\\Dolphin\\Dolphin.exe`, 'E:\\Games\\Dolphin-x64\\Dolphin.exe'),
    ext: ['.iso', '.rvz', '.gcm', '.gcz', '.wbfs', '.ciso', '.wia', '.wad'],
    // -b : Dolphin se ferme avec le jeu (le temps de jeu est compté jusque-là)
    args: (full, rom) => ['-b', ...(full ? ['-C', 'Dolphin.Display.Fullscreen=True'] : []), '-e', rom],
  },
  ps2: {
    exe: 'F:\\Games\\PCSX2\\pcsx2-qt.exe',
    ext: ['.chd', '.iso', '.cso', '.zso', '.cue', '.mdf', '.nrg'],
    // -batch : PCSX2 se ferme avec le jeu
    args: (full, rom) => ['-batch', ...(full ? ['-fullscreen'] : []), '--', rom],
  },
};
const EMU_OF = { gba: 'gba', gamecube: 'dolphin', wii: 'dolphin', ps2: 'ps2' };
let gbaPlayer = null; // émulateur GBA intégré (gba.js), sauf si VisualBoyAdvance-M est choisi dans les Paramètres
const gbaBuiltin = () => library.settings?.gbaBuiltin !== false;
// émulateur PS2 intégré (ps2.js : PCSX2 installé et configuré par Game Launcher), sauf si un autre PCSX2 est choisi
const ps2Emu = require('./ps2')({ app, send });
const shopDrive = require('./shop').drive;
const ps2Builtin = () => !isMac && library.settings?.ps2Builtin !== false;
// PCSX2 déjà installé ailleurs (choisi dans les Paramètres, ou dossier habituel) : repris par l'émulateur intégré
const ps2External = () => library.settings?.emus?.ps2 || ['H:\\Games\\PCSX2\\pcsx2-qt.exe', EMUS.ps2.exe].find((p) => fs.existsSync(p)) || EMUS.ps2.exe;
const retroExe = (emu) => (emu === 'ps2' && ps2Builtin() ? ps2Emu.exe()
  : (emu === 'ps2' && !isMac ? ps2External() : library.settings?.emus?.[emu] || (isMac ? mac.application({ gba: 'VisualBoyAdvance-M', dolphin: 'Dolphin', ps2: 'PCSX2' }[emu]) : EMUS[emu].exe)));

// Émulateur « portable » (sa config est dans son dossier) mais sans le fichier qui l'indique :
// il partirait sur une config vide dans Documents et rouvrirait son assistant de démarrage
function ensurePortable(emu) {
  if (isMac) return;
  const dir = path.dirname(retroExe(emu));
  const marks = { ps2: ['inis', 'portable.ini', 'portable.txt'], dolphin: ['User', 'portable.txt'] }[emu];
  if (!marks) return;
  const [cfg, ...files] = marks;
  if (!fs.existsSync(path.join(dir, cfg)) || files.some((f) => fs.existsSync(path.join(dir, f)))) return;
  try { fs.writeFileSync(path.join(dir, files[0]), ''); } catch {}
}

// Dossier des données de Dolphin (config, NAND Wii, sauvegardes) : celui de Dolphin portable (User) s'il est
// modifiable par ce compte ; sinon (console : Dolphin partagé dans C:\Console\emulators sans droit d'écriture pour ce
// profil), un dossier propre au profil, qui reprend la config du dossier partagé (langue, manettes) à sa création.
// Sans ça, Dolphin affiche « Impossible d'écrire BT.DINF vers SYSCONF » et « SetupWiiMemory » au lancement d'un jeu Wii.
function dolphinUser() {
  const shared = path.join(path.dirname(retroExe('dolphin')), 'User');
  if (isMac) return { dir: shared, own: false };
  try {
    fs.mkdirSync(path.join(shared, 'Wii'), { recursive: true });
    const probe = path.join(shared, 'Wii', `.gl-${process.pid}`);
    fs.writeFileSync(probe, ''); fs.rmSync(probe, { force: true });
    return { dir: shared, own: false };
  } catch {}
  const own = path.join(app.getPath('userData'), 'dolphin-user');
  if (!fs.existsSync(own)) {
    try { fs.mkdirSync(own, { recursive: true }); if (fs.existsSync(path.join(shared, 'Config'))) fs.cpSync(path.join(shared, 'Config'), path.join(own, 'Config'), { recursive: true }); } catch (e) { console.error('Dolphin :', e.message); }
  }
  return { dir: own, own: true };
}

// Dossiers de jeux : dossier de l'émulateur, ses sous-dossiers ROMS/Roms/Games, et (Dolphin) ceux de sa config
function retroDirs(emu) {
  const base = isMac ? path.join(app.getPath('home'), 'Games', {gba:'GBA', dolphin:'Dolphin', ps2:'PS2'}[emu]) : path.dirname(retroExe(emu));
  const dirs = new Set([base]);
  try {
    for (const d of fs.readdirSync(base, { withFileTypes: true })) {
      if (d.isDirectory() && /^(roms?|games|jeux|isos?)$/i.test(d.name)) dirs.add(path.join(base, d.name));
    }
  } catch {}
  if (emu === 'dolphin') {
    for (const ini of [path.join(app.getPath('appData'), 'Dolphin', 'Config', 'Dolphin.ini'), path.join(base, 'User', 'Config', 'Dolphin.ini'), path.join(app.getPath('userData'), 'dolphin-user', 'Config', 'Dolphin.ini'), path.join(app.getPath('documents'), 'Dolphin Emulator', 'Config', 'Dolphin.ini'), path.join(app.getPath('appData'), 'Dolphin Emulator', 'Config', 'Dolphin.ini')]) {
      try {
        for (const m of fs.readFileSync(ini, 'utf8').matchAll(/^ISOPath\d+\s*=\s*(.+)$/gm)) dirs.add(path.normalize(m[1].trim()));
      } catch {}
    }
  }
  return [...dirs];
}

// Fichiers de jeux d'un dossier (et de ses sous-dossiers directs : un jeu par dossier)
function romFiles(dir, exts, depth = 1) {
  const out = [];
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && depth > 0) out.push(...romFiles(p, exts, depth - 1));
    else if (e.isFile() && exts.includes(path.extname(e.name).toLowerCase())) out.push(p);
  }
  return out;
}

// GameCube ou Wii, et nom interne, lus dans l'en-tête du disque
function discInfo(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.wbfs' || ext === '.wad') return { platform: 'wii' };
  let b;
  try {
    const fd = fs.openSync(file, 'r');
    b = Buffer.alloc(0x8100);
    fs.readSync(fd, b, 0, b.length, 0);
    fs.closeSync(fd);
  } catch { return { platform: 'gamecube' }; }
  const magic = b.toString('latin1', 0, 4);
  let h = 0; // début de l'en-tête du disque
  if (magic === 'RVZ\x01' || magic === 'WIA\x01') {
    // WIA/RVZ : type de disque (1 = GameCube, 2 = Wii) puis en-tête du disque non compressé
    const t = b.readUInt32BE(0x48);
    h = 0x58;
    return { platform: t === 2 ? 'wii' : 'gamecube', discId: b.toString('latin1', h, h + 6), title: b.toString('latin1', h + 0x20, h + 0x60).replace(/\0.*$/s, '').trim() };
  }
  if (magic === 'CISO') h = 0x8000;
  if (b.length < h + 0x60) return { platform: 'gamecube' };
  const wii = b.readUInt32BE(h + 0x18) === 0x5d1c9ea3;
  return { platform: wii ? 'wii' : 'gamecube', discId: b.toString('latin1', h, h + 6), title: b.toString('latin1', h + 0x20, h + 0x60).replace(/\0.*$/s, '').trim() };
}

// "2187 - Pokemon - Version Emeraude (F)" → "Pokemon - Version Emeraude" ; "Legend_of_Zelda,_The_-_X" → "The Legend of Zelda - X"
function retroName(file) {
  let n = path.basename(file, path.extname(file)).replace(/_/g, ' ');
  n = n.replace(/\.nkit$/i, '').replace(/\[[^\]]*\]|\([^)]*\)/g, '').replace(/^\d{1,4}\s*-\s*/, '').replace(/\s+/g, ' ').trim();
  n = n.replace(/^(.+?) The( - .*)$/, 'The $1$2'); // "Sims 2 The - Castaway" → "The Sims 2 - Castaway"
  n = n.replace(/^(.+?), (The|Les?|La|L')\b(.*)$/i,(_m, a, art, rest) => `${art}${/'$/.test(art) ? '' : ' '}${a}${rest}`);
  return n;
}

// Nom anglais pour la recherche de jaquette (les titres Pokémon français ne sont pas connus de SteamGridDB)
const POKEMON_FR = { emeraude: 'Emerald', 'rouge feu': 'FireRed', 'vert feuille': 'LeafGreen', rubis: 'Ruby', saphir: 'Sapphire', rouge: 'Red', bleue: 'Blue', jaune: 'Yellow', or: 'Gold', argent: 'Silver', cristal: 'Crystal' };
function retroSearchName(name) {
  const m = name.match(/^pok[eé]mon\s*-?\s*version\s+(.+)$/i);
  const en = m && POKEMON_FR[m[1].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()];
  return en ? `Pokémon ${en} Version` : undefined;
}

function scanRetro() {
  const found = [];
  for (const [emu, def] of Object.entries(EMUS)) {
    if (!fs.existsSync(retroExe(emu)) && !(emu === 'gba' && gbaBuiltin())) continue; // GBA : l'émulateur intégré suffit
    const seen = new Set();
    for (const dir of retroDirs(emu)) {
      for (const romPath of romFiles(dir, def.ext, dir === path.dirname(retroExe(emu)) ? 0 : 1)) {
        const key = romPath.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const name = retroName(romPath);
        // même jeu en deux formats (ex. .chd et .iso) : un seul boîtier
        const dup = `${emu}:${name.toLowerCase()}`;
        if (seen.has(dup)) continue;
        seen.add(dup);
        if (emu === 'gba' || emu === 'ps2') {
          found.push({ source: emu, appId: key, name, romPath, searchName: retroSearchName(name) });
        } else {
          const d = discInfo(romPath);
          found.push({ source: d.platform, appId: key, name: name || d.title, romPath, discId: d.discId });
        }
      }
    }
  }
  return found.map((g) => (g.searchName ? g : (({ searchName, ...x }) => x)(g)));
}

// Jeux retirés par l'utilisateur : le scan ne doit pas les remettre
const removedKey = (g) => `${g.source}:${g.appId}`;
const removedSet = () => new Set(library.settings?.removed || []);

// ---------- Scan de dossiers choisis (jeux .exe sans lanceur) ----------
// Chaque sous-dossier du dossier choisi = un jeu ; on y cherche l'exécutable le plus probable.
// Si le dossier choisi contient lui-même des .exe, c'est un dossier de jeu à lui seul.
const EXE_SKIP = /unins|setup|install|autorun|autoplay|redist|vcredist|vc_redist|dxsetup|directx|dotnet|crash|report|helper|updat|patch|config|settings|benchmark|easyanticheat|eac_|battleye|be_service|cefprocess|cefsharp|webhelper|7z|winrar|python|java|node\.exe|ue4prereq|ueprereq|prereq|activation|register|repair|cleanup|touchup|notification|overlay|server\.exe|dedicated|editor|modmanager|svc|service|launcherpatcher|quicksfv/i;
const DIR_SKIP = /^(_commonredist|redist|redistributables?|directx|dotnet|vcredist|support|__installer|installers?|prereq\w*|easyanticheat|battleye|tools|docs?|manuals?|soundtrack|ost|artbook|extras?|mods?|logs?|crashreports?|\$recycle\.bin|system volume information|windows|program data)$/i;
const cleanName = (s) => s.replace(/[\s._-]v?\d+(\.\d+){1,3}\b/gi, ' ').replace(/[._]+/g, ' ')
  .replace(/\b(x64|x86|win64|win32|gog|repack|portable)\b/gi, '').replace(/[\s-]+$/, '').replace(/\s+/g, ' ').trim();
const nameKey = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

let scanCancel = false; // « Annuler » pendant le scan d'un dossier
async function exesIn(dir, depth = 0, out = []) {
  if (depth > 4 || out.length > 200 || scanCancel) return out;
  let ents;
  try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!DIR_SKIP.test(e.name)) await exesIn(p, depth + 1, out); }
    else if (/\.exe$/i.test(e.name) && !EXE_SKIP.test(e.name)) {
      try { out.push({ path: p, depth, size: (await fs.promises.stat(p)).size }); } catch {}
    }
  }
  return out;
}
// Installeur déguisé ? (nom quelconque mais Inno Setup, NSIS, InstallShield…)
// On lit la section ressources du .exe : manifeste + infos de version (FileDescription, OriginalFilename…)
const INSTALLER_SIG = /Inno Setup|JR\.Inno|Nullsoft|NSIS|InstallShield|WixBundle|WiX Toolset|Setup Factory|Wise Installation|Advanced Installer|InstallAware|Smart Install Maker|ClickTeam Install|Install Creator|7zS\.sfx|7-Zip SFX|WinRAR SFX|setup\.exe|installer\.exe/i;
const INSTALLER_DESC = /setup|install|unpack|extract|self-extract|sfx/i;
async function isInstaller(file) {
  let fh;
  try {
    fh = await fs.promises.open(file, 'r');
    const head = Buffer.alloc(4096);
    await fh.read(head, 0, 4096, 0);
    if (head.toString('latin1', 0, 2) !== 'MZ') return false;
    const pe = head.readUInt32LE(0x3c);
    if (pe + 24 > 4000 || head.toString('latin1', pe, pe + 4) !== 'PE\0\0') return false;
    const nSec = head.readUInt16LE(pe + 6), optSize = head.readUInt16LE(pe + 20);
    let rsrc = null;
    for (let i = 0, o = pe + 24 + optSize; i < nSec && o + 40 <= 4096; i++, o += 40) {
      if (head.toString('latin1', o, o + 8).replace(/\0+$/, '') === '.rsrc') rsrc = { size: head.readUInt32LE(o + 16), off: head.readUInt32LE(o + 20) };
    }
    if (!rsrc) return false;
    // les ressources sont surtout des icônes : les textes sont souvent à la fin, on lit au plus 4 Mo
    const len = Math.min(rsrc.size, 4 * 1024 * 1024);
    const buf = Buffer.alloc(len);
    await fh.read(buf, 0, len, rsrc.off + rsrc.size - len);
    if (INSTALLER_SIG.test(buf.toString('latin1'))) return true; // manifeste (ASCII)
    const u16 = buf.toString('utf16le') + buf.subarray(1).toString('utf16le'); // les 2 alignements possibles
    if (INSTALLER_SIG.test(u16)) return true;
    for (const key of ['FileDescription', 'OriginalFilename', 'InternalName']) {
      const m = u16.match(new RegExp(key + '\\0+([^\\0]{1,120})'));
      if (m && INSTALLER_DESC.test(m[1])) return true;
    }
    return false;
  } catch { return false; } finally { await fh?.close(); }
}
// Choisit l'exe principal : nom proche du dossier, peu profond, gros fichier
const NAME_STOP = new Set(['the', 'and', 'edition', 'definitive', 'remastered', 'complete', 'goty', 'deluxe', 'ultimate', 'collection', 'pack', 'game', 'year']);
function bestExe(exes, folderName) {
  const fk = nameKey(folderName);
  const words = folderName.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !NAME_STOP.has(w));
  const score = (x) => {
    const k = nameKey(path.basename(x.path, '.exe'));
    // l'exe à la racine du jeu (ex. Unreal : Stray.exe plutôt que Binaries\Win64\…-Shipping.exe) est préféré
    let s = Math.log10(x.size + 1) * 2 - x.depth * 2.5;
    // ressemblance avec le nom du dossier : nom entier, sinon mot par mot (PlayGTASanAndreas ↔ « GTA San Andreas »)
    const byWords = Math.min(8, 3 * words.filter((w) => k.includes(w)).length);
    if (k && fk && (fk.includes(k) || k.includes(fk))) s += 8;
    else if (byWords) s += byWords;
    else if (k && fk && k.slice(0, 4) === fk.slice(0, 4)) s += 3;
    if (/launcher/i.test(k)) s -= 2;
    if (x.size < 300 * 1024) s -= 4; // petits utilitaires
    return s;
  };
  return exes.sort((a, b) => score(b) - score(a)); // du plus probable au moins probable
}
// Compilation (ex. « GTA - The Trilogy - DE » : 3 jeux + un Launcher.exe commun) ?
// Oui si au moins 2 sous-dossiers au nom de jeu contiennent chacun un .exe de jeu,
// et que l'exe à la racine (s'il y en a un) ne porte pas le nom du dossier (sinon c'est un jeu unique).
const TECH_DIR = /^(bin|bin32|bin64|binaries|engine|data|content|game|games|x64|x86|win32|win64|windows|common|plugins|runtime|libs?|launcher|tools|support|retail|ship|shipping|base|main|core|app|sdk|jre|java|python|mono|monobleedingedge|dotnet|lang|languages?|localization|movies|videos?|music|audio|sound|shaders?|cache|saves?|config|cfg|maps|textures|assets|resources|res|packages?|paks?|dlc|update|patch|.*_data)$/i;
async function collectionKids(dir) {
  let ents;
  try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return null; }
  const fk = nameKey(path.basename(dir));
  for (const e of ents) {
    if (!e.isFile() || !/\.exe$/i.test(e.name) || EXE_SKIP.test(e.name)) continue;
    const k = nameKey(path.basename(e.name, '.exe'));
    if (k.length >= 3 && (fk.includes(k) || k.includes(fk))) return null;
  }
  const kids = [];
  for (const e of ents) {
    if (!e.isDirectory() || /^[_.$]/.test(e.name) || DIR_SKIP.test(e.name) || TECH_DIR.test(e.name)) continue;
    const p = path.join(dir, e.name);
    const exes = await exesIn(p);
    if (exes.some((x) => x.size >= 300 * 1024)) kids.push(p);
  }
  return kids.length >= 2 ? kids : null;
}
// onProg({ i, total, name, found }) : progression, pour l'écran de chargement
async function scanFolder(root, onProg) {
  const found = [];
  const known = new Set(library.games.flatMap((g) => [g.exePath, g.installDir]).filter(Boolean).map((p) => path.resolve(p).toLowerCase()));
  if (isMac) return mac.scan(root, known, onProg, () => scanCancel);
  const isKnown = (dir, exe) => known.has(exe.toLowerCase()) || [...known].some((k) => k === dir.toLowerCase() || k.startsWith(dir.toLowerCase() + path.sep));
  const add = async (dir) => {
    const exes = await exesIn(dir);
    if (!exes.length) return;
    // on prend le meilleur candidat qui n'est pas un installeur (5 essais max)
    let best = null;
    for (const x of bestExe(exes, path.basename(dir)).slice(0, 5)) if (!(await isInstaller(x.path))) { best = x; break; }
    if (!best || isKnown(dir, best.path)) return; // déjà sur l'étagère (Steam, Epic, ajouté à la main…)
    // sous-dossier au nom trop court (« DE », « LE ») : on ajoute le nom du dossier parent
    let name = cleanName(path.basename(dir)) || path.basename(best.path, '.exe');
    if (name.length <= 3 && dir !== root) name = `${cleanName(path.basename(path.dirname(dir)))} ${name}`;
    found.push({ source: 'manual', appId: 'dir:' + best.path.toLowerCase(), name, exePath: best.path, installDir: dir });
  };
  let ents = [];
  try { ents = await fs.promises.readdir(root, { withFileTypes: true }); } catch { return found; }
  // une compilation = un jeu par sous-dossier (et une compilation dans une compilation, sur 3 niveaux)
  const expand = async (p, lvl) => {
    const kids = lvl < 3 && (await collectionKids(p));
    if (!kids) return [p];
    const out = [];
    for (const k of kids) out.push(...(await expand(k, lvl + 1)));
    return out;
  };
  // le dossier choisi est-il lui-même UN jeu ? (exe à la racine, ou exe plus bas qui porte son nom :
  // « Days Gone » → BendGame\Binaries\Win64\DaysGone.exe)
  const isOneGame = async () => {
    if (ents.some((e) => e.isFile() && /\.exe$/i.test(e.name) && !EXE_SKIP.test(e.name))) return true;
    const fk = nameKey(path.basename(root));
    return fk.length >= 3 && (await exesIn(root)).some((x) => { const k = nameKey(path.basename(x.path, '.exe')); return k.length >= 3 && (fk.includes(k) || k.includes(fk)); });
  };
  let dirs;
  if (await collectionKids(root)) dirs = await expand(root, 0); // le dossier choisi est lui-même une compilation
  else if (await isOneGame()) dirs = [root];
  else {
    dirs = [];
    for (const e of ents) if (e.isDirectory() && !DIR_SKIP.test(e.name)) dirs.push(...(await expand(path.join(root, e.name), 1)));
  }
  for (let i = 0; i < dirs.length && !scanCancel; i++) {
    onProg?.({ root, i, total: dirs.length, name: path.basename(dirs[i]), found: found.length });
    await add(dirs[i]);
  }
  onProg?.({ root, i: dirs.length, total: dirs.length, name: '', found: found.length });
  return found;
}
async function scanFolders(onProg) {
  const out = [];
  for (const d of library.settings?.scanFolders || []) if (!scanCancel && fs.existsSync(d)) out.push(...(await scanFolder(d, onProg)));
  return out;
}
const sendScanProgress = (p) => win?.webContents.send('folders:progress', p);

function mergeScanned(list) {
  let added = 0;
  const removed = removedSet();
  for (const g of list) {
    if (removed.has(removedKey(g))) continue;
    if (library.games.some((x) => x.source === g.source && x.appId === g.appId)) continue;
    library.games.push({ id: crypto.randomUUID(), favorite: false, playtime: 0, lastPlayed: null, addedAt: Date.now(), args: '', ...g });
    added++;
  }
  saveLibrary(library);
  return added;
}

// ---------- Vraies jaquettes (SteamGridDB) ----------
const SGDB = 'https://www.steamgriddb.com/api/v2';
// clé partagée par toutes les consoles ; une clé saisie dans Paramètres › Clés et services passe avant
const SGDB_KEY = '35399c60edb44a6c1ad93b74b2deb12a';
const sgdbKey = () => library.settings?.sgdbKey || SGDB_KEY;

async function sgdb(route) {
  const key = sgdbKey();
  if (!key) throw new Error('NO_KEY');
  const r = await fetch(SGDB + route, { headers: { Authorization: 'Bearer ' + key } });
  if (r.status === 401 || r.status === 403) throw new Error('Clé SteamGridDB refusée : vérifiez-la dans le menu');
  if (r.status === 404) return [];
  if (!r.ok) throw new Error('SteamGridDB : erreur ' + r.status);
  const j = await r.json();
  return j.success ? j.data : [];
}

// Noms à essayer, du plus précis au plus court
function searchTerms(g) {
  const base = (g.searchName || g.name).replace(/[™®©]/g, '').trim();
  const terms = [
    base,
    base.replace(/([a-z])([A-Z])/g, '$1 $2'), // "StarFox" → "Star Fox"
    base.replace(/\s*[-–:]?\s*(for )?Nintendo Switch( 2)?( Edition)?\s*$/i, ''),
    base.replace(/\s*[-–:(].*$/, ''),
  ];
  return [...new Set(terms.map((t) => t.trim()).filter((t) => t.length > 1))];
}

const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

// Fiches SteamGridDB qui correspondent au jeu, de la plus probable à la moins probable :
// nom identique d'abord, puis version la plus récente (remakes, portages Switch…)
async function sgdbCandidates(g, term) {
  const terms = term ? [term] : searchTerms(g);
  const found = new Map();
  for (const t of terms) {
    for (const r of await sgdb(`/search/autocomplete/${encodeURIComponent(t)}`)) {
      if (!found.has(r.id)) found.set(r.id, { id: r.id, name: r.name, release: r.release_date || 0 });
    }
  }
  // comparaison sans espaces ni ponctuation ("StarFox" = "Star Fox", "Zelda: Ocarina" = "Zelda Ocarina")
  const compact = (s) => norm(s).replace(/ /g, '');
  const sw2Suffix = /\s*[-–:(]?\s*(nintendo\s+)?switch\s*2\s*(edition)?\)?\s*$/i;
  const target = compact((terms[0] || g.name).replace(sw2Suffix, ''));
  const isSwitch2Title = g.titleId?.startsWith('04'); // 04… = jeu Switch 2, 01… = jeu Switch 1
  const nameScore = (c) => {
    const isSw2Entry = /switch\s*2/i.test(c.name);
    const n = compact(c.name.replace(sw2Suffix, ''));
    let s = n === target ? 3 : n.startsWith(target) || target.startsWith(n) ? 2 : n.includes(target) || target.includes(n) ? 1 : 0;
    // version Switch 2 de la fiche : favorisée pour un jeu Switch 2, écartée pour un jeu Switch 1
    if (s && isSw2Entry) s += isSwitch2Title ? 0.5 : -0.5;
    return s;
  };
  // jeu Switch 2 sans date connue : probablement une sortie récente
  const recent = (c) => c.release || (g.source === 'switch2' ? Date.now() / 1000 : 0);
  return [...found.values()]
    .sort((a, b) => nameScore(b) - nameScore(a) || recent(b) - recent(a))
    .slice(0, 12)
    .map((c) => ({ ...c, year: c.release ? new Date(c.release * 1000).getFullYear() : null }));
}

async function sgdbGameId(g) {
  if (g.sgdbId && g.sgdbLocked) return g.sgdbId; // fiche choisie à la main
  if (g.source === 'steam' && g.appId) {
    const d = await sgdb(`/games/steam/${g.appId}`).catch(() => null);
    if (d?.id) return (g.sgdbId = d.id);
  }
  const best = (await sgdbCandidates(g))[0];
  return best ? (g.sgdbId = best.id) : null;
}

async function sgdbArt(g, gameId) {
  const id = gameId || (await sgdbGameId(g));
  if (!id) return { covers: [], heroes: [] };
  const [covers, heroes] = await Promise.all([
    sgdb(`/grids/game/${id}?dimensions=600x900,660x930,342x482&types=static`),
    sgdb(`/heroes/game/${id}?types=static`),
  ]);
  const pick = (l) => l.filter((x) => !x.nsfw && !x.humor).map((x) => ({ url: x.url, thumb: x.thumb || x.url }));
  return { gameId: id, covers: pick(covers).slice(0, 24), heroes: pick(heroes).slice(0, 12) };
}

async function download(url, prefix) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('Téléchargement impossible : ' + r.status);
  fs.mkdirSync(COVERS_DIR(), { recursive: true });
  const ext = (path.extname(new URL(url).pathname) || '.jpg').toLowerCase();
  const dest = path.join(COVERS_DIR(), `${prefix}-${crypto.randomUUID()}${ext}`);
  fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
  return pathToFileURL(dest).href;
}

async function applyArt(g, coverUrl, heroUrl) {
  if (coverUrl) {
    g.cover = await download(coverUrl, 'cover');
    g.coverFrom = 'sgdb';
    delete g.fallback;
  }
  if (heroUrl) g.hero = await download(heroUrl, 'hero');
}

// Jeu qui n'a pas de vraie jaquette : aucune, ou seulement l'icône carrée tirée du fichier Switch
const needsArt = (g) => g.source !== 'steam' && (!g.cover || /\/(switch2|xbox)-[^/]+\.(jpe?g|png)$/i.test(g.cover));

// ---------- Lancement ----------
// Lance un exécutable et compte le temps de jeu jusqu'à sa fermeture
function trackProcess(g, exe, args) {
  const id = g.id;
  const [program, params] = isMac ? mac.command(exe, args) : [exe, args];
  const child = spawn(program, params, { cwd: path.dirname(exe), detached: true, stdio: 'ignore' });
  running.set(id, Date.now());
  send('game:status', { id, running: true });
  child.on('error', (e) => {
    stopLeaving?.();
    running.delete(id);
    send('game:status', { id, running: false, error: e.message });
  });
  child.on('exit', (code) => {
    const failed = isMac && code !== 0;
    stopLeaving?.(); // fermé avant d'avoir affiché une fenêtre
    const start = running.get(id);
    running.delete(id);
    if (start && !failed) g.playtime = (g.playtime || 0) + Math.round((Date.now() - start) / 1000);
    if (g.source === 'switch2') syncSwitch2Stats(); // l'émulateur a son propre compteur, plus précis
    saveLibrary(library);
    send('game:status', { id, running: false, playtime: g.playtime, ...(failed ? { error: 'macOS n’a pas pu ouvrir cette application.' } : {}) });
    if (win && win.isMinimized()) win.restore();
  });
  child.unref();
  return child;
}

// VisualBoyAdvance-M 2.2 ignore --fullscreen quand un jeu est passé en argument :
// on attend sa fenêtre puis on lui envoie Alt+Entrée (son raccourci plein écran)
function vbaFullscreen(pid) {
  const ps = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type 'using System; using System.Runtime.InteropServices; public class FgW { [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); }'
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 250
  $p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue
  if (-not $p) { exit }
  if ($p.MainWindowHandle -ne 0 -and $p.MainWindowTitle -match ' - ') {
    Start-Sleep -Milliseconds 500
    [void][FgW]::SetForegroundWindow($p.MainWindowHandle)
    Start-Sleep -Milliseconds 200
    [Windows.Forms.SendKeys]::SendWait('%{ENTER}')
    exit
  }
}`;
  spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

function openXboxStore(g) {
  if (!/^[a-z0-9]{12}$/i.test(g.productId || '')) throw new Error('Ce jeu Xbox pour Windows ne peut pas être lancé sur Mac. Consultez le catalogue Cloud.');
  return shell.openExternal('https://www.xbox.com/fr-FR/games/store/-/' + g.productId);
}
async function launchGame(id) {
  const g = library.games.find((x) => x.id === id);
  if (!g) throw new Error('Jeu introuvable');
  if (running.has(id)) throw new Error('Le jeu est déjà lancé');
  const userArgs = (g.args || '').match(/(?:[^\s"]+|"[^"]*")+/g)?.map((a) => a.replace(/"/g, '')) || [];

  if (g.source === 'switch2') {
    await switch2Ready();
    if (!fs.existsSync(emuPath())) throw new Error('Émulateur Switch 2 introuvable : ' + emuPath());
    if (!fs.existsSync(g.romPath)) throw new Error('Fichier du jeu introuvable : ' + g.romPath);
    const fsArg = library.settings?.switch2Fullscreen !== false ? ['-f'] : [];
    trackProcess(g, emuPath(), [...fsArg, ...userArgs, '-g', g.romPath]);
  } else if (EMU_OF[g.source] === 'gba' && gbaBuiltin() && gbaPlayer) {
    if (!fs.existsSync(g.romPath)) throw new Error('Fichier du jeu introuvable : ' + g.romPath);
    gbaPlayer.open(g, { fullscreen: library.settings?.retroFullscreen !== false });
  } else if (EMU_OF[g.source]) {
    const emu = EMU_OF[g.source];
    const builtinPs2 = emu === 'ps2' && ps2Builtin();
    if (builtinPs2 && !ps2Emu.installed() && ps2Emu.fromSystem()) { await ps2Emu.install(); }
    if (builtinPs2 && !ps2Emu.installed()) throw new Error('Installez d’abord l’émulateur PS2 intégré : Paramètres › Émulateurs');
    if (builtinPs2) ps2AutoBios();
    if (builtinPs2 && !ps2Emu.biosFiles().length) { try { await ps2FetchBios(); } catch (e) { console.error('BIOS PS2 :', e.message); } }
    if (builtinPs2 && !ps2Emu.biosFiles().length) throw new Error('Ajoutez le BIOS de votre PS2 : Paramètres › Émulateurs › BIOS PS2');
    if (!fs.existsSync(retroExe(emu))) throw new Error('Émulateur introuvable : ' + retroExe(emu));
    if (!fs.existsSync(g.romPath)) throw new Error('Fichier du jeu introuvable : ' + g.romPath);
    ensurePortable(emu);
    // langue choisie dans les Paramètres (au cas où l'émulateur l'aurait perdue)
    const fr = library.settings?.[emu === 'ps2' ? 'ps2Fr' : 'dolphinFr'];
    if (!isMac && fr !== undefined && emu !== 'gba' && !builtinPs2) { try { applyEmuLanguage(emu, fr); } catch {} }
    const full = library.settings?.retroFullscreen !== false;
    // PS2 intégré : configuration écrite par Game Launcher (manette, langue de Game Launcher, plein écran), sans interface
    if (builtinPs2) ps2Emu.prepare({ lang: library.settings?.lang || app.getLocale().slice(0, 2), fullscreen: full });
    const dolUser = emu === 'dolphin' && !isMac ? dolphinUser() : null;
    const child = trackProcess(g, retroExe(emu), [...userArgs, ...(dolUser?.own ? ['-u', dolUser.dir] : []), ...(builtinPs2 ? ps2Emu.args(full, g.romPath) : EMUS[emu].args(full, g.romPath))]);
    if (!isMac && full && emu === 'gba' && child.pid) vbaFullscreen(child.pid);
  } else if (g.source === 'xbox') {
    if (isMac) { await openXboxStore(g); return g; }
    spawn('explorer.exe', [g.launchUri], { detached: true, stdio: 'ignore' }).unref();
    trackByName(g);
  } else if (g.launchUri && g.source !== 'manual') {
    await shell.openExternal(g.launchUri);
  } else if (g.link) {
    if (await openGameLink(g) === 'account-list') return g;
  } else {
    if (!g.exePath || !fs.existsSync(g.exePath)) throw new Error("L'exécutable est introuvable : " + g.exePath);
    trackProcess(g, g.exePath, userArgs);
  }
  g.lastPlayed = Date.now();
  saveLibrary(library);
  leaveForGame();
  return g;
}

// Jeu ajouté par lien (Cloud xbox.com, jeu web, steam://, com.epicgames.launcher://…)
// linkOpen : 'auto' (lien Cloud xbox.com → fenêtre du lanceur, le reste → Windows), 'launcher', 'browser'
const LINK_OK = /^[a-z][a-z0-9+.-]+:\S+$/i; // toute adresse « protocole:… » (https:, steam:, uplay:…)
const LINK_BAD = /^(javascript|vbscript|data|file|about|blob):/i;
function openGameLink(g) {
  const url = String(g.link || '').trim();
  if (!LINK_OK.test(url) || LINK_BAD.test(url)) throw new Error('Lien non valide : ' + url);
  if (isMac && /^msxbox:/i.test(url)) return openXboxStore({ productId: new URL(url).searchParams.get('productId') });
  const web = /^https?:/i.test(url);
  if (isMac && (g.linkOpen || 'auto') === 'auto' && cloudMode() === 'launcher' &&
      /^https:\/\/play\.xbox\.com\/(?:[a-z]{2}-[a-z]{2}\/)?remoteplay(?:[/?#]|$)/i.test(url)) {
    send('consoles:account');
    return 'account-list';
  }
  const how = g.linkOpen || 'auto';
  const cloud = web && (cloudLinkFrom(url) || (isMac && /^https:\/\/play\.xbox\.com\//i.test(url)));
  if (how === 'auto' && cloud) {
    // lien Cloud xbox.com : suit le réglage « Ouvrir le Cloud Gaming dans » des Paramètres
    const mode = cloudMode();
    if (mode === 'xboxapp') return shell.openExternal(`msxbox://game/?productId=${url.match(/\/play\/launch\/[^/?#]+\/([A-Z0-9]{12})/i)[1].toUpperCase()}`);
    if (mode === 'launcher') return openCloudWindow({ id: g.id, name: g.name, cloudUrl: url });
    if (mode === 'app') return openCloudAppWindow({ id: g.id, name: g.name, cloudUrl: url });
    return shell.openExternal(url);
  }
  if (web && how === 'launcher') return openCloudWindow({ id: g.id, name: g.name, cloudUrl: url });
  return shell.openExternal(url);
}

// ---------- IPC ----------
ipcMain.handle('games:list', () => library.games);
ipcMain.handle('games:save', (_e, game) => {
  for (const k of ['cover', 'hero']) if (game[k] !== undefined) game[k] = importImage(game[k]);
  const i = library.games.findIndex((x) => x.id === game.id);
  if (i >= 0) library.games[i] = { ...library.games[i], ...game };
  else library.games.push({ id: crypto.randomUUID(), source: 'manual', favorite: false, playtime: 0, lastPlayed: null, addedAt: Date.now(), ...game });
  saveLibrary(library);
  return library.games;
});
ipcMain.handle('games:remove', (_e, id) => {
  const g = library.games.find((x) => x.id === id) || storeList().find((x) => x.id === id);
  if (g && g.appId) { // les jeux trouvés par scan de dossier ont un appId : ils ne reviennent pas au prochain scan
    library.settings = { ...library.settings, removed: [...removedSet().add(removedKey(g))] };
  }
  library.games = library.games.filter((x) => x.id !== id);
  saveLibrary(library);
  return library.games;
});
// Remet sur l'étagère tous les jeux retirés (ils seront retrouvés par le scan)
ipcMain.handle('games:restoreRemoved', async () => {
  library.settings = { ...library.settings, removed: [] };
  const steam = await scanSteam().catch(() => []);
  const xbox = await scanXbox().catch(() => []);
  const added = mergeScanned([...steam, ...scanEpic(), ...xbox, ...scanSwitch2(), ...scanRetro()]) + mergeScanned(await scanFolders());
  fillSwitch2Art();
  fillXboxArt();
  syncSwitch2Stats();
  saveLibrary(library);
  return { added, games: library.games };
});
// Dossiers de jeux à scanner : ajout (fenêtre de choix), retrait, liste
ipcMain.handle('folders:pick', async () => {
  return pickPath({ title: 'Choisir un dossier contenant des jeux', folder: true });
});
ipcMain.handle('folders:add', async (_e, dir) => {
  scanCancel = false;
  const found = await scanFolder(dir, sendScanProgress);
  const canceled = scanCancel;
  scanCancel = false; // ne doit pas bloquer les scans suivants (F5…)
  if (canceled) return { canceled: true };
  // le dossier n'est mémorisé qu'après un scan complet
  const list = library.settings?.scanFolders || [];
  if (!list.some((d) => d.toLowerCase() === dir.toLowerCase())) library.settings = { ...library.settings, scanFolders: [...list, dir] };
  const added = mergeScanned(found);
  saveLibrary(library);
  return { dir, found: found.length, added, games: library.games, settings: library.settings };
});
ipcMain.handle('folders:cancel', () => { scanCancel = true; });
ipcMain.handle('folders:remove', (_e, dir) => {
  library.settings = { ...library.settings, scanFolders: (library.settings?.scanFolders || []).filter((d) => d !== dir) };
  saveLibrary(library);
  return library.settings;
});
ipcMain.handle('folders:rescan', async () => {
  scanCancel = false;
  const found = await scanFolders(sendScanProgress);
  scanCancel = false;
  // annulé : on garde quand même les jeux déjà trouvés
  const added = mergeScanned(found);
  saveLibrary(library);
  return { added, games: library.games };
});
ipcMain.handle('games:launch', (_e, id) => launchGame(id));
ipcMain.handle('games:running', () => [...running.keys()]);
ipcMain.handle('games:icon', async (_e, exePath) => {
  try {
    return (await app.getFileIcon(exePath, { size: 'large' })).toDataURL();
  } catch {
    return null;
  }
});
ipcMain.handle('games:openFolder', (_e, id) => {
  const g = library.games.find((x) => x.id === id);
  const p = g?.installDir || g?.romPath || g?.exePath;
  if (!p) return;
  // Windows : explorateur de l'app (lecture seule), pas l'Explorateur de Windows
  if (!isMac) return send('files:open', { id: 0, title: g.name, browse: true, start: files.startDir(p) });
  if (g.installDir) return shell.openPath(g.installDir);
  shell.showItemInFolder(p);
});
ipcMain.handle('scan:all', async () => {
  const steam = await scanSteam().catch(() => []);
  const epic = scanEpic();
  pruneMissingSwitch2();
  const xbox = await scanXbox().catch(() => []);
  const added = mergeScanned([...steam, ...epic, ...xbox, ...scanSwitch2(), ...scanRetro()]) + mergeScanned(await scanFolders());
  fillSwitch2Art();
  fillXboxArt();
  syncSwitch2Stats();
  saveLibrary(library);
  return { added, games: library.games };
});
ipcMain.handle('art:candidates', async (_e, id, term) => {
  const g = library.games.find((x) => x.id === id);
  const list = await sgdbCandidates(g, term);
  // la fiche actuelle (choisie avant) en premier
  if (!term && g.sgdbId) list.sort((a, b) => (b.id === g.sgdbId) - (a.id === g.sgdbId));
  return list;
});
ipcMain.handle('art:options', async (_e, id, gameId) => {
  const g = library.games.find((x) => x.id === id);
  return sgdbArt(g, gameId);
});
ipcMain.handle('art:apply', async (_e, id, coverUrl, heroUrl, gameId) => {
  const g = library.games.find((x) => x.id === id);
  // autre fiche que la précédente : on change aussi l'image de fond
  const otherEntry = gameId && gameId !== g.sgdbId;
  await applyArt(g, coverUrl, otherEntry || !g.hero ? heroUrl : null);
  if (gameId) {
    g.sgdbId = gameId;
    g.sgdbLocked = true; // ce choix ne sera plus remplacé automatiquement
  }
  saveLibrary(library);
  return library.games;
});
// redo = true : refait aussi les jaquettes SteamGridDB choisies automatiquement (pas celles choisies à la main)
// quiet = true : recherche automatique en arrière-plan pour les nouveaux jeux
//   (sans messages de progression, et un jeu introuvable n'est plus recherché à chaque démarrage)
let artBusy = false;
ipcMain.handle('art:auto', async (e, redo, quiet) => {
  if (quiet && (artBusy || !sgdbKey())) return { updated: 0, failed: [], total: 0, games: library.games };
  const todo = library.games.filter((g) =>
    (needsArt(g) && !(quiet && g.artTried)) || (redo && g.coverFrom === 'sgdb' && !g.sgdbLocked));
  if (redo) for (const g of todo) if (g.coverFrom === 'sgdb') { delete g.sgdbId; g.hero = null; }
  const failed = [];
  let updated = 0;
  artBusy = true;
  try {
    for (const [i, g] of todo.entries()) {
      if (!quiet) e.sender.send('art:progress', { done: i, total: todo.length, name: g.name });
      try {
        const art = await sgdbArt(g);
        if (!art.covers.length) { failed.push(g.name); g.artTried = true; continue; }
        await applyArt(g, art.covers[0].url, !g.hero ? art.heroes[0]?.url : null);
        delete g.artTried;
        updated++;
        saveLibrary(library);
        if (quiet) e.sender.send('art:updated', library.games);
      } catch (err) {
        if (err.message === 'NO_KEY' || /refusée/.test(err.message)) {
          if (quiet) break;
          throw err;
        }
        failed.push(g.name);
        g.artTried = true;
      }
    }
  } finally {
    artBusy = false;
  }
  saveLibrary(library);
  return { updated, failed, total: todo.length, games: library.games };
});
ipcMain.handle('store:list', () => storeList());
ipcMain.handle('store:refresh', (_e, force) => refreshStore(force));
// Ajoute un jeu console depuis un lien du Store copié (xbox.com/…/games/store/<nom>/<ID>/…)
ipcMain.handle('console:addFromClipboard', async () => {
  const { clipboard } = require('electron');
  const text = String((await clipboard.readText()) || '').trim(); // asynchrone depuis Electron 45
  // lien Cloud Gaming (…/play/launch/…) : on l'ouvre directement dans la fenêtre Cloud du lanceur
  const cloud = cloudLinkFrom(text);
  if (cloud) { openCloudWindow(cloud); return { opened: cloud.name }; }
  const id = text.match(/\/store\/[^/]+\/([A-Z0-9]{12})\b/i)?.[1] || text.match(/^([A-Z0-9]{12})$/i)?.[1];
  if (!id) throw new Error("Copiez d'abord le lien du jeu sur xbox.com (page du Store)");
  const [g] = await consoleCatalog([id.toUpperCase()]);
  if (!g) throw new Error('Jeu introuvable sur le Microsoft Store');
  const ids = new Set(library.settings?.consoleIds || []);
  ids.add(g.productId);
  library.settings = { ...library.settings, consoleIds: [...ids], showConsole: true };
  // le jeu revient s'il avait été retiré
  library.settings.removed = (library.settings.removed || []).filter((k) => k.toLowerCase() !== `console:${g.appId}`.toLowerCase());
  const cat = library.catalog || {};
  const games = (cat.console?.games || []).filter((x) => x.appId !== g.appId);
  cat.console = { at: Date.now(), ids: [...new Set([...(cat.console?.ids || []), g.productId])].sort(), games: [...games, g] };
  library.catalog = cat;
  saveLibrary(library);
  return { name: g.name, appId: g.appId, catalog: storeList(), settings: library.settings };
});
ipcMain.handle('clipboard:text', async () => String((await require('electron').clipboard.readText()) || ''));
// Ouvre play.xbox.com (préversion) exprès, pour cliquer « Quitter l'aperçu » dans le menu du profil
ipcMain.handle('cloud:openPreview', () => openCloudWindow({ name: 'Xbox Cloud Gaming (aperçu)', cloudUrl: 'https://play.xbox.com/fr-FR', allowPreview: true }));
ipcMain.handle('console:open', (_e, appId, how) => {
  const g = storeGame('console', appId);
  if (!g) throw new Error('Jeu introuvable');
  return openConsole(g, how);
});
// Consoles Xbox du réseau local : celles déjà vues sont gardées en mémoire pour pouvoir les réveiller
const xboxLan = require('./xboxlan');
function rememberConsoles(found) {
  const known = new Map((library.settings?.xboxConsoles || []).map((c) => [c.liveId, c]));
  for (const c of found) known.set(c.liveId, { ...known.get(c.liveId), ...c });
  library.settings = { ...library.settings, xboxConsoles: [...known.values()] };
  saveLibrary(library);
}
ipcMain.handle('xboxlan:scan', async () => {
  const [found, mine] = await Promise.all([
    xboxLan.discover({ ips: isMac ? [] : (library.settings?.xboxConsoles || []).map((c) => c.ip).filter(Boolean) }),
    // le compte relié donne en plus le modèle et l'état ; sans lui, ou s'il tarde, le réseau local suffit
    xboxAccount.signedIn()
      ? Promise.race([xboxAccount.consoles(), new Promise((r) => setTimeout(r, 8000, []))]).catch((e) => { console.error('Consoles du compte :', e.message); return []; })
      : [],
  ]);
  const info = new Map(mine.map((c) => [c.liveId, c]));
  const on = new Set(found.map((c) => c.liveId));
  const all = [...mine.filter((c) => !on.has(c.liveId)).map(({ liveId, name, type }) => ({ liveId, name, type })),
    ...found.map((c) => (info.get(c.liveId)?.type ? { ...c, type: info.get(c.liveId).type } : c))];
  if (all.length) rememberConsoles(all);
  return (library.settings?.xboxConsoles || []).map((c) => ({ ...c, online: on.has(c.liveId), power: info.get(c.liveId)?.power, account: info.has(c.liveId), open: cloudWins.has(`rp:${c.liveId}`) }));
});
async function playMacConsole(name, liveId, embedded = false) {
  const rp = remotePlayPage(name, undefined, liveId);
  const direct = !embedded && xboxDirect();
  const local = direct && await require('./mac-console').localAvailable(xboxLan, liveId);
  const existing = cloudWins.get(rp.key)?.cw;
  if (existing) {
    if (existing.isMinimized()) existing.restore();
    existing.show();
    return existing.focus();
  }
  if (!direct) return openCloudWindow(rp, true);
  return openCloudWindow({ ...rp, name, direct: liveId, online: !local, localFirst: local });
}
ipcMain.handle('xboxlan:play', async (_e, liveId, site) => {
  const c = (library.settings?.xboxConsoles || []).find((x) => x.liveId === liveId);
  if (!c) throw new Error('Console inconnue : relancez la recherche');
  const open = cloudWins.get(`rp:${c.liveId}`)?.cw; // déjà ouverte : on y revient sans couper le stream
  if (open) {
    if (open.isMinimized()) open.restore();
    return open.focus();
  }
  if (isMac && site === 'internet') {
    if (!xboxAccount.signedIn()) throw new Error('Reliez le compte du lanceur pour jouer en direct.');
    return openCloudWindow({ ...remotePlayPage(c.name, undefined, liveId), name: c.name, direct: liveId, online: true });
  }
  if (isMac) return playMacConsole(c.name, liveId, site);
  // jamais le site sans l'avoir demandé : le lanceur propose d'abord de relier le compte
  if (!site && library.settings?.xboxDirect !== false && !xboxAccount.signedIn()) throw new Error('Reliez d’abord votre compte Microsoft');
  // répond aussitôt si elle est déjà allumée ; en connexion directe, Microsoft peut aussi la réveiller
  const direct = !site && xboxDirect();
  const up = c.ip || !direct ? await xboxLan.wake(c.liveId, { ip: c.ip, ms: direct ? 20000 : 45000 }) : null;
  if (!up && !direct) throw new Error(`« ${c.name} » ne répond pas : allumez-la, ou choisissez le mode « Veille » dans ses options d'alimentation`);
  if (up) rememberConsoles([up]);
  await openRemotePlay(up?.name || c.name, undefined, c.liveId, site);
});
// Connexion directe (sans le site) : compte Microsoft relié par un code, jeton gardé chiffré par Windows
const xboxStream = require('./xboxstream');
const ACCOUNT_FILE = () => path.join(app.getPath('userData'), 'xbox-account.bin');
let refreshToken; // undefined : pas encore lu
const xboxAccount = xboxStream.createAccount({ store: {
  get() {
    if (refreshToken !== undefined) return refreshToken;
    try { refreshToken = require('electron').safeStorage.decryptString(fs.readFileSync(ACCOUNT_FILE())); } catch { refreshToken = null; }
    return refreshToken;
  },
  set(token) {
    refreshToken = token;
    const { safeStorage } = require('electron');
    // sans chiffrement disponible, la connexion ne dure que jusqu'à la fermeture du lanceur
    if (token && safeStorage.isEncryptionAvailable()) fs.writeFileSync(ACCOUNT_FILE(), safeStorage.encryptString(token));
    else fs.rmSync(ACCOUNT_FILE(), { force: true });
  },
} });
const xboxDirect = () => library.settings?.xboxDirect !== false && xboxAccount.signedIn();
ipcMain.handle('xboxaccount:get', () => ({ signedIn: xboxAccount.signedIn(), direct: library.settings?.xboxDirect !== false }));
let loginCode = '', systemLogin, loginGeneration = 0, linkWin = null;
function endLogin() {
  loginGeneration++;
  loginCode = '';
  systemLogin?.stop();
  if (linkWin && !linkWin.isDestroyed()) linkWin.close();
}
// Mode console (Windows sans navigateur, ex. tiny11) : la page microsoft.com/link s'ouvre dans une fenêtre du lanceur,
// limitée aux sites de connexion Microsoft, avec une session à part qui ne garde rien
const LINK_HOSTS = /(^|\.)(microsoft\.com|live\.com|microsoftonline\.com|xbox\.com)$/i;
const linkAllowed = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && LINK_HOSTS.test(x.hostname); } catch { return false; } };
function openLinkWindow(url) {
  if (linkWin && !linkWin.isDestroyed()) { linkWin.loadURL(url); return linkWin.focus(); }
  linkWin = new BrowserWindow({
    parent: win || undefined, modal: !!win, width: 560, height: 720, autoHideMenuBar: true, backgroundColor: '#ffffff',
    title: 'Connexion Microsoft', webPreferences: { partition: 'mslink', sandbox: true, contextIsolation: true },
  });
  linkWin.setMenu(null);
  const wc = linkWin.webContents;
  wc.on('will-navigate', (e, u) => { if (!linkAllowed(u)) e.preventDefault(); });
  wc.on('will-redirect', (e, u) => { if (!linkAllowed(u)) e.preventDefault(); });
  wc.setWindowOpenHandler(({ url: u }) => { if (linkAllowed(u)) wc.loadURL(u); return { action: 'deny' }; });
  linkWin.on('closed', () => { linkWin = null; win?.focus(); });
  linkWin.loadURL(url);
}
app.on('before-quit', endLogin);
ipcMain.handle('xboxaccount:login', async () => {
  endLogin();
  const id = loginGeneration;
  const { code, url, done } = await xboxAccount.login();
  if (id !== loginGeneration) {
    done.catch(() => {});
    throw new Error('Annulé');
  }
  loginCode = code;
  const finish = (error) => {
    if (loginGeneration !== id) return;
    endLogin();
    if (error === 'Annulé') return;
    if (isMac) showLauncher();
    send('xboxaccount:done', error ? { error } : {});
    if (!error) updateConsoleCard();
  };
  done.then(() => finish(), e => finish(e.message));
  return { code, url };
});
ipcMain.handle('xboxaccount:page', (event, browser) => {
  if (event.sender !== win?.webContents || !loginCode) throw new Error('Demandez un nouveau code Microsoft.');
  const link = `https://www.microsoft.com/link?otc=${encodeURIComponent(loginCode)}`;
  if (!isMac) return consoleMode ? openLinkWindow(link) : shell.openExternal(link);
  systemLogin ||= require(app.isPackaged ? path.join(process.resourcesPath, 'login.node') : '../build/login.node');
  if (browser === 'safari') return systemLogin.safari(loginCode);
  systemLogin.start(loginCode);
});
// Profil et jeux récents du compte (page Paramètres › Compte)
async function xboxWeb(url) {
  const { authorization } = await xboxAccount.web();
  const r = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { Authorization: authorization, 'x-xbl-contract-version': '2', 'Accept-Language': i18n.locale(), Accept: 'application/json' } });
  if (!r.ok) throw new Error(`Xbox Live a refusé la demande (${r.status})`);
  return r.json();
}
const httpsImage = (u) => { const s = String(u || '').replace(/^http:/, 'https:'); return s.startsWith('https://') ? s : null; };
async function xboxProfile() {
  const p = (await xboxWeb('https://profile.xboxlive.com/users/me/profile/settings?settings=Gamertag,GameDisplayPicRaw,Gamerscore')).profileUsers?.[0];
  const v = Object.fromEntries((p?.settings || []).map((s) => [s.id, s.value]));
  return { gamertag: v.Gamertag || 'Joueur Xbox', pic: httpsImage(v.GameDisplayPicRaw), score: Number(v.Gamerscore) || 0 };
}
// Image du joueur : en 256 px si le service d'images l'accepte, sinon l'image telle quelle
async function avatarImage(url) {
  const sized = new URL(url); sized.searchParams.set('w', '256'); sized.searchParams.set('h', '256');
  let error = null;
  for (const u of [sized.href, url]) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(15000) });
      const type = (r.headers.get('content-type') || '').split(';')[0].trim();
      if (r.ok && /^image\/(png|jpeg)$/.test(type)) return { type, data: Buffer.from(await r.arrayBuffer()) };
      error = `HTTP ${r.status} ${type}`;
    } catch (e) { error = e.message; }
  }
  return { error };
}
// Couleur dominante de l'avatar (couleur de l'interface), gardée dans les réglages et recalculée si l'image change
async function avatarColor(pic) {
  const st = library.settings || {};
  if (pic && st.avatarPic === pic) return st.avatarColor || null;
  let color = null;
  if (pic) {
    const { data } = await avatarImage(pic);
    if (!data) return st.avatarColor || null; // hors ligne : la couleur précédente reste
    const img = require('electron').nativeImage.createFromBuffer(data);
    if (!img.isEmpty()) color = require('./avatarcolor').dominant(img.resize({ width: 64, height: 64 }).toBitmap());
  }
  library.settings = { ...library.settings, avatarPic: pic, avatarColor: color };
  saveLibrary(library);
  updateConsoleCard(); // le nouvel avatar aussi dans le choix du joueur de la console
  return color;
}
ipcMain.handle('xboxaccount:profile', async () => {
  const me = await xboxProfile();
  return { ...me, color: await avatarColor(me.pic) };
});
// Espace des disques où sont les jeux (et du disque de Windows), pour le panneau de la bibliothèque
ipcMain.handle('storage:get', async () => {
  const roots = new Set([isMac ? '/' : path.parse(process.env.SystemRoot || 'C:\\Windows').root.toUpperCase()]);
  if (!isMac) for (const g of library.games) {
    const root = path.parse(g.exePath || g.romPath || g.installDir || '').root.toUpperCase();
    if (/^[A-Z]:\\$/.test(root)) roots.add(root);
  }
  const late = new Promise((r) => setTimeout(r, 3000, null)); // disque réseau absent : on ne l'attend pas
  const stats = await Promise.all([...roots].map((r) => Promise.race([fs.promises.statfs(r).catch(() => null), late])));
  return stats.filter(Boolean).reduce((a, s) => ({ free: a.free + s.bavail * s.bsize, total: a.total + s.blocks * s.bsize }), { free: 0, total: 0 });
});
// Mode console : le compte Microsoft relié est montré dans le choix du joueur de la console. Celle-ci donne le fichier
// (--console-card=) ; on y écrit le gamertag et l'image du joueur, et on l'efface à la déconnexion.
const consoleCard = (process.argv.find((a) => a.startsWith('--console-card=')) || '').slice(15);
async function updateConsoleCard() {
  if (!consoleCard) return;
  try {
    if (!xboxAccount.signedIn()) return fs.rmSync(consoleCard, { force: true });
    const me = await xboxProfile();
    const img = me.pic ? await avatarImage(me.pic) : { error: 'pas d\'image dans le profil' };
    const pic = img.data ? `data:${img.type};base64,` + img.data.toString('base64') : null, picError = img.error;
    fs.writeFileSync(consoleCard, JSON.stringify({ gamertag: me.gamertag, pic, ...(pic ? {} : { picError }) }));
  } catch (e) { console.error('Carte de la console :', e.message); } // hors ligne : la carte précédente reste
}
ipcMain.handle('xboxaccount:recent', async () => {
  const { xuid } = await xboxAccount.web();
  const { titles = [] } = await xboxWeb(`https://titlehub.xboxlive.com/users/xuid(${xuid})/titles/titlehistory/decoration/achievement,image`);
  return titles.filter((t) => t.type !== 'Application').map((t) => {
    const a = t.achievement || {};
    return {
      name: String(t.name || ''), img: httpsImage(t.displayImage), at: Date.parse(t.titleHistory?.lastTimePlayed) || 0, devices: t.devices || [],
      earned: Number(a.currentAchievements) || 0, total: Number(a.totalAchievements) || 0, percent: Math.min(100, Math.max(0, Math.round(Number(a.progressPercentage) || 0))),
    };
  }).filter((t) => t.name && t.at).sort((a, b) => b.at - a.at).slice(0, 100);
});
const XBOX_PAGES = {
  profile: 'https://www.xbox.com/fr-FR/play/user', redeem: 'https://redeem.microsoft.com', gamertag: 'https://account.xbox.com/fr-FR/changegamertag',
  privacy: 'https://account.xbox.com/fr-FR/settings', subscriptions: 'https://account.microsoft.com/services',
};
ipcMain.handle('xboxaccount:open', async (_e, page, tag) => {
  if (!Object.hasOwn(XBOX_PAGES, page)) throw new Error('Page inconnue');
  return shell.openExternal(XBOX_PAGES[page] + (page === 'profile' ? `/${encodeURIComponent(String(tag || ''))}` : ''));
});
ipcMain.handle('xboxaccount:cancel', () => { endLogin(); xboxAccount.cancelLogin(); });
ipcMain.handle('xboxaccount:logout', () => { endLogin(); xboxAccount.signOut(); updateConsoleCard(); });

const closingStreams = new Set(); // sessions en cours de libération : l'application les attend avant de quitter
function closeStream(entry) {
  const s = entry?.session;
  if (!s) return;
  entry.session = null;
  const p = s.close().finally(() => closingStreams.delete(p));
  entry.release = p;
  closingStreams.add(p);
}
app.on('will-quit', (e) => {
  if (!closingStreams.size) return;
  e.preventDefault();
  Promise.race([Promise.all(closingStreams), new Promise((r) => setTimeout(r, 3000))]).then(() => { closingStreams.clear(); app.quit(); });
});
// seule la page de stream du lanceur peut appeler ces fonctions, et seulement pour sa propre console
const streamOf = (e) => {
  const entry = cloudOf(e.sender);
  if (!entry?.g.direct) throw new Error('Fenêtre inconnue');
  return entry;
};
const sessionOf = (e) => {
  const { session } = streamOf(e);
  if (!session) throw new Error('Session terminée');
  return session;
};
ipcMain.handle('stream:open', async (e) => {
  const entry = streamOf(e);
  closeStream(entry); // page rechargée
  await Promise.all(closingStreams);
  if (e.sender.isDestroyed() || entry.switching) return;
  const target = entry.g.cloudProduct ? { productId: entry.g.cloudProduct } : { liveId: entry.g.direct };
  entry.session = xboxStream.createSession({ account: xboxAccount, ...target, online: entry.online === true });
  await entry.session.open((step) => { if (!e.sender.isDestroyed()) e.sender.send('stream:step', step); });
});
ipcMain.on('stream:pad', (e, state) => {
  const entry = cloudOf(e.sender);
  if (!entry?.g.direct || !['idle','pressed','missing','paused'].includes(state)) return;
  entry.pad = state;
  entry.updateBar?.();
});
ipcMain.on('stream:connected', e => {
  const entry = cloudOf(e.sender);
  if (entry?.session && entry.g.cloudProduct) entry.playingAt ||= Date.now();
});
ipcMain.handle('stream:offer', (e, sdp) => sessionOf(e).offer(String(sdp)));
ipcMain.handle('stream:ice', (e, candidates) => sessionOf(e).ice(candidates));
ipcMain.handle('stream:close', (e) => closeStream(streamOf(e)));
ipcMain.handle('stream:retry', async (e, online) => {
  const entry = streamOf(e);
  if (entry.g.cloudProduct || entry.restarting) return;
  entry.restarting = true;
  try {
    closeStream(entry);
    await Promise.all(closingStreams);
    if (entry.cw.isDestroyed()) return;
    entry.online = online === true;
    await entry.cw.loadFile(path.join(__dirname, 'renderer', 'stream.html'), {
      query: { mode: entry.online ? 'online' : 'home' },
    });
  } finally { entry.restarting = false; }
});
ipcMain.handle('stream:web', async (e) => {
  const entry = streamOf(e);
  const { cw, g, online } = entry;
  if (!g.cloudProduct) {
    if (!isMac || (!online && !g.localFirst) || !/^[a-f0-9]{16}$/i.test(g.direct)) throw new Error('Console indisponible');
    if (entry.switching) return;
    entry.switching = true;
    closeStream(entry);
    if (entry.release) await Promise.race([entry.release, new Promise(resolve => setTimeout(resolve, 3000))]);
    if (cw.isDestroyed()) return;
    // Le contenu distant doit utiliser sa propre partition et son propre preload.
    const rp = remotePlayPage(g.name, g.id, g.direct);
    cw.once('closed', () => openCloudWindow(rp, true));
    cw.close();
    return;
  }
  cw.once('closed', () => {
    const { direct, key, cloudProduct, ...webGame } = g;
    openCloudWindow(webGame, true);
  });
  cw.close();
});
// La liste distante utilise le compte du lanceur, sans découverte réseau ni cookies du site.
ipcMain.handle('xboxaccount:consoles', async () => {
  if (!xboxAccount.signedIn()) throw new Error('Reliez votre compte Microsoft.');
  return xboxAccount.consoles();
});
ipcMain.handle('xboxaccount:play', async (_event, liveId) => {
  if (!xboxAccount.signedIn()) throw new Error('Reliez votre compte Microsoft.');
  const consoleInfo = (await xboxAccount.consoles()).find(c => c.liveId === liveId);
  if (!consoleInfo) throw new Error('Cette console ne figure plus dans votre compte. Actualisez la liste.');
  const { name } = consoleInfo;
  if (isMac) return playMacConsole(name, liveId);
  const rp = remotePlayPage(name, undefined, liveId);
  const existing = cloudWins.get(rp.key);
  if (existing && !existing.g.direct) {
    throw new Error('Fermez la fenêtre du site Xbox de cette console avant de lancer la connexion directe.');
  }
  return openCloudWindow({ ...rp, direct: liveId, name, online: true });
});
ipcMain.handle('xboxlan:list', () => openRemotePlay('Mes consoles'));
ipcMain.handle('xboxlan:forget', (_e, liveId) => {
  library.settings = { ...library.settings, xboxConsoles: (library.settings?.xboxConsoles || []).filter((c) => c.liveId !== liveId) };
  saveLibrary(library);
});
// Fond de l'accueil
const { protocol } = require('electron');
protocol.registerSchemesAsPrivileged([
  { scheme: 'wall', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  // lecteur GBA intégré (gba.js) : page isolée (threads de mGBA), ses workers et son WebAssembly
  { scheme: 'gbaplay', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);
// fonds Wallpaper Engine copiés sur la console (C:\Console\wallpapers, à côté du dossier de Game Launcher)
const wallpaper = require('./wallpaper')({ settings: () => library.settings || {}, steamLibs,
  extraRoots: () => (process.platform === 'win32' ? [path.resolve(path.dirname(process.execPath), '..', 'wallpapers')] : []) });
function useWallpaper(w) {
  library.settings = { ...library.settings, wallpaper: w };
  saveLibrary(library);
  return library.settings;
}
ipcMain.handle('wall:get', () => wallpaper.current());
// console : image du fond et couleur, montrées pendant l'ouverture de session de ce compte
const consoleLook = consoleCard ? require('./consolelook')({ card: consoleCard, BrowserWindow, wallpaper, settings: () => library.settings || {} }) : null;
ipcMain.handle('console:look', (_e, hero) => { consoleLook?.(typeof hero === 'string' ? hero : null); });
ipcMain.handle('wall:engine', () => wallpaper.engine());
ipcMain.handle('wall:use', (_e, file) => useWallpaper(wallpaper.fromEngine(file)));
ipcMain.handle('wall:clear', () => useWallpaper(null));
ipcMain.handle('wall:pick', async (_e, type) => {
  if (!Object.hasOwn(wallpaper.TYPES, type)) throw new Error('Type de fond inconnu');
  const { title, name, extensions } = wallpaper.TYPES[type];
  const file = await pickPath({ title, filters: [{ name, extensions }] });
  return file ? useWallpaper(wallpaper.fromFile(type, file)) : null;
});
// Fiche du jeu (avant de le lancer)
const details = require('./gamedetails')({
  cacheFile: () => path.join(app.getPath('userData'), 'details.json'),
  steam: async () => {
    const dir = await steamRoot();
    return { dir, key: library.settings?.steamApiKey, id: library.settings?.steamId || steamUserId(dir) };
  },
  xbox: () => (xboxAccount.signedIn() ? xboxAccount : null),
  captureDirs: () => [path.join(app.getPath('pictures'), 'Game Launcher'), path.join(app.getPath('videos'), 'Captures')],
});
function detailsGame(id) {
  const g = library.games.find((x) => x.id === id) || storeList().find((x) => x.id === id);
  if (!g) throw new Error('Jeu introuvable');
  return g.source === 'xbox' && !g.productId ? { ...g, productId: storeGame('xbox', g.appId)?.productId } : g;
}
ipcMain.handle('details:info', (_e, id) => details.info(detailsGame(id)));
ipcMain.handle('details:achievements', (_e, id) => details.achievements(detailsGame(id)));
ipcMain.handle('details:captures', (_e, id) => details.captures(detailsGame(id)));
ipcMain.handle('details:page', async (_e, id) => {
  const page = (await details.info(detailsGame(id)))?.page;
  if (page) shell.openExternal(page);
});
// Récap de l'année : historique, genres et dates de sortie des jeux lancés
ipcMain.handle('recap:get', async (_e, wanted) => {
  const games = playable(), years = history.years(), now = new Date().getFullYear();
  const y = Number.isInteger(wanted) ? wanted : years.includes(now) ? now : years.at(-1) || now;
  const d = history.year(y, games);
  // catalogues lents ou hors ligne : le récap s'ouvre quand même, avec ce qui a répondu à temps
  const queue = d.games.slice(0, 60).map((x) => games.find((g) => g.id === x.id)), infos = [];
  const worker = async () => {
    for (let g; (g = queue.shift());) {
      const i = await details.info(detailsGame(g.id)).catch(() => null);
      if (i) infos.push({ id: g.id, year: i.year, genres: i.genres || [] });
    }
  };
  await Promise.race([Promise.all(Array.from({ length: 6 }, worker)), new Promise((ok) => setTimeout(ok, 8000))]);
  queue.length = 0;
  const known = infos.filter((i) => i.genres.length), n = {};
  for (const i of known) for (const g of i.genres) n[g] = (n[g] || 0) + 1;
  return {
    ...d, years,
    genres: Object.entries(n).map(([name, c]) => ({ name, n: c })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)),
    genreGames: known.length,
    // « le plus vieux » n'est vrai que si la date de tous les jeux est connue
    oldest: d.games.length && infos.filter((i) => i.year && i.year <= y).length === d.games.length
      ? infos.map(({ id, year }) => ({ id, year })).sort((a, b) => a.year - b.year)[0] : null,
  };
});
ipcMain.handle('recap:save', async (e, rect, year) => {
  const box = Object.fromEntries(['x', 'y', 'width', 'height'].map((k) => [k, Math.round(Number(rect?.[k]) || 0)]));
  const img = await e.sender.capturePage(box);
  if (img.isEmpty()) throw new Error('L’image n’a pas pu être créée');
  const dir = path.join(app.getPath('pictures'), 'Game Launcher');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `Récap ${Number(year)}.png`);
  fs.writeFileSync(file, img.toPNG());
  return file;
});
ipcMain.handle('store:install', (_e, source, appId) => {
  const g = storeGame(source, appId);
  if (!g) throw new Error('Jeu introuvable dans le catalogue');
  return installGame(g);
});
// Configuration des touches des émulateurs
const controls = require('./controls')({ retroExe, switchExe: emuPath, ensurePortable });
ipcMain.handle('controls:list', () => controls.list());
ipcMain.handle('controls:get', (_e, id) => controls.get(id));
ipcMain.handle('controls:set', (_e, id, action, bind, kind) => controls.set(id, action, bind, kind));
ipcMain.handle('controls:reset', (_e, id) => controls.reset(id));

// ---------- Langue des émulateurs ----------
const INI = require('./controls').ini;
const isRunning = (exe) => {
  try {
    const n = path.basename(exe).toLowerCase();
    return require('child_process').execFileSync('tasklist', ['/FI', `IMAGENAME eq ${n}`, '/NH'], { windowsHide: true }).toString().toLowerCase().includes(n);
  } catch { return false; }
};
function iniSet(file, sec, key, val) {
  if (!fs.existsSync(file)) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, ''); }
  const ini = INI.readIni(file);
  if (INI.getValues(ini, sec, key)[0] === String(val)) return;
  INI.setValues(ini, sec, key, [String(val)], ' = ');
  INI.writeIni(ini);
}
// Langue de la Wii émulée : entrée « IPL.LNG » (1 octet) du fichier SYSCONF de la NAND (0 japonais, 1 anglais, 3 français)
function setWiiLanguage(lng) {
  const f = path.join(dolphinUser().dir, 'Wii', 'shared2', 'sys', 'SYSCONF');
  if (!fs.existsSync(f)) return;
  const b = fs.readFileSync(f);
  const i = b.indexOf('IPL.LNG');
  if (i < 1 || b[i - 1] !== 0x66 || b[i + 7] === lng) return; // en-tête : type octet (3 << 5) | longueur du nom - 1
  b[i + 7] = lng;
  fs.writeFileSync(f, b);
}
function applyEmuLanguage(emu, fr) {
  if (isMac) throw new Error('Réglez la langue dans l’émulateur.');
  if (emu === 'dolphin') {
    if (!fs.existsSync(retroExe('dolphin'))) return;
    ensurePortable('dolphin');
    if (isRunning(retroExe('dolphin'))) throw new Error('Fermez Dolphin pour changer sa langue.');
    const ini = path.join(dolphinUser().dir, 'Config', 'Dolphin.ini');
    iniSet(ini, 'Interface', 'LanguageCode', fr ? 'fr' : '');
    iniSet(ini, 'Core', 'SelectedLanguage', fr ? 2 : 0); // GameCube : 0 anglais, 2 français
    setWiiLanguage(fr ? 3 : 1);
  } else if (emu === 'ps2') {
    if (!fs.existsSync(retroExe('ps2'))) return;
    ensurePortable('ps2');
    if (isRunning(retroExe('ps2'))) throw new Error('Fermez PCSX2 pour changer sa langue.');
    iniSet(path.join(path.dirname(retroExe('ps2')), 'inis', 'PCSX2.ini'), 'UI', 'Language', fr ? 'fr-FR' : 'system');
  }
}
// état réel des fichiers, tant que l'utilisateur n'a rien choisi dans les Paramètres
function detectedLangs() {
  if (isMac) return {};
  const read = (f, sec, key) => { try { return INI.getValues(INI.readIni(f), sec, key)[0]; } catch { return undefined; } };
  return {
    dolphinFr: read(path.join(dolphinUser().dir, 'Config', 'Dolphin.ini'), 'Interface', 'LanguageCode') === 'fr',
    ps2Fr: read(path.join(path.dirname(retroExe('ps2')), 'inis', 'PCSX2.ini'), 'UI', 'Language') === 'fr-FR',
  };
}
ipcMain.handle('emuLang:set',(_e, emu, fr) => {
  applyEmuLanguage(emu, fr);
  library.settings = { ...library.settings, [emu === 'ps2' ? 'ps2Fr' : 'dolphinFr']: fr };
  saveLibrary(library);
  return library.settings;
});
// ---------- émulateur PS2 intégré (ps2.js) ----------
const ps2Busy = () => [...running.keys()].some((id) => EMU_OF[library.games.find((g) => g.id === id)?.source] === 'ps2');
// BIOS cherché aussi à côté d'un PCSX2 déjà présent (choisi dans les Paramètres ou dossier habituel)
const ps2AutoBios = () => ps2Emu.autoBios(isMac ? [] : [path.join(path.dirname(ps2External()), 'bios')]);
ipcMain.handle('ps2emu:state', () => { ps2AutoBios(); return { ...ps2Emu.state(), biosUrl: library.settings?.ps2BiosUrl || '', biosFetching: !!ps2BiosJob }; });
// BIOS PS2 téléchargé depuis le lien réglé sur cette console (dossier Google Drive de l'utilisateur, partagé par lien).
// Le lien n'est que dans les réglages de la console (ou perso\ps2-bios-url.txt des ISO du propriétaire), jamais dans le code.
let ps2BiosJob = null;
function ps2BiosUrl() {
  if (library.settings?.ps2BiosUrl) return library.settings.ps2BiosUrl;
  try { return fs.readFileSync('C:\\Console\\emulators\\ps2-bios-url.txt', 'utf8').trim(); } catch { return ''; }
}
function ps2FetchBios({ force } = {}) {
  if (ps2BiosJob) return ps2BiosJob;
  const id = shopDrive.folderId(ps2BiosUrl());
  if (!id || isMac || !ps2Emu.installed() || (!force && ps2Emu.biosFiles().length)) return Promise.resolve(0);
  ps2BiosJob = (async () => {
    const found = [];
    const walk = async (fid, depth) => {
      for (const f of await shopDrive.driveList(fid)) {
        if (f.folder && depth < 2) await walk(f.id, depth + 1);
        else if (!f.folder && /\.(bin|rom\d?|erom|mec|nvm)$/i.test(f.name)) found.push(f);
      }
    };
    await walk(id, 0);
    if (!found.some((f) => /\.bin$/i.test(f.name))) throw new Error('Aucun BIOS PS2 (.bin) dans le dossier du lien');
    const tmp = path.join(app.getPath('userData'), 'emulators', `.bios-${Date.now()}`);
    fs.mkdirSync(tmp, { recursive: true });
    try {
      for (const f of found) {
        const r = await fetch(shopDrive.fileUrl(f.id), { signal: AbortSignal.timeout(120000) });
        if (!r.ok) throw new Error(`téléchargement du BIOS refusé (${r.status})`);
        fs.writeFileSync(path.join(tmp, path.basename(f.name)), Buffer.from(await r.arrayBuffer()));
      }
      return ps2Emu.importBios(tmp);
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  })().finally(() => { ps2BiosJob = null; });
  return ps2BiosJob;
}
ipcMain.handle('ps2emu:biosUrl', async (_e, url) => {
  url = String(url || '').trim();
  if (url && !shopDrive.folderId(url)) throw new Error('Lien de dossier Google Drive attendu (…/drive/folders/…)');
  library.settings = { ...library.settings, ps2BiosUrl: url };
  saveLibrary(library);
  const count = url ? await ps2FetchBios({ force: true }) : 0;
  return { count, state: { ...ps2Emu.state(), biosUrl: url } };
});
ipcMain.handle('ps2emu:install', async () => {
  if (ps2Busy()) throw new Error('Fermez d’abord le jeu PS2 en cours');
  const r = await ps2Emu.install({ adopt: ps2External() });
  mergeScanned(scanRetro());
  return r;
});
ipcMain.handle('ps2emu:set', (_e, key, value) => {
  if (ps2Busy()) throw new Error('Fermez d’abord le jeu PS2 en cours');
  return ps2Emu.setValue(key, value);
});
// BIOS de la console de l'utilisateur : un fichier .bin, ou un dossier qui en contient
ipcMain.handle('ps2emu:importBios', async (_e, folder) => {
  const src = await pickPath(folder ? { title: 'Dossier du BIOS de votre PS2', folder: true } : { title: 'BIOS de votre PS2 (fichier .bin)', filters: [{ name: 'BIOS PS2', extensions: ['bin'] }] });
  if (!src) return null;
  return { count: ps2Emu.importBios(src), state: ps2Emu.state() };
});
ipcMain.handle('ps2emu:setBios', (_e, name) => ps2Emu.setBios(name));
// réglages avancés : interface de PCSX2
ipcMain.handle('ps2emu:open', () => {
  if (!ps2Emu.installed()) throw new Error('Émulateur PS2 non installé');
  ps2Emu.prepare({ lang: library.settings?.lang || app.getLocale().slice(0, 2), fullscreen: false });
  spawn(ps2Emu.exe(), [], { cwd: ps2Emu.dir(), detached: true, stdio: 'ignore' }).unref();
});

// BIOS de la PS2 : c'est là que se choisit la langue des jeux PS2
ipcMain.handle('ps2:bios', () => {
  const exe = retroExe('ps2');
  if (!fs.existsSync(exe)) throw new Error('PCSX2 introuvable : ' + exe);
  if (isMac) return mac.open(exe);
  ensurePortable('ps2');
  spawn(exe, ['-bios'], { cwd: path.dirname(exe), detached: true, stdio: 'ignore' }).unref();
});

// Réglages de l'émulateur (base yuzu : user/config/qt-config.ini, et frizti.ini des builds Fritchii) modifiés depuis
// Game Launcher, sans ouvrir son interface. Valeurs : énumérations de src/common/settings_enums.h (Fritchii, branche nx2).
const EMU_SETTINGS = {
  resolution_setup: { section: 'Renderer', values: [3, 5, 6, 7, 8], frizti: true },   // 1x, 1,5x, 2x, 3x, 4x
  use_docked_mode: { section: 'System', values: [1, 0], frizti: true },              // TV (docked), portable
  use_vsync: { section: 'Renderer', values: [2, 1, 0], frizti: true },               // FIFO, Mailbox, immédiat
  language_index: { section: 'System', values: [2, 1, 5, 12, 13, 14, 3, 4, 0] },    // fr, en-US, es, en-GB, fr-CA, es-419, de, it, ja
};
const emuIni = () => path.join(emuUser(), 'config', 'qt-config.ini');
const emuFrizti = () => path.join(emuUser(), 'config', 'frizti.ini');
function iniGet(text, section, key) {
  const m = text.match(new RegExp(`^\\[${section}\\]\\r?\\n([\\s\\S]*?)(?=^\\[|(?![\\s\\S]))`, 'm'));
  const v = m?.[1].match(new RegExp(`^${key}=(.*)$`, 'm'));
  return v ? v[1].trim() : undefined;
}
function qtIniSet(text, section, key, value) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const re = new RegExp(`(^\\[${section}\\]\\r?\\n)([\\s\\S]*?)(?=^\\[|(?![\\s\\S]))`, 'm');
  const lines = [`${key}\\default=false`, `${key}=${value}`];
  if (!re.test(text)) return text.replace(/\s*$/, '') + `${eol}${eol}[${section}]${eol}${lines.join(eol)}${eol}`;
  return text.replace(re, (_all, head, body) => {
    let out = body;
    const def = new RegExp(`^${key}\\\\default=.*$`, 'm'), val = new RegExp(`^${key}=.*$`, 'm');
    out = def.test(out) ? out.replace(def, lines[0]) : lines[0] + eol + out;
    out = val.test(out) ? out.replace(val, lines[1]) : out.replace(lines[0], lines.join(eol));
    return head + out;
  });
}
function switch2Settings() {
  let ini = '';
  try { ini = fs.readFileSync(emuIni(), 'utf8'); } catch {}
  const values = {};
  for (const [k, d] of Object.entries(EMU_SETTINGS)) {
    const v = iniGet(ini, d.section, k);
    values[k] = v === undefined || v === '' ? null : Number(v);
  }
  const keys = path.join(emuUser(), 'keys', 'prod.keys');
  let firmware = false;
  try { firmware = fs.readdirSync(path.join(emuUser(), 'nand', 'system', 'Contents', 'registered')).length > 0; } catch {}
  const exe = emuPath();
  const name = fs.existsSync(path.join(path.dirname(exe), 'fritchii.exe')) ? 'Fritchii' : path.basename(exe, path.extname(exe));
  return { exists: fs.existsSync(exe), config: !!ini, name, values, choices: Object.fromEntries(Object.entries(EMU_SETTINGS).map(([k, d]) => [k, d.values])), keys: fs.existsSync(keys), firmware };
}
ipcMain.handle('switch2:settings', () => switch2Settings());
ipcMain.handle('switch2:set', (_e, key, value) => {
  const d = EMU_SETTINGS[key];
  if (!d || !d.values.includes(value)) throw new Error('Réglage inconnu');
  // l'émulateur réécrit sa configuration en se fermant : pas de modification pendant une partie
  if ([...running.keys()].some((id) => library.games.find((g) => g.id === id)?.source === 'switch2')) throw new Error('Fermez d’abord le jeu Switch 2 en cours');
  const ini = emuIni();
  if (!fs.existsSync(ini)) throw new Error('Configuration de l’émulateur introuvable : lancez-le une fois');
  fs.writeFileSync(ini, qtIniSet(fs.readFileSync(ini, 'utf8'), d.section, key, value));
  // les builds Fritchii gardent aussi leurs réglages dans frizti.ini : même valeur, pour qu'ils ne la remplacent pas
  if (d.frizti && fs.existsSync(emuFrizti())) {
    const f = fs.readFileSync(emuFrizti(), 'utf8');
    const re = new RegExp(`^global\\.${key}=.*$`, 'm');
    if (re.test(f)) fs.writeFileSync(emuFrizti(), f.replace(re, `global.${key}=${value}`));
  }
  return switch2Settings();
});
// clés de la console (prod.keys, extraites de sa propre console) copiées dans le dossier de l'émulateur
ipcMain.handle('switch2:keys', async () => {
  const file = await pickPath({ title: 'Choisir le fichier prod.keys', defaultPath: app.getPath('downloads'), filters: [{ name: 'Clés', extensions: ['keys'] }] });
  if (!file) return null;
  const dir = path.join(emuUser(), 'keys');
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(file, path.join(dir, 'prod.keys'));
  const title = path.join(path.dirname(file), 'title.keys');
  if (fs.existsSync(title)) fs.copyFileSync(title, path.join(dir, 'title.keys'));
  for (const g of library.games) if (g.source === 'switch2' && /\.nsp$/i.test(g.romPath || '')) delete g.metaV; // métadonnées des .nsp relisibles
  fillSwitch2Art();
  saveLibrary(library);
  send('art:updated', library.games);
  return switch2Settings();
});
ipcMain.handle('switch2:info',() => ({ path: emuPath(), exists: fs.existsSync(emuPath()) }));
ipcMain.handle('switch2:open', async () => {
  await switch2Ready();
  if (!fs.existsSync(emuPath())) throw new Error('Émulateur Switch 2 introuvable : ' + emuPath());
  if (isMac) return mac.open(emuPath());
  spawn(emuPath(), [], { cwd: path.dirname(emuPath()), detached: true, stdio: 'ignore' }).unref();
});
ipcMain.handle('mac:emulator', async (_e, id, choose) => {
  if (!isMac || !Object.hasOwn(EMUS, id)) throw new Error('Émulateur inconnu');
  if (!choose && fs.existsSync(retroExe(id))) { await mac.open(retroExe(id)); return null; }
  const r = await dialog.showOpenDialog(win, { title: 'Choisir un émulateur Mac', defaultPath: '/Applications', properties: ['openFile'], filters: mac.filters });
  if (r.canceled) return null;
  const file = r.filePaths[0];
  mac.command(file);
  library.settings.emus = { ...library.settings.emus, [id]: file };
  mergeScanned(scanRetro());
  if (!choose) await mac.open(file);
  return library.games;
});
ipcMain.handle('switch2:pick', async () => {
  const file = await pickPath({
    title: "Choisir l'émulateur Switch 2",
    defaultPath: path.dirname(emuPath()),
    filters: isMac ? mac.filters : [{ name: 'Exécutables', extensions: ['exe'] }],
  });
  if (!file) return null;
  const r = { filePaths: [file] };
  if (isMac) mac.command(file);
  library.settings = { ...library.settings, switch2Emu: file };
  const added = mergeScanned(scanSwitch2());
  fillSwitch2Art();
  syncSwitch2Stats();
  saveLibrary(library);
  return { path: r.filePaths[0], added, games: library.games };
});
ipcMain.handle('dialog:pickExe', async () => {
  return pickPath({
    title: isMac ? "Choisir une application Mac" : "Choisir l'exécutable du jeu",
    filters: isMac ? mac.filters : [{ name: 'Exécutables', extensions: ['exe', 'lnk', 'bat', 'url'] }],
  });
});
ipcMain.handle('dialog:pickImage', async () => {
  return pickPath({ title: 'Choisir une image', filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] }] });
});
ipcMain.handle('settings:get', () => ({ ...detectedLangs(), ...library.settings }));
// Langue choisie dans Paramètres › Lanceur. En mode console, la langue de Windows du profil suit
// (sans droits administrateur ; appliquée à la prochaine ouverture de session). Le clavier actuel est gardé.
const WIN_LANG = { fr: 'fr-FR', en: 'en-US', es: 'es-ES' };
ipcMain.handle('lang:set', async (_e, code) => {
  if (!WIN_LANG[code]) throw new Error('Langue inconnue');
  library.settings = { ...library.settings, lang: code };
  saveLibrary(library);
  i18n.set(code);
  if (!consoleMode || process.platform !== 'win32') return true;
  const tag = WIN_LANG[code];
  const ps = [
    `$c = '${tag}'`,
    '$l = Get-WinUserLanguageList',
    '$keys = @($l[0].InputMethodTips)',
    '$e = $l | Where-Object { $_.LanguageTag -eq $c } | Select-Object -First 1',
    'if ($e) { [void]$l.Remove($e) } else { $e = (New-WinUserLanguageList $c)[0] }',
    'if ($keys.Count) { $e.InputMethodTips.Clear(); foreach ($k in $keys) { $e.InputMethodTips.Add($k) } }',
    '$l.Insert(0, $e)',
    'Set-WinUserLanguageList $l -Force',
    'Set-WinUILanguageOverride -Language $c',
    'Set-Culture $c',
  ].join('; ');
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  await new Promise((resolve) => execFile(exe, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { windowsHide: true, timeout: 60000 }, (err, _o, se) => {
    if (err) console.error('Langue de Windows :', err.message, se);
    resolve();
  }));
  return true;
});
ipcMain.handle('settings:set', (_e, s) => {
  library.settings = { ...library.settings, ...s };
  saveLibrary(library);
  return library.settings;
});

// Plein écran : bascule la fenêtre et mémorise le choix pour le prochain démarrage
ipcMain.handle('window:toggleFullscreen', () => {
  const target = !win.isFullScreen();
  win.setFullScreen(target);
  return target;
});
ipcMain.handle('window:isFullscreen', () => win.isFullScreen());
// Mode console : Game Launcher est lancé par la console (Boot Selector) qui remplace le bureau de Windows.
// Le bouton plein écran devient le menu Alimentation ; l'action choisie est rendue à la console par le code de sortie.
const consoleMode = process.argv.includes('--console');
// --console --parametres : bureau de la console, seulement les paramètres (réglages de la console) dans une fenêtre,
// fermée avec eux ; sans mise à jour ni actions d'alimentation (le lanceur de la console n'est pas ouvert)
const settingsOnly = consoleMode && process.argv.includes('--parametres');
browser.setConsoleMode(consoleMode); // navigateur en plein écran sur la console, en fenêtre sur le bureau
// étape Wi-Fi de l'installation de la console (setup.ps1) : seulement la page Paramètres › Wi-Fi, devant tout, puis on quitte
const wifiSetup = process.argv.includes('--wifi-setup');
const CONSOLE_EXIT = { profiles: 3, reboot: 4, off: 5, desktop: 6, relog: 8, reset: 9 };
let consoleExit = 0;
// console : fenêtre du lanceur fermée seulement quand l'application quitte vraiment (menus, mise à jour, arrêt de Windows)
let closeAllowed = false;
app.on('before-quit', () => { closeAllowed = true; });
ipcMain.handle('console:mode', () => consoleMode);
ipcMain.handle('console:canReset', () => consoleMode && !settingsOnly && !!consoleCard && !/c-invite\.json$/i.test(consoleCard)); // pas l'invité
ipcMain.handle('console:settingsOnly', () => settingsOnly);
ipcMain.handle('console:power', (event, what) => {
  if (!consoleMode || settingsOnly || event.sender !== win?.webContents || !CONSOLE_EXIT[what]) return;
  consoleExit = CONSOLE_EXIT[what];
  app.quit();
});
// après les fermetures normales (flux en cours, connexion…), on sort avec le code de l'action
app.on('quit', () => { if (consoleExit) app.exit(consoleExit); });

// ---------- Navigateur par défaut (browser.js) et instance unique ----------
// Un lien web reçu au lancement ouvre seulement la fenêtre navigateur si le lanceur n'est pas déjà ouvert ; s'il
// l'est, le lien (ou un second lancement) lui est passé et ce processus s'arrête.
const startUrl = browser.urlFrom(process.argv);
// --navigateur : raccourci « Navigateur » du bureau, ouvre le navigateur de Game Launcher sur sa page d'accueil
const browserArg = process.argv.includes('--navigateur');
const browserOnly = ((!!startUrl && !cloudLinkFrom(startUrl)) || browserArg) && !consoleMode;
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else if (browserOnly || settingsOnly) app.releaseSingleInstanceLock(); // le lanceur pourra s'ouvrir normalement pendant ce temps
app.on('second-instance', (_e, argv) => {
  const url = browser.urlFrom(argv);
  const cloud = url && cloudLinkFrom(url);
  if (cloud && win && !win.isDestroyed()) return openCloudWindow(cloud);
  if (url) return browser.openBrowser(url);
  if (argv.includes('--navigateur')) return browser.openBrowser();
  if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
});
ipcMain.handle('browser:default', () => browser.openDefaultSettings());
ipcMain.handle('browser:open', (event) => { if (fromWin(event)) browser.openBrowser(); });
// menu de gauche du lanceur, repris dans le navigateur
ipcMain.on('browser:menu', (event, m) => {
  if (!fromWin(event) || !Array.isArray(m?.items)) return;
  browser.setMenu({ accent: /^#[0-9a-f]{6}$/i.test(m.accent || '') ? m.accent : null, items: m.items.slice(0, 40).map((x) => ({ id: String(x.id), icon: String(x.icon), label: String(x.label), sep: !!x.sep })) });
});
browser.setLauncher({
  full: () => !!win && !win.isDestroyed() && win.isFullScreen(),
  go: (id) => { showLauncher(); send('launcher:go', id); },
});
// page Applications (Netflix, TF1+…)
require('./apps').register({
  from: (e) => fromWin(e),
  settings: () => library.settings || {},
  save: (s) => { library.settings = { ...library.settings, ...s }; saveLibrary(library); },
  open: (url) => browser.openBrowser(url),
});
// Batterie présente ? (le niveau vient de navigator.getBattery, qui ne distingue pas un PC fixe d'un portable chargé)
ipcMain.handle('sys:hasBattery', () => new Promise((res) => {
  if (process.platform === 'darwin') return execFile('pmset', ['-g', 'batt'], (e, out) => res(!e && /InternalBattery/.test(out)));
  execFile('powershell', ['-NoProfile', '-Command', '@(Get-CimInstance Win32_Battery).Count'], { windowsHide: true }, (e, out) => res(!e && parseInt(out, 10) > 0));
}));

// ---------- Fenêtre ----------
function createWindow() {
  // paramètres seuls (bureau de la console) : fenêtre à la taille de l'écran, plus petite que lui (pas prise pour un
  // plein écran, qui cache la barre des tâches de la console)
  const wa = require('electron').screen.getPrimaryDisplay().workAreaSize;
  const size = settingsOnly ? { width: Math.min(1280, Math.round(wa.width * 0.85)), height: Math.min(860, Math.round(wa.height * 0.85)), minWidth: 640, minHeight: 480 }
    : { width: 1280, height: 800, minWidth: 960, minHeight: 600 };
  win = new BrowserWindow({
    icon: path.join(__dirname, 'renderer', 'icons', 'app.png'),
    ...size,
    center: true,
    backgroundColor: '#0b0d12',
    titleBarStyle: 'hidden',
    titleBarOverlay: isMac ? false : { color: '#00000000', symbolColor: '#e6e8ee', height: 40 },
    show: false,
    // créée directement en plein écran (console, ou réglage plein écran) : pas de petite fenêtre qui s'ouvre
    // puis s'agrandit au démarrage
    fullscreen: !isMac && !settingsOnly && (consoleMode || wifiSetup || !!library.settings?.fullscreen),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  if (isMac) {
    win.webContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || !input.meta || input.alt || input.shift || input.control) return;
      if (input.key.toLowerCase() === 'r') {
        event.preventDefault();
        if (!input.isAutoRepeat) send('mac:refresh');
      }
    });
  }
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => {
    if (wifiSetup) win.setAlwaysOnTop(true, 'screen-saver'); // devant l'écran d'installation de la console
    win.show();
    if (library.settings?.fullscreen && !settingsOnly) win.setFullScreen(true);
    if (win.isFullScreen()) send('window:fullscreen', true); // déjà plein écran à la création : pas d'évènement
  });
  const onFs = (on) => {
    library.settings = { ...library.settings, fullscreen: on };
    saveLibrary(library);
    send('window:fullscreen', on);
  };
  // console : Alt+F4 ne ferme pas le lanceur (c'est l'écran du système) ; on en sort seulement par ses menus
  // (Profils, Redémarrer, Éteindre, Bureau), une mise à jour ou l'arrêt de Windows
  if (consoleMode && !wifiSetup && !settingsOnly) {
    win.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.alt && input.key === 'F4') event.preventDefault();
    });
    win.on('session-end', () => { closeAllowed = true; });
  }
  // fermer le lanceur ferme aussi les jeux en streaming et leurs petites fenêtres (connexion…)
  win.on('close', (e) => {
    if (consoleMode && !wifiSetup && !settingsOnly && !closeAllowed) { e.preventDefault(); return; }
    for (const [key, { cw }] of cloudWins) if (!cw.isDestroyed()) rememberStream(key, cw);
    if (cloudWins.size) saveLibrary(library);
  });
  win.on('closed', () => { for (const w of BrowserWindow.getAllWindows()) w.destroy(); });
  win.on('enter-full-screen', () => onFs(true));
  win.on('leave-full-screen', () => onFs(false));
  // Les liens externes s'ouvrent dans le navigateur
  // liens web : navigateur de Game Launcher ; autres liens (steam:, ms-settings:…) : Windows
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (browser.isWeb(url)) browser.openBrowser(url); else shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.on('activate', () => {
  if (isMac && win && !win.isDestroyed() && !BrowserWindow.getAllWindows().some(w => w.isVisible() && !w.isMinimized())) showLauncher();
});
app.whenReady().then(() => {
  if (!gotLock) return;
  browser.registerBrowser();
  if (browserOnly) return browser.openBrowser(startUrl || undefined);
  if (browserArg) setTimeout(() => browser.openBrowser(), 1500); // console : lanceur puis navigateur devant
  library = loadLibrary();
  i18n.set(library.settings.lang || app.getLocale().slice(0, 2));
  protocol.handle('wall', wallpaper.handle);
  gbaPlayer = require('./gba')({ app, ipcMain, BrowserWindow, protocol, getLibrary: () => library, saveLibrary, send, running,
    onEnded: () => { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.focus(); } } });
  if (wifiSetup) return createWindow(); // ni recherche de jeux, ni mise à jour : seulement le Wi-Fi
  // émulateur PS2 intégré : copié pour ce profil depuis celui installé avec le système (C:\Console\emulators)
  if (ps2Builtin() && !ps2Emu.installed() && ps2Emu.fromSystem()) {
    ps2Emu.install().then(() => mergeScanned(scanRetro())).catch((e) => console.error('PCSX2 de la console :', e.message))
      .then(() => ps2FetchBios()).catch((e) => console.error('BIOS PS2 :', e.message));
  } else if (ps2Builtin()) ps2FetchBios().catch((e) => console.error('BIOS PS2 :', e.message));
  // les jeux Switch 2 sont ajoutés automatiquement à chaque démarrage
  try {
    pruneMissingSwitch2();
    mergeScanned(scanSwitch2());
    fillSwitch2Art();
    syncSwitch2Stats();
    saveLibrary(library);
  } catch (e) {
    console.error('Switch 2 :', e);
  }
  createWindow();
  if (settingsOnly) return;
  checkUpdates();
  shop.register(() => require('electron').net.isOnline()); // liste des appareils du serveur
  updateConsoleCard(); // gamertag ou image du joueur changés depuis la dernière fois
  // lien Cloud Gaming passé en argument : ouvert dans la fenêtre Cloud une fois le lanceur affiché
  const link = process.argv.map(cloudLinkFrom).find(Boolean);
  if (link) win.webContents.once('did-finish-load', () => openCloudWindow(link));
});
app.on('window-all-closed', () => app.quit());

// ----- Mises à jour automatiques : Releases GitHub, pour les copies installées avec l'installateur -----
// (la copie de la console est déployée à part : pas de mise à jour automatique en mode console)
// Mises à jour (updater.js) : état envoyé à la page Paramètres › Lanceur, annonce par un message
const updater = require('./updater');
function checkUpdates() {
  const say = (m) => { if (win && !win.isDestroyed()) win.webContents.send('update:status', m); };
  let last = '';
  updater.init({
    consoleMode,
    onState: (s) => {
      if (win && !win.isDestroyed()) win.webContents.send('update:state', s);
      const key = s.status + s.version;
      if (key === last) return;
      last = key;
      if (s.status === 'ready' && !consoleMode) say(`Mise à jour ${s.version} prête : elle s'installera à la fermeture du lanceur (Paramètres › Lanceur pour l'installer maintenant)`);
      if (s.status === 'available' && consoleMode) say(`Game Launcher ${s.version} est disponible : Paramètres › Lanceur › Mise à jour`);
    },
  });
}
// manettes sans fil : Bluetooth de Windows (bluetooth.js)
const bluetooth = isMac ? null : require('./bluetooth');
const fromWin = (event) => event.sender === win?.webContents;
// Boutique (catalogue Google Drive) : téléchargement et installation des jeux
const shop = require('./shop')({ app, ipcMain, send, fromWin, getLibrary: () => library, saveLibrary, pickPath, drives: () => files.drives(), discInfo,
  // jaquette de la boutique par SteamGridDB (si la clé est réglée) : jeux PC et Switch, sans image dans le catalogue
  sgdbLookup: async (name, platform) => {
    if (!sgdbKey()) return null;
    const art = await sgdbArt({ name, source: platform === 'pc' ? 'manual' : platform });
    return { cover: art.covers[0]?.url, hero: art.heroes[0]?.url };
  },
  refreshShelf: () => send('art:updated', library.games) });
require('./bug')({ ipcMain, fromWin, serverCall: shop.serverCall }); // signaler un bug
require('./videos')({ app, ipcMain, send, fromWin, getLibrary: () => library, saveLibrary });
ipcMain.handle('bt:scan', (event) => (bluetooth && fromWin(event) ? bluetooth.scan() : { radio: 'unsupported', found: [], paired: [] }));
ipcMain.handle('bt:pair', (event, id) => (bluetooth && fromWin(event) ? bluetooth.pair(String(id)) : { ok: false }));
ipcMain.handle('bt:unpair', (event, id) => (bluetooth && fromWin(event) ? bluetooth.unpair(String(id)) : { ok: false }));
ipcMain.handle('bt:on', (event) => (bluetooth && fromWin(event) ? bluetooth.radioOn() : { ok: false }));
ipcMain.handle('bt:settings', (event) => fromWin(event) && shell.openExternal(isMac ? 'x-apple.systempreferences:com.apple.BluetoothSettings' : 'ms-settings:bluetooth'));
// Wi-Fi (wifi.js) : Paramètres › Wi-Fi et étape Wi-Fi de l'installation de la console
const wifi = isMac ? null : require('./wifi');
const noWifi = { adapter: false, radio: 'none', networks: [], connected: null, internet: 'none' };
ipcMain.handle('wifi:status', (event) => (wifi && fromWin(event) ? wifi.status() : noWifi));
ipcMain.handle('wifi:connect', (event, ssid, password, hidden) => (wifi && fromWin(event) ? wifi.connect(String(ssid), password == null ? null : String(password), !!hidden) : { ok: false }));
// caméra (QR code Wi-Fi) : accès donné par Windows à ce compte ; allow = l'autoriser
ipcMain.handle('wifi:camera', async (event, allow) => {
  if (!wifi || !fromWin(event)) return { ok: false };
  const { systemPreferences } = require('electron');
  if (allow) await wifi.allowCamera();
  return { ok: systemPreferences.getMediaAccessStatus('camera') !== 'denied' };
});
ipcMain.handle('wifi:disconnect', (event) => (wifi && fromWin(event) ? wifi.disconnect() : { ok: false }));
ipcMain.handle('wifi:forget', (event, ssid) => (wifi && fromWin(event) ? wifi.forget(String(ssid)) : { ok: false }));
ipcMain.handle('wifi:on', (event) => (wifi && fromWin(event) ? wifi.radioOn() : { ok: false }));
ipcMain.handle('wifi:location', (event, admin) => (wifi && fromWin(event) ? wifi.allowLocation(!!admin) : { machine: null }));
ipcMain.handle('wifi:setupMode', () => wifiSetup);
ipcMain.handle('wifi:setupDone', (event) => { if (wifiSetup && fromWin(event)) app.quit(); });// ---------- Explorateur de fichiers intégré (Windows) ----------
// Rien de Windows ne s'ouvre dans l'app : la page affiche son propre explorateur (renderer/files.js) et rend le choix.
// Mac : fenêtre du système (Finder), comme avant.
const pickWaits = new Map();
let pickSeq = 0;
function pickPath({ title, folder = false, filters = [], defaultPath } = {}) {
  if (isMac) {
    return dialog.showOpenDialog(win, { title, defaultPath, properties: [folder ? 'openDirectory' : 'openFile'], filters })
      .then((r) => (r.canceled ? null : r.filePaths[0] || null));
  }
  const id = ++pickSeq;
  const exts = filters.flatMap((f) => f.extensions || []).filter((e) => e !== '*').map((e) => e.toLowerCase());
  return new Promise((resolve) => {
    pickWaits.set(id, { resolve, folder, exts });
    send('files:open', { id, title, folder, exts, kind: filters[0]?.name || '', start: files.startDir(defaultPath) });
  });
}
ipcMain.handle('files:list', (event, dir) => {
  if (!fromWin(event)) return null;
  if (!dir) return { dir: null, drives: files.drives(), places: files.places(app) };
  return files.list(dir);
});
ipcMain.handle('files:done', (event, id, p) => {
  const w = fromWin(event) && pickWaits.get(id);
  if (!w) return false;
  if (p != null && !files.valid(p, w)) return false; // choix refusé : la fenêtre reste ouverte
  pickWaits.delete(id);
  w.resolve(p ?? null);
  return true;
});ipcMain.handle('update:get', () => updater.state);
ipcMain.handle('update:check', () => updater.check());
ipcMain.handle('update:download', () => updater.download());
ipcMain.handle('update:install', (event) => {
  if (event.sender !== win?.webContents) return false;
  return updater.install((code) => { consoleExit = code; app.quit(); });
});
