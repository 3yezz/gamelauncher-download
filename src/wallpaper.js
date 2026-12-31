// Fond de l'accueil : image, vidéo ou page HTML, choisi sur le PC ou parmi les fonds de Wallpaper Engine.
// Servi par l'adresse wall://<id>/<fichier>. Une page HTML ne voit que son propre dossier : pas d'Internet,
// pas d'accès au lanceur. Les « scènes » de Wallpaper Engine ont besoin de son moteur : elles sont ignorées.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MIME = {
  '.html': 'text/html', '.htm': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.bmp': 'image/bmp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.ogv': 'video/ogg', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.txt': 'text/plain', '.xml': 'text/xml',
};
const TYPES = {
  image: { title: 'Choisir une image', name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp'] },
  video: { title: 'Choisir une vidéo', name: 'Vidéos', extensions: ['mp4', 'webm', 'm4v', 'ogv'] },
  web: { title: 'Choisir une page HTML', name: 'Pages HTML', extensions: ['html', 'htm'] },
};
const fits = (type, file) => Object.hasOwn(TYPES, type) && TYPES[type].extensions.includes(path.extname(file).slice(1).toLowerCase());
const PAGE_CSP = "default-src 'self' data: blob: 'unsafe-inline' 'unsafe-eval'; form-action 'none'";

// Ajouté en tête des pages : ce que Wallpaper Engine fournit (réglages du fond, niveau sonore, ici muet), et le son coupé
const shim = (props, sound) => `<script>(()=>{
const props=${JSON.stringify(props || {}).replace(/[<\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))};
window.wallpaperRegisterAudioListener=(f)=>{const a=new Array(128).fill(0);setInterval(()=>f(a),33)};
window.wallpaperRequestRandomFileForProperty=()=>{};
addEventListener('load',()=>setTimeout(()=>{const l=window.wallpaperPropertyListener;try{l?.applyGeneralProperties?.({fps:60})}catch(e){console.warn(e)}try{l?.applyUserProperties?.(props)}catch(e){console.warn(e)}},0));
${sound ? '' : `const P=HTMLMediaElement.prototype,play=P.play;P.play=function(){this.muted=true;return play.call(this)};
for(const n of ['play','volumechange'])document.addEventListener(n,(e)=>{if(!e.target.muted)e.target.muted=true},true);
const c=AudioNode.prototype.connect,mute=new WeakMap();AudioNode.prototype.connect=function(d,...a){if(d instanceof AudioDestinationNode){let g=mute.get(d);if(!g){g=d.context.createGain();g.gain.value=0;mute.set(d,g);c.call(g,d)}c.call(this,g);return d}return c.call(this,d,...a)};`}
})()</script>`;

// settings() → réglages ; steamLibs() → dossiers Steam ; extraRoots() → autres dossiers de projets Wallpaper Engine
// (console : C:\Console\wallpapers, fonds copiés par son propriétaire)
module.exports = function createWallpaper({ settings, steamLibs, extraRoots = () => [] }) {
  const served = new Map(); // id → { root, file, only, props } ; only : ce seul fichier est servi
  function serve(file, { only = false, props } = {}) {
    const id = crypto.createHash('sha1').update(`${only}|${file}`).digest('hex').slice(0, 20);
    served.set(id, { root: path.dirname(file), file, only, props });
    return `wall://${id}/${encodeURIComponent(path.basename(file))}`;
  }

  async function handle(request) {
    const deny = (status) => new Response(null, { status });
    const url = new URL(request.url), s = served.get(url.hostname);
    if (!s) return deny(404);
    let file;
    try {
      file = await fs.promises.realpath(path.join(s.root, decodeURIComponent(url.pathname)));
      const root = await fs.promises.realpath(s.root);
      if (!file.startsWith(root.endsWith(path.sep) ? root : root + path.sep)) return deny(403);
      if (s.only && file !== (await fs.promises.realpath(s.file))) return deny(403);
    } catch { return deny(404); }
    const st = await fs.promises.stat(file);
    if (!st.isFile()) return deny(404);
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (type === 'text/html' || type === 'image/svg+xml') headers['Content-Security-Policy'] = PAGE_CSP;
    if (type === 'text/html') {
      // lu octet par octet : l'encodage de la page n'est pas modifié
      const html = await fs.promises.readFile(file, 'latin1');
      const at = html.match(/<head[^>]*>/i) || html.match(/<html[^>]*>/i) || html.match(/<!doctype[^>]*>/i);
      const i = at ? at.index + at[0].length : 0;
      return new Response(Buffer.from(html.slice(0, i) + shim(s.props, settings().wallSound === true) + html.slice(i), 'latin1'), { headers });
    }
    // lecture par morceaux : une vidéo peut être très lourde, et doit pouvoir revenir au début
    let start = 0, end = st.size - 1, status = 200;
    const m = request.headers.get('range')?.match(/^bytes=(\d*)-(\d*)$/);
    if (m && (m[1] || m[2])) {
      if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); } else start = Math.max(0, st.size - Number(m[2]));
      if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${st.size}` } });
      status = 206;
      headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
    }
    headers['Content-Length'] = String(end - start + 1);
    if (request.method === 'HEAD' || !st.size) return new Response(null, { status, headers });
    const fh = await fs.promises.open(file, 'r');
    let pos = start;
    return new Response(new ReadableStream({
      async pull(c) {
        try {
          const { bytesRead, buffer } = await fh.read(Buffer.alloc(Math.min(1 << 20, end - pos + 1)), 0, undefined, pos);
          pos += bytesRead;
          if (bytesRead) c.enqueue(new Uint8Array(buffer.buffer, buffer.byteOffset, bytesRead));
          if (!bytesRead || pos > end) { await fh.close(); c.close(); }
        } catch (e) { await fh.close().catch(() => {}); c.error(e); }
      },
      cancel: () => fh.close().catch(() => {}),
    }, { highWaterMark: 1 }), { status, headers });
  }

  // projet de Wallpaper Engine → { type, path, name, props } ou null
  function project(dir) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(dir, 'project.json'), 'utf8').replace(/^\uFEFF/, ''));
      const type = String(j.type || '').toLowerCase(), file = path.join(dir, String(j.file || ''));
      if (!['video', 'web', 'image'].includes(type) || !fits(type, file) || path.dirname(path.relative(dir, file)).startsWith('..') || !fs.existsSync(file)) return null;
      const preview = j.preview ? path.join(dir, path.basename(String(j.preview))) : null;
      return { type, path: file, name: String(j.title || path.basename(dir)), props: j.general?.properties || {}, preview: preview && fs.existsSync(preview) ? preview : null };
    } catch { return null; }
  }
  let found = new Map();
  async function engine() {
    found = new Map();
    for (const root of extraRoots()) {
      let dirs = [];
      try { dirs = fs.readdirSync(root); } catch { continue; }
      for (const d of dirs) { const p = project(path.join(root, d)); if (p) found.set(p.path, p); }
    }
    for (const lib of await steamLibs()) {
      const apps = path.join(lib, 'steamapps');
      for (const root of [path.join(apps, 'workshop', 'content', '431960'), ...['myprojects', 'defaultprojects'].map((d) => path.join(apps, 'common', 'wallpaper_engine', 'projects', d))]) {
        let dirs = [];
        try { dirs = fs.readdirSync(root); } catch { continue; }
        for (const d of dirs) { const p = project(path.join(root, d)); if (p) found.set(p.path, p); }
      }
    }
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'))
      .map((p) => ({ path: p.path, name: p.name, type: p.type, preview: p.preview && serve(p.preview, { only: true }) }));
  }
  // fond choisi → { type, name, url } ; { missing } si le fichier a disparu ; null : image du jeu
  function current() {
    const w = settings().wallpaper;
    if (!w?.path || !fits(w.type, w.path)) return null;
    if (!fs.existsSync(w.path)) return { missing: w.name };
    return { type: w.type, name: w.name, url: serve(w.path, { only: w.type !== 'web', props: w.props }) };
  }
  const fromFile = (type, file) => {
    if (!fits(type, file)) throw new Error('Ce type de fichier ne peut pas servir de fond');
    return { type, path: file, name: path.basename(file) };
  };
  const fromEngine = (file) => {
    const p = found.get(file);
    if (!p) throw new Error('Ce fond n’existe plus');
    return { type: p.type, path: p.path, name: p.name, props: p.props };
  };
  return { handle, engine, current, fromFile, fromEngine, TYPES };
};
