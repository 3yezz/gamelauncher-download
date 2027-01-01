const os = require('os');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

module.exports = function videos({ app, ipcMain, send, fromWin, getLibrary, saveLibrary }) {
  const settings = () => getLibrary().settings || {};
  const DEFAULT_SERVER = 'https://e-d.cloud/';

  const serverUrl = () => {
    const v = settings().videoServer ?? DEFAULT_SERVER;
    return v ? (v.endsWith('/') ? v : v + '/') : '';
  };

  let ident = null;
  function identity() {
    if (ident) return ident;
    const files = [process.platform === 'win32' ? path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'Game Launcher', 'installation.json') : null,
      path.join(app.getPath('userData'), 'installation.json')].filter(Boolean);
    const valid = (k) => /^GL-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(k.id) && /^[a-f0-9]{64}$/.test(k.secret);
    for (const f of files) {
      try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (valid(j)) return (ident = j); } catch {}
    }
    // Aucun code valide : on en génère un et on le PERSISTE (partagé avec la boutique
    // via le même fichier) pour garder l'autorisation, même si l'onglet Vidéos est
    // ouvert avant la Boutique. On écrase un fichier vide/corrompu au passage.
    const abc = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ', pick = () => Array.from(crypto.randomBytes(4), (b) => abc[b % 32]).join('');
    const j = { id: `GL-${pick()}-${pick()}`, secret: crypto.randomBytes(32).toString('hex'), created: new Date().toISOString() };
    const data = JSON.stringify(j, null, 2);
    for (const f of files) {
      try {
        fs.mkdirSync(path.dirname(f), { recursive: true });
        try { fs.writeFileSync(f, data, { flag: 'wx' }); }
        catch (e) {
          if (e.code !== 'EEXIST') throw e;
          try { const k = JSON.parse(fs.readFileSync(f, 'utf8')); if (valid(k)) return (ident = k); } catch {}
          fs.writeFileSync(f, data);
        }
        return (ident = j);
      } catch {}
    }
    return (ident = j); // aucun dossier modifiable : code valable jusqu'à la fermeture
  }

  class AccessError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

  async function serverCall(route, body = {}) {
    const me = identity();
    if (!me) throw new Error('aucun code d\u2019installation');
    const res = await fetch(serverUrl() + '?api=' + route, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(30000),
      body: JSON.stringify({ id: me.id, secret: me.secret, name: os.hostname(), os: `${process.platform} ${os.release()}`, version: app.getVersion(), ...body }),
    });
    let j = null;
    try { j = await res.json(); } catch { throw new Error(`le serveur a répondu ${res.status}`); }
    if (j?.status && j.status !== 'autorise') throw new AccessError(j.status, j.error || 'accès refusé');
    if (!res.ok) throw new Error(j?.error || `le serveur a répondu ${res.status}`);
    return j;
  }

  const playable = (u) => (/^https:\/\//i.test(String(u || '')) ? String(u) : '');
  // film : une seule adresse, dans « url » ou dans un unique épisode
  const episodesOf = (v) => (Array.isArray(v.episodes) && v.episodes.length ? v.episodes : [v])
    .map((e) => ({ title: e === v ? '' : String(e.title || ''), poster: String(e.poster || ''), duration: Number(e.duration) || 0, url: playable(e.url) }))
    .filter((e) => e.url);

  let catalog = null;

  async function loadCatalog(force) {
    const url = serverUrl();
    if (!url) return { videos: [], error: null, server: false };
    if (catalog && !force) return catalog;
    try {
      const raw = await serverCall('videos');
      const map = (v, i, cat) => ({
        id: v.id || String(i),
        title: String(v.title || ''),
        poster: String(v.poster || ''),
        banner: String(v.banner || v.poster || ''),
        category: String(v.category || cat || ''),
        year: v.year || '',
        duration: Number(v.duration) || 0,
        description: String(v.description || ''),
        featured: !!v.featured,
        // Versions d'un même titre (VOSTFR/VF/…) regroupées côté serveur.
        versions: Array.isArray(v.versions)
          ? v.versions.map((x) => ({ id: String(x.id || ''), label: String(x.label || ''), count: Number(x.count) || 0 })).filter((x) => x.id)
          : null,
        // Liste : épisodes souvent absents (miroir drama) → chargés à la demande
        // via videos:detail. episodesOf gère le cas « film = une seule adresse ».
        episodes: episodesOf(v),
      });
      // Nouveau format scindé par type (séries / films / anime) + vidéos manuelles ;
      // compat ascendante avec l'ancien { videos: [...] }.
      const videos = [].concat(
        (raw.videos || []).map((v, i) => map(v, i, '')),
        (raw.manual || []).map((v, i) => map(v, i, '')),
        (raw.series || []).map((v, i) => map(v, i, 'Série')),
        (raw.films || []).map((v, i) => map(v, i, 'Film')),
        (raw.anime || []).map((v, i) => map(v, i, 'Anime')),
      );
      catalog = { videos, error: null, server: true, name: raw.name || '' };
    } catch (e) {
      if (e instanceof AccessError) {
        catalog = { videos: [], error: null, server: true, access: { status: e.status, id: identity()?.id } };
      } else {
        catalog = { videos: [], error: e.message, server: true };
      }
    }
    return catalog;
  }

  // Détail d'un titre (épisodes + adresses de lecture) chargé à la demande, car
  // la liste ne les embarque pas. serverCall('video', {id}) → ?api=video.
  async function loadVideoDetail(id) {
    if (!id) return null;
    try {
      // NB : le champ d'install est « id »/« secret » ; l'id de la vidéo voyage
      // donc sous « videoId » pour ne pas écraser l'id d'installation.
      const raw = await serverCall('video', { videoId: id });
      if (!raw || raw.error) return { error: raw?.error || 'introuvable', episodes: [] };
      // On garde season/number (nécessaires pour grouper par saison côté UI).
      const episodes = (Array.isArray(raw.episodes) ? raw.episodes : [])
        .map((e) => ({
          season: Number(e.season) || 1,
          number: Number(e.number) || 0,
          title: String(e.title || ''),
          description: String(e.description || ''),
          poster: String(e.poster || ''),
          duration: Number(e.duration) || 0,
          url: playable(e.url),
        }))
        .filter((e) => e.url);
      return {
        seasons: Array.isArray(raw.seasons) ? raw.seasons : [],
        episodes,
        description: String(raw.description || ''),
        banner: String(raw.banner || raw.poster || ''),
        genres: Array.isArray(raw.genres) ? raw.genres.map(String) : [],
        rating: String(raw.rating || ''),
        cast: Array.isArray(raw.cast) ? raw.cast.map((c) => ({ name: String(c.name || ''), character: String(c.character || ''), photo: String(c.photo || '') })) : [],
      };
    } catch (e) {
      return { error: e instanceof AccessError ? e.message : (e?.message || 'erreur'), episodes: [] };
    }
  }

  // Vérification d'autorisation LÉGÈRE, à rejouer à chaque navigation/lecture :
  // `?api=video` avec un id vide déclenche install_auth (403 si l'appareil est
  // bloqué/refusé) puis renvoie 404 sans toucher à drama (drama_video('') = null).
  // → { ok:true } si autorisé, { ok:false, status } si bloqué. On échoue OUVERT
  // sur une panne réseau (pas de blocage abusif ; de toute façon rien ne se lit
  // sans le serveur). Résultat mémorisé pour refléter l'état dans catalog.access.
  async function verifyAccess() {
    if (!serverUrl()) return { ok: true, server: false };
    if (!identity()) return { ok: false, status: 'attente', id: '' };
    try {
      await serverCall('video', { videoId: '' }); // autorisé → lève une erreur 404 (non-AccessError)
      return { ok: true };
    } catch (e) {
      if (e instanceof AccessError) {
        if (catalog) catalog.access = { status: e.status, id: identity()?.id };
        return { ok: false, status: e.status, id: identity()?.id };
      }
      return { ok: true }; // 404 (= autorisé) ou erreur réseau → on laisse passer
    }
  }

  ipcMain.handle('videos:get', async (event, force) => (fromWin(event) ? await loadCatalog(force) : null));
  ipcMain.handle('videos:detail', async (event, id) => (fromWin(event) ? await loadVideoDetail(String(id || '')) : null));
  ipcMain.handle('videos:verify', async (event) => (fromWin(event) ? await verifyAccess() : { ok: true }));
  ipcMain.handle('videos:setServer', async (event, url) => {
    if (!fromWin(event)) return;
    const v = String(url || '').trim();
    if (v && !/^https?:\/\//.test(v)) throw new Error('URL invalide');
    const lib = getLibrary();
    lib.settings = { ...lib.settings, videoServer: v };
    saveLibrary(lib);
    catalog = null;
    return true;
  });
  ipcMain.handle('videos:access', async (event) => {
    if (!fromWin(event)) return null;
    const me = identity();
    return { server: !!serverUrl(), id: me?.id || '', status: catalog?.access?.status || null };
  });
};
