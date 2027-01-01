const os = require('os');
const path = require('path');
const fs = require('fs');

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
    for (const f of files) {
      try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (/^GL-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(j.id) && /^[a-f0-9]{64}$/.test(j.secret)) return (ident = j); } catch {}
    }
    return null;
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

  ipcMain.handle('videos:get', async (event, force) => (fromWin(event) ? await loadCatalog(force) : null));
  ipcMain.handle('videos:detail', async (event, id) => (fromWin(event) ? await loadVideoDetail(String(id || '')) : null));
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
