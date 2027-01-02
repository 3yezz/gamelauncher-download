// Boutique : catalogue de jeux à télécharger. Par défaut, il vient du serveur de la boutique (https://e-d.cloud/) :
// chaque installation de Game Launcher a son propre code (GL-XXXX-XXXX) que le propriétaire autorise sur le serveur ;
// le serveur donne alors le catalogue, puis pour chaque fichier un lien Google Drive temporaire (le téléchargement
// ne passe pas par lui). Sans serveur réglé : dossier Google Drive partagé ou fichier JSON (voir docs/boutique.md).
// Chaque jeu est une archive .zip ou .7z (ou des fichiers de jeu), téléchargée avec reprise, décompressée dans le
// dossier choisi à l'installation, puis ajoutée à l'étagère.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const MARK = '.game-launcher-shop.json';
// boutique par défaut (dossier Drive des jeux de Game Launcher) ; un autre lien se règle dans les Paramètres
const DEFAULT_SHOP = 'https://drive.google.com/drive/folders/1I_RWMqQ0Ii19mmfRYA063VMNk_R472iU';
// serveur de la boutique par défaut (accès par installation autorisée) ; vide dans les Paramètres = dossier Drive ci-dessus
const DEFAULT_SERVER = 'https://e-d.cloud/';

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

// ---------- dossier Google Drive partagé : la boutique se construit toute seule ----------
// Sous-dossiers par plateforme (PC, GBA, PS2, GameCube, Wii, Switch…). Dans chacun, un jeu = un fichier (archive ou
// ROM) ou un sous-dossier (tous ses fichiers ; ex. .cue + .bin). Une image du même nom = jaquette ; une image
// « banner / fond / hero » = image de fond ; un .txt du même nom (ou description.txt) = description.
// Un catalog.json à la racine du dossier remplace tout cela (format de docs/boutique.md).
const folderId = (s) => (String(s || '').match(/\/folders\/([\w-]{20,})/) || [])[1] || null;
const PLATFORMS = [
  { id: 'pc', label: 'PC', re: /^(pc|windows|win(dows)?\s*games?|jeux\s*pc)$/i },
  { id: 'gba', label: 'GBA', re: /^(gba|game\s*boy(\s*advance)?|gb|gbc)$/i },
  { id: 'ps2', label: 'PS2', re: /^(ps2|playstation\s*2)$/i },
  { id: 'gamecube', label: 'GameCube', re: /^(game\s*cube|gc|ngc)$/i },
  { id: 'wii', label: 'Wii', re: /^wii$/i },
  { id: 'switch2', label: 'Switch 2', re: /^(switch\s*2?|nintendo\s*switch\s*2?)$/i },
];
const ROM_EXT = {
  gba: ['.gba', '.gbc', '.gb'],
  ps2: ['.chd', '.iso', '.cso', '.zso', '.cue', '.mdf', '.nrg'],
  gamecube: ['.iso', '.rvz', '.gcm', '.gcz', '.ciso', '.wia'],
  wii: ['.iso', '.rvz', '.wbfs', '.ciso', '.wia', '.wad'],
  switch2: ['.nsp', '.xci', '.nup', '.nro'],
};
const ARCHIVE = /\.(zip|7z|rar)$/i, IMAGE = /\.(jpe?g|png|webp)$/i, BANNER = /banner|fond|hero|background|paysage/i;
const extOf = (n) => (String(n).match(/\.[^.]+$/) || [''])[0].toLowerCase();
const baseOf = (n) => String(n).replace(/\.[^.]+$/, '');
// "Burnout_3_-_Takedown" → "Burnout 3 - Takedown" ; "Jeu (Europe) [v1]" → "Jeu"
// "2187 - Pokemon - Version Emeraude (F)" (numéro de sortie en tête) → "Pokemon - Version Emeraude"
const gameName = (n) => baseOf(n).replace(/_/g, ' ').replace(/^\d{3,5}\s+-\s+/, '').replace(/\[[^\]]*\]|\([^)]*\)/g, '').replace(/\s+/g, ' ').trim() || baseOf(n);

