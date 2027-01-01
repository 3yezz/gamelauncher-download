// ================= QR code Wi-Fi : lecture par la caméra =================
// Même format que les QR codes de partage d'Android, d'iOS et des box : WIFI:T:WPA;S:nom;P:mot de passe;H:true;;
// Utilisé par Game Launcher (wifi.js) et par le panneau Réseau du bureau de la console (copié dans desk\gl-wifi-qr.js
// par build.ps1 et make-update.ps1). Image lue sur place par jsQR (jsqr.js) : rien n'est envoyé ni enregistré.
const WifiQr = (() => {
  // champs séparés par « ; » ; \ protège le caractère qui suit ; valeur entre guillemets : guillemets retirés
  function fields(body) {
    const out = {};
    let key = null, cur = '', raw = '';
    const end = () => { if (key != null && !(key in out)) out[key] = raw.length > 1 && raw[0] === '"' && raw.endsWith('"') && !raw.endsWith('\\"') ? cur.slice(1, -1) : cur; key = null; cur = raw = ''; };
    for (let i = 0; i < body.length; i++) {
      const c = body[i];
      if (c === '\\' && i + 1 < body.length) { cur += body[i + 1]; raw += c + body[i + 1]; i++; }
      else if (c === ':' && key == null) { key = cur.trim().toUpperCase(); cur = raw = ''; }
      else if (c === ';') end();
      else { cur += c; raw += c; }
    }
    end();
    return out;
  }
  // { ssid, password, secure, type, hidden } ; { error } si c'est un QR Wi-Fi qu'on ne sait pas utiliser ; null sinon
  function parse(text) {
    const s = String(text || '').trim();
    if (/^DPP:/i.test(s)) return { error: 'Ce QR code sert à ajouter un appareil (Easy Connect), pas à se connecter' };
    if (!/^WIFI:/i.test(s)) return null;
    const f = fields(s.slice(5));
    const ssid = f.S || '', password = f.P || '', type = (f.T || '').toUpperCase();
    // nom de réseau : 32 octets au plus ; pas de caractère de contrôle (le texte vient d'une image quelconque)
    if (!ssid || new TextEncoder().encode(ssid).length > 32 || /[\x00-\x1f\x7f]/.test(ssid + password)) return { error: 'QR code Wi-Fi illisible' };
    if (/EAP/.test(type)) return { error: 'Réseau d’entreprise (identifiant demandé) : non pris en charge' };
    if (type === 'WEP') return { error: 'Sécurité de ce réseau non prise en charge' };
    const secure = type === 'NOPASS' ? false : !!password || !!type;
    if (secure && (password.length < 8 || password.length > 64)) return { error: 'QR code Wi-Fi sans mot de passe valable' };
    return { ssid, password: secure ? password : '', secure, type: /SAE|WPA3/.test(type) ? 'SAE' : secure ? 'WPA' : '', hidden: /^true$/i.test(f.H || '') };
  }

  // images analysées tour à tour : tout le champ en petit, ou le centre (le cadre) avec plus de détails. Réduire l'image
  // efface le bruit de la caméra : en grand, jsQR ne trouve plus rien et met plus d'une seconde.
  const LOOKS = [{ size: 640 }, { size: 500, center: true }, { size: 480 }];
  // Ouvre la caméra dans <video> et cherche un QR code jusqu'à onText(texte) === true ou stop().
  // Rend { stop(), next() (caméra suivante), cameras }. Erreurs de caméra : exception de getUserMedia.
  async function start(video, onText) {
    let stream = null, stopped = false, timer = 0, devices = [], id = null;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let turn = 0;
    const close = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; video.srcObject = null; };
    async function open(deviceId) {
      close();
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'environment' }), width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (stopped) return s.getTracks().forEach((t) => t.stop()); // écran fermé pendant l'ouverture de la caméra
      stream = s;
      const set = s.getVideoTracks()[0].getSettings();
      id = set.deviceId;
      // caméra tournée vers soi : affichée en miroir, comme un miroir (l'image analysée, elle, n'est pas retournée)
      video.classList.toggle('mirror', set.facingMode !== 'environment');
      video.srcObject = s;
      await video.play().catch(() => {});
    }
    function look() {
      if (stopped) return;
      const w = video.videoWidth, h = video.videoHeight;
      if (stream && w && h) {
        const view = LOOKS[turn++ % LOOKS.length], m = Math.min(w, h);
        const [sw, sh] = view.center ? [m, m] : [w, h];
        const k = Math.min(1, view.size / Math.max(sw, sh));
        canvas.width = Math.round(sw * k); canvas.height = Math.round(sh * k);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(video, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
        const code = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
        if (code) {
          // accents mal déclarés par certains générateurs : texte vide, relu en latin-1
          const text = code.data || String.fromCharCode(...code.binaryData);
          if (text && onText(text) === true) return stop();
        }
      }
      timer = setTimeout(look, 80);
    }
    function stop() { stopped = true; clearTimeout(timer); close(); }
    await open(null);
    if (!stopped) {
      devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      look();
    }
    return {
      stop,
      get cameras() { return devices.length; },
      async next() {
        const i = devices.findIndex((d) => d.deviceId === id);
        if (!stopped && devices.length > 1) await open(devices[(i + 1) % devices.length].deviceId);
      },
    };
  }
  // message pour une erreur de getUserMedia
  function cameraError(e) {
    if (['NotFoundError', 'OverconstrainedError'].includes(e?.name)) return 'Aucune caméra trouvée. Branche une webcam puis réessaie.';
    if (e?.name === 'NotAllowedError') return 'Windows bloque l’accès à la caméra.';
    if (['NotReadableError', 'AbortError'].includes(e?.name)) return 'La caméra est déjà utilisée par une autre application.';
    return 'Caméra indisponible';
  }
  return { parse, start, cameraError };
})();
if (typeof module !== 'undefined') module.exports = WifiQr;
