// Page Applications : services de streaming officiels (Netflix, TF1+, M6+…), chacun sur son propre site, avec le compte
// de l'utilisateur, dans le navigateur de Game Launcher (curseur à la manette, clavier à l'écran, connexions gardées).
// Les services marqués « drm » protègent leurs vidéos avec Widevine, qu'Electron ne contient pas : leur site s'ouvre
// mais la lecture y est refusée. Il faudrait la version d'Electron de castLabs, signée avec un compte EVS.
const { ipcMain } = require('electron');

// [id, nom, adresse, genre, fond, couleur du nom, vidéos protégées (DRM Widevine, absent d'Electron)]
const LIST = [
  ['netflix', 'Netflix', 'https://www.netflix.com/', 'Films et séries', '#0b0b0b', '#e50914', true],
  ['tf1', 'TF1+', 'https://www.tf1.fr/', 'Télévision', '#0a1a6b', '#ffffff', true],
  ['m6', 'M6+', 'https://www.m6.fr/', 'Télévision', '#14141f', '#ff5a4f', true],
  ['francetv', 'france.tv', 'https://www.france.tv/', 'Télévision', '#10212b', '#ffffff'],
  ['arte', 'ARTE', 'https://www.arte.tv/fr/', 'Télévision', '#fa481c', '#ffffff'],
  ['canal', 'CANAL+', 'https://www.canalplus.com/', 'Télévision', '#000000', '#ffffff', true],
  ['rmc', 'RMC+', 'https://www.rmcplus.fr/', 'Télévision', '#0d2b5c', '#ffffff', true],
  ['molotov', 'Molotov', 'https://www.molotov.tv/', 'Télévision', '#17171c', '#ffd700', true],
  ['prime', 'Prime Video', 'https://www.primevideo.com/', 'Films et séries', '#00263d', '#1a98ff', true],
  ['disney', 'Disney+', 'https://www.disneyplus.com/', 'Films et séries', '#0a2a5e', '#d6f1ff', true],
  ['max', 'HBO Max', 'https://www.hbomax.com/', 'Films et séries', '#101014', '#ffffff', true],
  ['paramount', 'Paramount+', 'https://www.paramountplus.com/', 'Films et séries', '#0064ff', '#ffffff', true],
  ['appletv', 'Apple TV', 'https://tv.apple.com/', 'Films et séries', '#1b1b1d', '#ffffff', true],
  ['crunchyroll', 'Crunchyroll', 'https://www.crunchyroll.com/', 'Animés', '#f47521', '#ffffff', true],
  ['adn', 'ADN', 'https://animationdigitalnetwork.com/', 'Animés', '#0c2340', '#38b6ff', true],
  ['youtube', 'YouTube', 'https://www.youtube.com/', 'Vidéos en ligne', '#f4f4f4', '#ff0033'],
  ['twitch', 'Twitch', 'https://www.twitch.tv/', 'Vidéos en ligne', '#6441a5', '#ffffff'],
  ['spotify', 'Spotify', 'https://open.spotify.com/', 'Musique', '#101010', '#1ed760', true],
  ['deezer', 'Deezer', 'https://www.deezer.com/', 'Musique', '#151018', '#a238ff'],
].map(([id, name, url, kind, bg, fg, drm]) => ({ id, name, url, kind, bg, fg, drm: !!drm }));

// host : { from(event), settings(), save(s), open(url) }
function register(host) {
  const list = () => [...LIST, ...(host.settings().customApps || []).map((a) => ({ ...a, kind: 'Ajoutée par vous', custom: true }))];
  const guard = (fn) => (event, ...a) => { if (!host.from(event)) throw new Error('Demande refusée'); return fn(...a); };
  ipcMain.handle('apps:list', guard(list));
  ipcMain.handle('apps:add', guard((name, url) => {
    let u;
    try { u = new URL(/^[a-z]+:\/\//i.test(url) ? url : 'https://' + url); } catch { throw new Error('Adresse invalide'); }
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) throw new Error('Adresse invalide');
    const a = { id: 'perso-' + Date.now().toString(36), name: String(name || '').trim().slice(0, 30) || u.hostname.replace(/^www\./, ''), url: u.href };
    host.save({ customApps: [...(host.settings().customApps || []), a].slice(-60) });
    return list();
  }));
  ipcMain.handle('apps:remove', guard((id) => { host.save({ customApps: (host.settings().customApps || []).filter((a) => a.id !== id) }); return list(); }));
  ipcMain.handle('apps:open', guard((id) => {
    const a = list().find((x) => x.id === id);
    if (!a) throw new Error('Application introuvable');
    host.open(a.url);
  }));
}
module.exports = { register, LIST };