async function driveList(id) {
  const r = await fetch(`https://drive.google.com/embeddedfolderview?id=${id}`, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`Google Drive a répondu ${r.status}`);
  const html = await r.text();
  if (!html.includes('flip-entries')) throw new Error('dossier Google Drive inaccessible : partagez-le à « Tous les utilisateurs disposant du lien »');
  const ent = (t) => t.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  return [...html.matchAll(/class="flip-entry" id="entry-([\w-]+)"[\s\S]*?href="([^"]+)"[\s\S]*?flip-entry-title">([^<]*)</g)]
    .map((m) => ({ id: m[1], folder: m[2].includes('/folders/'), name: ent(m[3]) }));
}
async function driveText(id) {
  try { const r = await fetch(fileUrl(id), { signal: AbortSignal.timeout(15000) }); return r.ok ? (await r.text()).replace(/^\uFEFF/, '').trim().slice(0, 4000) : ''; } catch { return ''; }
}
const platformOf = (name) => PLATFORMS.find((p) => p.re.test(name.trim()));
const guessPlatform = (name) => { const e = extOf(name); return ARCHIVE.test(name) ? 'pc' : Object.keys(ROM_EXT).find((k) => k !== 'gamecube' && k !== 'wii' && k !== 'ps2' && ROM_EXT[k].includes(e)); };
const isGameFile = (name, plat) => ARCHIVE.test(name) || (plat === 'pc' ? /\.exe$/i.test(name) : (ROM_EXT[plat] || []).includes(extOf(name)) || /\.(bin|img)$/i.test(name));

// catalogue tiré d'un dossier : { name, games } au format de normalize()
async function catalogFromFolder(rootId) {
  const root = await driveList(rootId);
  const cat = root.find((f) => !f.folder && /^catalog\.json$/i.test(f.name));
  if (cat) {
    const r = await fetch(fileUrl(cat.id), { signal: AbortSignal.timeout(30000) });
    return JSON.parse((await r.text()).replace(/^\uFEFF/, ''));
  }
  const games = [];
  // jeux d'un dossier de plateforme (ou de la racine, plateforme devinée par l'extension)
  async function fromList(list, plat) {
    const files = list.filter((f) => !f.folder);
    const images = files.filter((f) => IMAGE.test(f.name)), texts = files.filter((f) => /\.txt$/i.test(f.name));
    const jobs = [];
    for (const f of files) {
      const p = plat || guessPlatform(f.name);
      if (!p || !isGameFile(f.name, p)) continue;
      const b = baseOf(f.name).toLowerCase();
      const img = images.filter((i) => baseOf(i.name).toLowerCase().startsWith(b));
      const txt = texts.find((x) => baseOf(x.name).toLowerCase() === b);
      jobs.push((async () => games.push({ name: gameName(f.name), platform: p, files: [{ id: f.id, name: f.name }],
        cover: img.find((i) => !BANNER.test(i.name.slice(b.length)))?.id, banner: img.find((i) => BANNER.test(i.name.slice(b.length)))?.id,
        description: txt ? await driveText(txt.id) : '' }))());
    }
    // un sous-dossier = un jeu (tous ses fichiers)
    for (const d of list.filter((f) => f.folder).slice(0, 200)) {
      jobs.push((async () => {
        const inner = await driveList(d.id).catch(() => []);
        const parts = inner.filter((f) => !f.folder && !IMAGE.test(f.name) && !/\.txt$/i.test(f.name));
        const p = plat || parts.map((f) => guessPlatform(f.name)).find(Boolean);
        if (!p || !parts.some((f) => isGameFile(f.name, p))) return;
        const imgs = inner.filter((f) => !f.folder && IMAGE.test(f.name));
        const txt = inner.find((f) => !f.folder && /\.txt$/i.test(f.name));
        games.push({ name: d.name.replace(/_/g, ' ').trim(), platform: p, files: parts.map((f) => ({ id: f.id, name: f.name })),
          cover: imgs.find((i) => !BANNER.test(i.name))?.id, banner: imgs.find((i) => BANNER.test(i.name))?.id,
          description: txt ? await driveText(txt.id) : '' });
      })());
    }
    await Promise.all(jobs);
  }
  const loose = root.filter((f) => !f.folder || !platformOf(f.name));
  await Promise.all([
    fromList(loose, null),
    ...root.filter((f) => f.folder && platformOf(f.name)).map(async (d) => fromList(await driveList(d.id), platformOf(d.name).id)),
  ]);
  games.sort((a, b) => a.name.localeCompare(b.name));
  return { name: '', games };
}

