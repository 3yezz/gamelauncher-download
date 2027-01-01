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
      const videos = (raw.manual || []).map((v, i) => ({
        id: v.id || String(i),
        title: String(v.title || ''),
        poster: String(v.poster || ''),
        banner: String(v.banner || v.poster || ''),
        category: String(v.category || ''),
        year: v.year || '',
        duration: Number(v.duration) || 0,
        description: String(v.description || ''),
        featured: !!v.featured,
        episodes: episodesOf(v),
      }));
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

  ipcMain.handle('videos:get', async (event, force) => (fromWin(event) ? await loadCatalog(force) : null));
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