// ---------- jaquettes automatiques (jeux sans image dans le dossier ou le catalogue) ----------
// Consoles : base libre de libretro (thumbnails.libretro.com : boîte + écran-titre, noms No-Intro / Redump).
// Switch : recherche publique de l'eShop Nintendo (sans clé), par identifiant du jeu [0400…] ou par nom.
// PC et Switch : SteamGridDB, si la clé est réglée (Paramètres › Clés et services).
const LIBRETRO = { ps2: 'Sony - PlayStation 2', gba: 'Nintendo - Game Boy Advance', gamecube: 'Nintendo - GameCube', wii: 'Nintendo - Wii' };
// libretro écrit « Sims 2, The » et remplace & par _ (« SingStar R_B ») : articles ignorés, & et _ comptés comme « and »
const artKey = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/[&_]/g, ' and ')
  .toLowerCase().replace(/\bthe\b/g, '').replace(/[^a-z0-9]+/g, '');
// identifiant d'un jeu Switch dans le nom de son fichier : « StarFox [0400E88025B1A000].nup »
const titleIdOf = (g) => (g.files || [{ name: g.file }]).map((f) => (String(f.name || '').match(/\[(0[14][0-9a-f]{14})\]/i) || [])[1]).find(Boolean)?.toLowerCase() || '';
const NINTENDO = { switch2: 'Nintendo Switch 2', switch: 'Nintendo Switch' };
async function nintendoArt(platform, name, titleId) {
  if (!NINTENDO[platform]) return null;
  const search = async (q, fq = '') => {
    const r = await fetch(`https://searching.nintendo-europe.com/fr/select?wt=json&rows=10&fq=type:GAME${fq}&q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('eShop ' + r.status);
    return (await r.json()).response?.docs || [];
  };
  const art = (d) => (d?.image_url_sq_s ? { cover: d.image_url_sq_s, banner: d.image_url_h16x9_s || d.image_url_h2x1_s || '' } : null);
  if (titleId) { const d = (await search('*', '&fq=application_id_s:' + titleId))[0]; if (art(d)) return art(d); }
  // par nom : jeu de la bonne console, nom identique, puis qui commence par le nom, puis qui le contient (nom assez long)
  const want = artKey(name);
  if (want.length < 4) return null;
  const score = (d) => {
    const sys = d.system_names_txt || [];
    if (!sys.some((x) => x.startsWith('Nintendo Switch'))) return 0;
    const t = artKey(d.title);
    const s = t === want ? 3 : t.startsWith(want) || want.startsWith(t) ? 2 : want.length >= 6 && t.includes(want) ? 1 : 0;
    return s && (sys.includes(NINTENDO[platform]) ? s + 0.5 : s);
  };
  const best = (await search(name)).map((d) => ({ d, s: score(d) })).filter((x) => x.s).sort((a, b) => b.s - a.s)[0];
  return art(best?.d);
}
// région préférée : Europe / France, puis États-Unis ; démos et prototypes écartés
const regionScore = (n) => (/demo|beta|proto|taikenban|kiosk|sample/i.test(n) ? -9 : 0) + (/\((?:[^)]*\b)?(Europe|France)\b/i.test(n) ? 3 : /\bUSA\b/.test(n) ? 2 : /\bWorld\b/.test(n) ? 2 : 0) + (/\bFr\b/.test(n) ? 1 : 0);

const slug = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase();
// nom de dossier valide sous Windows
const folderName = (s) => String(s || 'Jeu').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/[. ]+$/, '').trim() || 'Jeu';

function normalize(raw) {
  const list = Array.isArray(raw) ? raw : raw?.games;
  if (!Array.isArray(list)) throw new Error('Catalogue illisible : il faut une liste « games »');
  const seen = new Set();
  const games = [];
  for (const g of list) {
    if (!g || !g.name || (!g.file && !g.files?.length)) continue;
    const platform = PLATFORMS.find((p) => p.id === g.platform)?.id || 'pc';
    let id = slug(g.id || (g.platform && g.platform !== 'pc' ? g.platform + '-' + g.name : g.name));
    while (seen.has(id)) id += '-2';
    seen.add(id);
    games.push({
      id, name: String(g.name), description: String(g.description || ''), platform,
      category: String(g.category || (platform === 'pc' && !g.platform ? 'Jeux' : PLATFORMS.find((p) => p.id === platform).label)),
      developer: String(g.developer || ''), year: g.year ? String(g.year) : '', version: String(g.version || '1'),
      size: Number(g.size) || 0, featured: !!g.featured, file: String(g.file || ''),
      files: Array.isArray(g.files) ? g.files.filter((f) => f?.id && f?.name).map((f) => ({ id: String(f.id), name: folderName(f.name) })) : null, exe: g.exe ? String(g.exe) : '', args: String(g.args || ''),
      cover: imageUrl(g.cover), banner: imageUrl(g.banner || g.cover), addedAt: g.added ? Date.parse(g.added) || 0 : 0,
    });
  }
  return { name: String(raw?.name || ''), games };
}

// accès aux dossiers Google Drive partagés, aussi pour le BIOS PS2 (main.js : lien réglé sur la console)
module.exports.drive = { folderId, driveList, fileUrl };
module.exports = Object.assign(function shop({ app, ipcMain, send, fromWin, getLibrary, saveLibrary, pickPath, drives, refreshShelf, discInfo, sgdbLookup }) {
  // listes de libretro (une par console et par type d'image), gardées 7 jours
  const lists = new Map();
  async function libretroList(sys, type) {
    const k = sys + '/' + type;
    if (lists.has(k)) return lists.get(k);
    const file = path.join(app.getPath('userData'), 'shop-art', `${slug(sys)}-${type}.json`);
    let names = null;
    try { const c = JSON.parse(fs.readFileSync(file, 'utf8')); if (Date.now() - c.at < 7 * 86400000) names = c.names; } catch {}
    if (!names) {
      const r = await fetch(`https://thumbnails.libretro.com/${encodeURIComponent(sys)}/${type}/`, { signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error('libretro ' + r.status);
      names = [...(await r.text()).matchAll(/href="([^"?/]+\.png)"/g)].map((m) => decodeURIComponent(m[1]));
      try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ at: Date.now(), names })); } catch {}
    }
    const index = new Map();
    for (const n of names) { const key = artKey(n.replace(/\.png$/i, '')); (index.get(key) || index.set(key, []).get(key)).push(n); }
    lists.set(k, index);
    return index;
  }
  async function libretroArt(platform, name) {
    const sys = LIBRETRO[platform];
    if (!sys) return null;
    const find = async (type) => {
      const list = (await libretroList(sys, type)).get(artKey(name));
      if (!list) return '';
      const best = [...list].sort((a, b) => regionScore(b) - regionScore(a))[0];
      return `https://thumbnails.libretro.com/${encodeURIComponent(sys)}/${type}/${encodeURIComponent(best)}`;
    };
    const cover = await find('Named_Boxarts');
    const banner = await find('Named_Titles').catch(() => '') || await find('Named_Snaps').catch(() => '');
    return cover || banner ? { cover, banner } : null;
  }
  // jaquettes trouvées, gardées 30 jours (une recherche sans résultat est refaite le lendemain)
  const artFile = () => path.join(app.getPath('userData'), 'shop-art', 'found-2.json');
  async function autoArt(games, retry) {
    let cache = {};
    try { cache = JSON.parse(fs.readFileSync(artFile(), 'utf8')); } catch {}
    let changed = false;
    const todo = games.filter((g) => !g.cover);
    await Promise.all(todo.map(async (g) => {
      const k = g.platform + '|' + artKey(g.name);
      let a = cache[k];
      // pas trouvée : nouvel essai le lendemain, ou tout de suite quand on actualise la boutique
      if (!a || Date.now() - a.at > (a.cover ? 30 : 1) * 86400000 || (retry && !a.cover)) {
        let found = null;
        try { found = await libretroArt(g.platform, g.name); } catch {}
        if (!found?.cover) { try { found = (await nintendoArt(g.platform, g.name, titleIdOf(g))) || found; } catch {} }
        if (!found?.cover && sgdbLookup) { try { const x = await sgdbLookup(g.name, g.platform); if (x?.cover) found = { cover: x.cover, banner: x.hero || found?.banner || '' }; } catch {} }
        a = cache[k] = { cover: found?.cover || '', banner: found?.banner || '', at: Date.now() };
        changed = true;
      }
      if (a.cover) g.cover = a.cover;
      if (!g.banner || g.banner === g.cover) g.banner = a.banner || g.cover;
    }));
    if (changed) { try { fs.mkdirSync(path.dirname(artFile()), { recursive: true }); fs.writeFileSync(artFile(), JSON.stringify(cache)); } catch {} }
  }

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

  // ---------- serveur de la boutique ----------
  const serverUrl = () => { const v = settings().shopServer ?? DEFAULT_SERVER; return v ? (v.endsWith('/') ? v : v + '/') : ''; };
  // code de l'installation : un par PC (dossier Public de Windows, commun à tous les profils de la console), sinon
  // par utilisateur. GL-XXXX-XXXX est montré pour être autorisé sur le serveur ; la clé secrète ne quitte que vers lui.
  let ident = null;
  function identity() {
    if (ident) return ident;
    const files = [process.platform === 'win32' ? path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'Game Launcher', 'installation.json') : null,
      path.join(app.getPath('userData'), 'installation.json')].filter(Boolean);
    for (const f of files) {
      try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (/^GL-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(j.id) && /^[a-f0-9]{64}$/.test(j.secret)) return (ident = j); } catch {}
    }
    const abc = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ', pick = () => Array.from(crypto.randomBytes(4), (b) => abc[b % 32]).join('');
    const j = { id: `GL-${pick()}-${pick()}`, secret: crypto.randomBytes(32).toString('hex'), created: new Date().toISOString() };
    const data = JSON.stringify(j, null, 2), valid = (k) => /^GL-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(k.id) && /^[a-f0-9]{64}$/.test(k.secret);
    for (const f of files) {
      try {
        fs.mkdirSync(path.dirname(f), { recursive: true });
        try { fs.writeFileSync(f, data, { flag: 'wx' }); }
        catch (e) {
          if (e.code !== 'EEXIST') throw e;
          // Fichier déjà présent : s'il est VALIDE (écrit par une autre instance) on le
          // garde ; s'il est VIDE/CORROMPU on l'ÉCRASE, sinon le flag 'wx' empêcherait
          // d'écrire et l'app referait un code jetable à chaque lancement → perte de l'autorisation.
          try { const k = JSON.parse(fs.readFileSync(f, 'utf8')); if (valid(k)) return (ident = k); } catch {}
          fs.writeFileSync(f, data);
        }
        return (ident = j);
      } catch {}
    }
    return (ident = j); // aucun dossier modifiable : code valable jusqu'à la fermeture
  }
  class AccessError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
  async function serverCall(r, body = {}) {
    const me = identity();
    const res = await fetch((serverUrl() || DEFAULT_SERVER) + '?api=' + r, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(30000),
      body: JSON.stringify({ id: me.id, secret: me.secret, name: os.hostname(), os: `${process.platform} ${os.release()}`, version: app.getVersion(), ...body }),
    });
    let j = null;
    try { j = await res.json(); } catch { throw new Error(`le serveur de la boutique a répondu ${res.status}`); }
    if (j?.status && j.status !== 'autorise') throw new AccessError(j.status, j.error || 'accès refusé');
    if (!res.ok) throw Object.assign(new Error(j?.error || `le serveur de la boutique a répondu ${res.status}`), { http: res.status });
    return j;
  }
  const access = { status: null };
  // inscription dans la liste des appareils du serveur, sans attendre l'ouverture de la boutique. Console installée hors
  // ligne ou serveur injoignable : nouvel essai (30 s, puis de plus en plus espacé, 5 min au plus) jusqu'à ce qu'il réponde
  async function register(online = () => true) {
    for (let wait = 15000; ; ) {
      if (serverUrl() && online()) {
        try { await serverCall('catalogue'); access.status = 'autorise'; return; }
        catch (e) {
          if (e instanceof AccessError) { access.status = e.status; return; } // inscrite, en attente ou bloquée
          // demande refusée (clé non reconnue…) : insister ferait bloquer l'adresse ; 429 = trop d'essais, à refaire plus tard
          if (e.http >= 400 && e.http < 500 && e.http !== 408 && e.http !== 429) { console.error('inscription au serveur :', e.message); return; }
        }
        wait = Math.min(wait * 2, 300000);
      } else wait = 15000; // pas de réseau : rien n'est envoyé, on regarde souvent s'il revient
      await new Promise((r) => setTimeout(r, wait));
    }
  }

  async function loadCatalog(force) {
    const server = serverUrl();
    const url = server || (settings().shopUrl ?? DEFAULT_SHOP);
    if (!url) return { games: [], error: null, url: '' };
    if (catalog && !force && !catalog.access) return catalog; // accès en attente : on redemande à chaque ouverture
    try {
      let raw;
      if (server) {
        try { raw = await serverCall('catalogue'); access.status = 'autorise'; }
        catch (e) {
          if (!(e instanceof AccessError)) throw e;
          access.status = e.status;
          catalog = { games: [], name: '', url, error: null, access: { status: e.status, id: identity().id } };
          return catalog;
        }
      } else if (folderId(url)) raw = await catalogFromFolder(folderId(url)); // lien d'un dossier Drive
      else {
        const r = await fetch(fileUrl(url), { signal: AbortSignal.timeout(30000) });
        if (!r.ok) throw new Error(`le serveur a répondu ${r.status}`);
        const text = await r.text();
        try { raw = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Error('ce lien ne donne pas un fichier JSON (fichier partagé « Tous les utilisateurs disposant du lien » ?)'); }
      }
      catalog = { ...normalize(raw), url, error: null, at: Date.now() };
      let timer;
      await Promise.race([autoArt(catalog.games, force), new Promise((r) => { timer = setTimeout(r, 25000); })]); // pas plus de 25 s d'attente
      clearTimeout(timer);
      try { fs.writeFileSync(cacheFile(), JSON.stringify(raw)); } catch {}
    } catch (e) {
      // hors ligne : dernier catalogue connu
      let cached = null;
      try { cached = normalize(JSON.parse(fs.readFileSync(cacheFile(), 'utf8'))); await autoArt(cached.games).catch(() => {}); } catch {}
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
  const view = (c) => ({ name: c.name, url: c.url, error: c.error, offline: c.offline, access: c.access || null, server: !!serverUrl(),
    games: c.games.map((g) => ({ ...g, state: stateOf(g) })) });

  function progress(id, state) {
    const job = jobs.get(id);
    if (job) job.state = state;
    send('shop:progress', { id, state });
  }

  // ---------- téléchargement (reprise si un .part existe déjà) ----------
  // src : adresse, ou fonction qui donne { url, headers } (serveur de la boutique : lien temporaire redemandé à chaque reprise)
  async function download(src, dest, id, signal, step = '') {
    const part = dest + '.part';
    let got = fs.existsSync(part) ? fs.statSync(part).size : 0;
    const { url, headers = {} } = typeof src === 'function' ? await src() : { url: src };
    const res = await fetch(url, { headers: got ? { ...headers, Range: `bytes=${got}-` } : headers, signal });
    if (res.status === 416) { fs.renameSync(part, dest); return null; } // déjà complet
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
          progress(id, { phase: 'download', got, total, speed, step });
        }
      }
    } finally {
      fs.closeSync(out);
    }
    if (total && got < total) throw new Error('téléchargement interrompu');
    fs.renameSync(part, dest);
    const cd = res.headers.get('content-disposition') || '';
    const m = cd.match(/filename\*=UTF-8''([^;]+)/i) || cd.match(/filename="([^"]+)"/i);
    try { return m ? folderName(decodeURIComponent(m[1])) : null; } catch { return m ? folderName(m[1]) : null; }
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

  // fichier du jeu de console : la feuille de piste (.cue) avant ses .bin, sinon le plus gros fichier reconnu
  function findRom(dir, platform) {
    const exts = ROM_EXT[platform] || [];
    let best = null;
    const walk = (d, depth) => {
      let list = [];
      try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of list) {
        const p = path.join(d, e.name);
        if (e.isDirectory() && depth < 2) walk(p, depth + 1);
        else if (e.isFile() && exts.includes(extOf(e.name))) {
          const rank = extOf(e.name) === '.cue' ? 2 : 1, size = fs.statSync(p).size;
          if (!best || rank > best.rank || (rank === best.rank && size > best.size)) best = { p, size, rank };
        }
      }
    };
    walk(dir, 0);
    return best?.p || null;
  }

  // exécutable principal : celui du catalogue, sinon le .exe qui ressemble le plus au jeu.
  // Note : nom proche de celui du jeu (ou ses initiales), peu enfoncé dans les dossiers, gros ; outils, installeurs,
  // anti-triche et rapports de plantage écartés. Un jeu qui n'a qu'un installeur (setup.exe) est signalé comme tel.
  const SKIP_EXE = /unins|setup|install|redist|vc_?redist|vcrun|dxsetup|dxwebsetup|directx|dotnet|ndp\d|crash|report|helper|prereq|update|patch|easyanticheat|^eac|battleye|^be_|unitycrash|crashpad|^7z|^unrar|^winrar|config|settings|benchmark|editor|server|dedicated|touchup|cleanup|activation|register|quicksfv|cefprocess|webhelper|subprocess|^python|^java|^node|^ue\dprereq/i;
  function findExe(dir, wanted, gameName) {
    if (wanted) {
      const p = path.join(dir, wanted);
      if (fs.existsSync(p)) return p;
      // l'archive contient souvent un dossier racine
      for (const d of fs.readdirSync(dir, { withFileTypes: true })) if (d.isDirectory() && fs.existsSync(path.join(dir, d.name, wanted))) return path.join(dir, d.name, wanted);
    }
    const key = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const words = String(gameName || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const want = key(gameName), initials = words.length > 1 ? words.map((w) => (/^\d+$/.test(w) ? w : w[0])).join('') : '';
    const found = [], installers = [];
    const walk = (d, depth) => {
      let list = [];
      try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of list) {
        const p = path.join(d, e.name);
        if (e.isDirectory() && depth < 5 && !/^(redist|_?commonredist|directx|vcredist|support|tools?|__installer|_redist|dotnet|prereq|installers?)$/i.test(e.name)) walk(p, depth + 1);
        else if (e.isFile() && /\.exe$/i.test(e.name)) (SKIP_EXE.test(e.name) ? installers : found).push({ p, depth, size: fs.statSync(p).size, base: key(e.name.replace(/\.exe$/i, '').replace(/[-_ ]?(win(32|64)|x64|x86|shipping|dx1[12]|vulkan|launcher|game)\b/gi, '')) });
      }
    };
    walk(dir, 0);
    const score = (x) => {
      let s = Math.log2(1 + x.size / 1048576) * 6 - x.depth * 6;
      if (want && x.base) {
        if (x.base === want) s += 100;
        else if (x.base.length >= 3 && (want.includes(x.base) || x.base.includes(want))) s += 60;
        else if (initials && (x.base === initials || x.base.startsWith(initials))) s += 45;
      }
      if (/shipping\.exe$/i.test(x.p)) s += 15;        // Unreal : le vrai jeu (Binaries\Win64\…-Shipping.exe)
      if (/launcher/i.test(path.basename(x.p))) s -= 10; // un lanceur passe après le jeu lui-même
      return s;
    };
    const best = found.sort((a, b) => score(b) - score(a))[0];
    if (best) return best.p;
    if (installers.some((x) => /setup|install/i.test(path.basename(x.p)))) throw new Error('ce jeu contient seulement un installeur (setup.exe) : mettez sur le Drive le jeu déjà installé, en .zip');
    return null;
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
    // jeux de console rangés par plateforme : X:\Jeux\PS2\Burnout 3 - Takedown
    const dir = old?.dir && fs.existsSync(old.dir) ? old.dir : g.platform === 'pc' ? path.join(base, folderName(g.name)) : path.join(base, folderName(g.category), folderName(g.name));
    (async () => {
      try {
        const fromServer = !!serverUrl();
        const link = (file) => async () => { const j = await serverCall('lien', { file }); return { url: j.url, headers: j.headers || {} }; };
        const parts = g.files?.length ? g.files.map((f) => ({ url: fromServer ? link(f.id) : fileUrl(f.id), name: f.name }))
          : [{ url: fromServer ? link(g.file) : fileUrl(g.file), name: null }];
        fs.mkdirSync(dir, { recursive: true });
        const archives = [];
        for (let n = 0; n < parts.length; n++) {
          const tmp = path.join(base, `.${id}.${n}.download`);
          const step = parts.length > 1 ? `${n + 1}/${parts.length}` : '';
          const served = await download(parts[n].url, tmp, id, ctrl.signal, step);
          const name = parts[n].name || served || (g.platform === 'pc' ? 'jeu.zip' : 'jeu');
          if (ARCHIVE.test(name) || (g.platform === 'pc' && !/\.exe$/i.test(name))) archives.push(tmp);
          else fs.renameSync(tmp, path.join(dir, name));
        }
        for (const a of archives) {
          progress(id, { phase: 'extract' });
          await extract(a, dir, job);
          fs.rmSync(a, { force: true });
        }
        flatten(dir);
        // jeu PC : archive rangée dans l'archive (zip qui contient un .rar ou un .7z) : décompressée à son tour
        if (g.platform === 'pc') {
          for (let round = 0; round < 2; round++) {
            const inner = fs.readdirSync(dir).filter((n) => ARCHIVE.test(n)).map((n) => path.join(dir, n));
            if (!inner.length || fs.readdirSync(dir).some((n) => /\.exe$/i.test(n))) break;
            for (const a of inner) { progress(id, { phase: 'extract' }); await extract(a, dir, job); fs.rmSync(a, { force: true }); }
            flatten(dir);
          }
        }
        let entry;
        if (g.platform === 'pc') {
          const exePath = findExe(dir, g.exe, g.name);
          if (!exePath) throw new Error('aucun exécutable trouvé dans l’archive (indique « exe » dans le catalogue)');
          entry = { source: 'manual', name: g.name, exePath, args: g.args, cover: g.cover || undefined, hero: g.banner || undefined, shopId: id };
        } else {
          const romPath = findRom(dir, g.platform);
          if (!romPath) throw new Error('aucun fichier de jeu ' + g.category + ' trouvé dans ce qui a été téléchargé');
          let source = g.platform;
          if (source === 'gamecube' || source === 'wii') { try { source = discInfo(romPath).platform || source; } catch {} }
          entry = { source, appId: romPath.toLowerCase(), name: g.name, romPath, cover: g.cover || undefined, hero: g.banner || undefined, shopId: id };
        }
        const target = entry.exePath || entry.romPath;
        fs.writeFileSync(path.join(dir, MARK), JSON.stringify({ id, version: g.version, file: path.relative(dir, target) }));
        // sur l'étagère (ou mise à jour de la fiche existante)
        const lib = getLibrary();
        const i = lib.games.findIndex((x) => x.shopId === id);
        if (i >= 0) lib.games[i] = { ...lib.games[i], ...entry };
        else lib.games.push({ id: crypto.randomUUID(), favorite: false, playtime: 0, lastPlayed: null, addedAt: Date.now(), args: '', ...entry });
        saveLibrary(lib);
        setInstall(id, { dir, exePath: target, version: g.version, at: Date.now() });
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
  ipcMain.handle('shop:setServer', async (event, url) => {
    if (!fromWin(event)) return null;
    let v = String(url ?? '').trim();
    if (v && !/^https:\/\/[^\s/]+/i.test(v)) throw new Error('Adresse du serveur : https://… attendu');
    const lib = getLibrary();
    lib.settings = { ...lib.settings, shopServer: v };
    saveLibrary(lib);
    catalog = null;
    return view(await loadCatalog(true));
  });
  // code de cette installation et état de son accès au serveur
  ipcMain.handle('shop:access', async (event) => {
    if (!fromWin(event)) return null;
    const server = serverUrl();
    if (server && access.status === null) { try { await loadCatalog(false); } catch {} }
    return { server, id: identity().id, status: server ? access.status : null };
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
  return { driveId, fileUrl, imageUrl, normalize, catalogFromFolder, serverCall, register };
}, module.exports);
