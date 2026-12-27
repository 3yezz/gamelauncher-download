// Lecteur du streaming direct d'une console : image et son en WebRTC, manette et clavier vers la console.
// Canaux et format des paquets repris de Greenlight (MIT, Copyright (c) 2019 UnknownSKL), voir THIRD-PARTY.txt
const $ = (q) => document.querySelector(q);
const mode = new URLSearchParams(location.search).get('mode');
const cloud = mode === 'cloud', online = mode === 'online';
if (!cloud) {
  $('#web').textContent = online ? 'Revenir au mode normal' : 'Essayer en ligne';
  if (online) $('#retry').textContent = 'Réessayer en ligne';
}
if (cloud) document.body.classList.add('cloud');
const STEPS = { online: 'Recherche de votre console via le compte Xbox…', catalog: 'Recherche du jeu dans votre catalogue Xbox…', cloud: 'Préparation du jeu…', queue: 'En file d’attente sur Xbox Cloud Gaming…', account: 'Connexion à votre compte Xbox…', console: 'La console prépare la session…', link: 'Ouverture du flux vidéo…' };
const PROGRESS = { online: 30, catalog: 30, cloud: 45, queue: 55, account: 15, console: 45, link: 80 }; // avancement affiché à chaque étape
let pc = null, input = null, control = null, message = null;
let monitor;
const peak = { requestsSent: 0, responsesReceived: 0, requestsReceived: 0 };
let network = '', signalState = 'initialisation';
const localFirst = mode === 'home' && stream.embeddedRemote && new URLSearchParams(location.search).get('fallback') === 'online';
let startupTimeout, videoStarted = false;
let connected = false, over = false, watchdog = null;

// ---------- Écran d'attente et d'erreur ----------
function waiting(text, overlay = false) {
  $('#panel').hidden = false;
  $('#panel').className = overlay ? 'over' : '';
  $('#title').textContent = overlay ? 'Reconnexion…' : cloud ? 'Xbox Cloud Gaming' : online ? 'Connexion en ligne à la console…' : 'Connexion à la console…';
  const step = Object.keys(STEPS).find((s) => STEPS[s] === text);
  if (step) $('#bar i').style.width = `${PROGRESS[step]}%`;
  $('#text').textContent = text;
}
async function failed(title, text) {
  if (over) return;
  over = true;
  clearTimeout(startupTimeout);
  clearInterval(monitor);
  clearTimeout(watchdog);
  clearInterval(timer);
  pc?.close();
  if (localFirst && !videoStarted) {
    waiting('Connexion locale indisponible. Connexion directe par Internet…');
    try { await stream.retry(true); return; }
    catch { text = 'Impossible de démarrer la connexion par Internet.'; }
  }
  stream.close();
  $('#panel').hidden = false;
  $('#panel').className = 'err';
  $('#title').textContent = title;
  $('#text').textContent = text;
  document.body.classList.remove('idle');
  $('#retry').focus();
}
$('#retry').onclick = () => location.reload();
$('#web').onclick = async () => {
  if (cloud) return stream.web();
  $('#web').disabled = $('#retry').disabled = true;
  try { await stream.retry(!online); }
  catch (e) {
    $('#web').disabled = $('#retry').disabled = false;
    $('#text').textContent = cleanErr(e);
  }
};
if (online && stream.embeddedRemote) {
  const button = document.createElement('button');
  button.textContent = 'Lecteur Xbox intégré';
  button.onclick = async () => {
    const buttons = document.querySelectorAll('#acts button');
    buttons.forEach(b => b.disabled = true);
    try { await stream.web(); }
    catch {
      buttons.forEach(b => b.disabled = false);
      $('#text').textContent = 'Impossible de démarrer la connexion par Internet.';
      button.focus();
    }
  };
  $('#web').before(button);
}
$('#quit').onclick = () => window.close();
const cleanErr = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '');
stream.onStep((s) => { if (!over) waiting(STEPS[s] || ''); });

// ---------- Connexion ----------
async function start() {
  waiting(STEPS.account);
  await stream.open();
  if (over) return;
  waiting(STEPS.link);
  // STUN sert uniquement à découvrir le port et l’adresse publics du Mac.
  pc = new RTCPeerConnection(online ? { bundlePolicy: 'max-bundle', iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] } : {});
  const channel = (name, protocol) => {
    const c = pc.createDataChannel(name, { ordered: true, protocol });
    c.binaryType = 'arraybuffer';
    return c;
  };
  channel('chat', 'chatV1'); // attendu par la console, même sans micro
  control = channel('control', 'controlV1');
  input = channel('input', '1.0');
  message = channel('message', 'messageV1');
  message.onopen = () => sendJson(message, { type: 'Handshake', version: 'messageV1', id: crypto.randomUUID(), cv: '0' });
  message.onmessage = (e) => onMessage(JSON.parse(textOf(e.data)));
  input.onmessage = (e) => onInput(new DataView(e.data));

  pc.addTransceiver('audio', { direction: 'sendrecv' });
  pc.addTransceiver('video', { direction: 'recvonly' }).setCodecPreferences(videoCodecs());
  pc.ontrack = (e) => { $(e.track.kind === 'video' ? '#video' : '#audio').srcObject = new MediaStream([e.track]); };
  pc.onconnectionstatechange = () => {
    if (over) return;
    if (pc.connectionState === 'connected') { connected = true; stream.connected(); showVideo(); }
    if (pc.connectionState === 'disconnected') waiting('La connexion au jeu est instable.', true);
    if (pc.connectionState === 'failed') lost();
  };
  const local = [];
  const gathered = new Promise((done) => {
    pc.onicecandidate = (e) => (e.candidate ? local.push(e.candidate.toJSON()) : done());
    setTimeout(done, online ? 7000 : 3000);
  });
  const offer = await pc.createOffer();
  offer.sdp = offer.sdp.replace('useinbandfec=1', 'useinbandfec=1; stereo=1');
  await pc.setLocalDescription(offer);
  // En ligne, annoncer les candidats publics dès la première offre.
  if (online) await gathered;
  if (over) return;
  await pc.setRemoteDescription({ type: 'answer', sdp: await stream.offer(online ? pc.localDescription.sdp : offer.sdp) });
  await gathered;
  if (over) return;
  const remote = await stream.ice(local.map(({ candidate, sdpMid, sdpMLineIndex }) => ({ candidate, sdpMid, sdpMLineIndex })));
  const v4 = remote.filter(c => /^\d+\./.test(c.candidate.split(/\s+/)[4])).length;
  const reflexive = local.filter(c => c.candidate.includes(' typ srflx')).length;
  const relays = remote.filter(c => c.candidate.includes(' typ relay')).length;
  let accepted = 0;
  async function add(list) {
    for (const c of list) {
      if (over) return;
      try {
        await pc.addIceCandidate(c);
        accepted++;
      } catch {
        // Certains serveurs renvoient un identifiant de piste différent de celui négocié.
        try { await pc.addIceCandidate({candidate:c.candidate, sdpMLineIndex:0}); accepted++; } catch {}
      }
    }
    network = `IPv4 Xbox ${v4} · IPv6 ${remote.length-v4} · STUN Mac ${reflexive} · relais ${relays} · acceptées ${accepted}`;
  }
  // En max-bundle, toutes les pistes utilisent le premier transport négocié.
  const mid = pc.localDescription.sdp.match(/^a=group:BUNDLE (\S+)/m)?.[1];
  if (online) monitor = setInterval(sampleIce, 500);
  await add(online && mid ? remote.map(c => ({candidate:c.candidate, sdpMid:mid})) : remote);
  if (!over && (!connected || !$('#video').videoWidth)) {
    watchdog = setTimeout(lost, 30000);
  }
}
// Chromium peut retirer les paires ICE avant le dernier relevé.
async function sampleIce() {
  try {
    const stats = await pc.getStats();
    const pairs = [...stats.values()].filter(s => s.type === 'candidate-pair');
    for (const key of Object.keys(peak)) {
      peak[key] = Math.max(peak[key], pairs.reduce((n, p) => n + (p[key] || 0), 0));
    }
  } catch {}
}
async function lost() {
  if (over) return;
  await sampleIce();
  if (over || (pc.connectionState === 'connected' && $('#video').videoWidth)) return;
  network += ' · essais ' + peak.requestsSent + ' · réponses ' + peak.responsesReceived + ' · entrants ' + peak.requestsReceived;
  const detail = connected ? 'Le lecteur ne reçoit plus d’image.' :
    'La session Xbox est ouverte, mais la liaison réseau n’a pas abouti.';
  const state = pc ? [pc.iceConnectionState, pc.connectionState, signalState].join(' / ') : '';
  failed(connected ? 'Connexion perdue' : 'Connexion impossible', detail + ' ' + network + ' · ' + state);
}
// H.264 d'abord (décodé par la carte graphique), profil « main » en premier, comme Greenlight
function videoCodecs() {
  const rank = (c) => {
    if (!/h264/i.test(c.mimeType)) return 4;
    const i = ['4d', '42e', '420'].findIndex((p) => c.sdpFmtpLine?.includes(`profile-level-id=${p}`));
    return i < 0 ? 3 : i;
  };
  return RTCRtpReceiver.getCapabilities('video').codecs
    .filter((c) => /h264|vp8|vp9|ulpfec|flexfec/i.test(c.mimeType) && rank(c) !== 3)
    .sort((a, b) => rank(a) - rank(b));
}
function showVideo() {
  if ($('#video').videoWidth) {
    clearInterval(monitor);
    clearTimeout(watchdog);
    $('#panel').hidden = true;
  }
}
$('#video').addEventListener('resize', () => { if (connected && !over) showVideo(); });

// ---------- Messages ----------
const textOf = (d) => (typeof d === 'string' ? d : new TextDecoder().decode(d));
const sendRaw = (ch, data) => { if (ch?.readyState === 'open') ch.send(data); };
const sendJson = (ch, o) => sendRaw(ch, new TextEncoder().encode(JSON.stringify(o)));
const notify = (target, content) => sendJson(message, { type: 'Message', content: JSON.stringify(content), id: crypto.randomUUID(), target, cv: '' });
function onMessage(m) {
  if (m.type === 'HandshakeAck') {
    signalState = 'accord reçu';
    return ready();
  }
  if (m.target === '/streaming/sessionLifetimeManagement/serverInitiatedDisconnect') {
    sendJson(message, { type: 'TransactionComplete', content: JSON.stringify(''), id: m.id, cv: '' });
    failed('Session terminée', 'La session de streaming est terminée.');
  }
}
let started = false;
function ready() {
  if (over || started) return;
  if (control.readyState !== 'open' || input.readyState !== 'open') {
    setTimeout(ready, 100);
    return;
  }
  started = true;
  signalState = 'canaux ouverts';
  sendJson(control, { message: 'authorizationRequest', accessKey: '4BDB3609-C1F1-4195-9B37-FEFF45DA8B8E' });
  padState(0, true);
  padState(0, false);
  startInput();
  notify('/streaming/systemUi/configuration', { version: [0, 2, 0], systemUis: [] });
  notify('/streaming/properties/clientappinstallidchanged', { clientAppInstallId: crypto.randomUUID() });
  notify('/streaming/characteristics/orientationchanged', { orientation: 0 });
  notify('/streaming/characteristics/touchinputenabledchanged', { touchInputEnabled: false });
  notify('/streaming/characteristics/clientdevicecapabilities', {});
  notify('/streaming/characteristics/dimensionschanged', {
    horizontal: 1920, vertical: 1080, preferredWidth: 1920, preferredHeight: 1080,
    safeAreaLeft: 0, safeAreaTop: 0, safeAreaRight: 1920, safeAreaBottom: 1080, supportsCustomResolution: true,
  });
}

// ---------- Manette et clavier ----------
// slots[n] : numéro de la manette du PC qui pilote la manette n de la console.
// La manette 0 existe toujours : le clavier la pilote aussi.
const slots = [null, null, null, null];
const added = [false, false, false, false];
const padState = (gamepadIndex, wasAdded) => sendJson(control, { message: 'gamepadChanged', gamepadIndex, wasAdded });
const KEYS = { // touche → bouton (numérotation « standard » du navigateur)
  Enter: 0, Escape: 1, Backspace: 1, x: 2, y: 3, q: 4, e: 5, w: 6, r: 7, v: 8, m: 9, l: 10, o: 11,
  ArrowUp: 12, ArrowDown: 13, ArrowLeft: 14, ArrowRight: 15, n: 16, Home: 16,
};
// valeur de chaque bouton dans le paquet ; les gâchettes (6 et 7) sont envoyées à part
const BITS = [16, 32, 64, 128, 4096, 8192, 0, 0, 8, 4, 16384, 32768, 256, 512, 1024, 2048, 2];
const isTrigger = (i) => i === 6 || i === 7;
const keys = new Set();
const keyOf = (e) => KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
addEventListener('keydown', (e) => {
  const b = keyOf(e);
  if (over || b === undefined || e.ctrlKey || e.altKey || e.metaKey) return;
  e.preventDefault();
  keys.add(b);
});
addEventListener('keyup', (e) => keys.delete(keyOf(e)));
addEventListener('blur', () => keys.clear());

let windowActive;
const inputActive = () => windowActive ?? document.hasFocus();
stream.onActive(active => {
  windowActive = active;
  if (!active) keys.clear();
});
const DEAD = 0.08;
const axis = (v = 0) => (Math.abs(v) < DEAD ? 0 : Math.round(Math.max(-1, Math.min(1, (v - Math.sign(v) * DEAD) / (1 - DEAD))) * 32767));
function readPad(n, pad) {
  const f = { n, buttons: 0, axes: [0, 0, 0, 0], triggers: [0, 0] };
  if (!inputActive()) return f; // plusieurs consoles à l'écran : seule la fenêtre active est pilotée
  const press = (i, v) => {
    if (isTrigger(i)) f.triggers[i - 6] = Math.max(f.triggers[i - 6], Math.round(v * 65535));
    else if (v > 0) f.buttons |= BITS[i] || 0;
  };
  if (pad) {
    pad.buttons.forEach((b, i) => press(i, isTrigger(i) ? b.value : Number(b.pressed)));
    const [lx, ly, rx, ry] = pad.axes;
    f.axes = [axis(lx), -axis(ly), axis(rx), -axis(ry)];
  }
  if (n === 0) for (const k of keys) press(k, 1);
  return f;
}
function syncSlots(pads) {
  for (let n = 0; n < 4; n++) if (slots[n] !== null && !pads.some((p) => p.index === slots[n])) slots[n] = null;
  for (const p of pads) {
    const free = slots.indexOf(null);
    if (free >= 0 && !slots.includes(p.index)) slots[free] = p.index;
  }
  for (let n = 0; n < 4; n++) {
    const want = n === 0 || slots[n] !== null;
    if (want !== added[n]) { added[n] = want; padState(n, want); }
  }
}
// Paquet : type (u16), numéro (u32), heure (f64), puis images affichées (28 octets) et manettes (23 octets)
let seq = 0, timer = null, sentAt = 0, sentKey = '', frames = [];
function packet(pads) {
  const shown = frames;
  frames = [];
  const v = new DataView(new ArrayBuffer(14 + (shown.length ? 1 + 28 * shown.length : 0) + (pads.length ? 1 + 23 * pads.length : 0)));
  const now = performance.now();
  v.setUint16(0, (shown.length ? 1 : 0) | (pads.length ? 2 : 0), true);
  v.setUint32(2, ++seq, true);
  v.setFloat64(6, now, true);
  let o = 14;
  if (shown.length) {
    v.setUint8(o++, shown.length);
    for (const f of shown) {
      [...f, now, now].forEach((x, i) => v.setUint32(o + i * 4, x || 0, true));
      o += 28;
    }
  }
  if (pads.length) {
    v.setUint8(o++, pads.length);
    for (const p of pads) {
      v.setUint8(o, p.n);
      v.setUint16(o + 1, p.buttons, true);
      p.axes.forEach((a, i) => v.setInt16(o + 3 + i * 2, a, true));
      p.triggers.forEach((t, i) => v.setUint16(o + 11 + i * 2, t, true));
      v.setUint32(o + 15, 1, true);
      v.setUint32(o + 19, 1, false);
      o += 23;
    }
  }
  return v;
}
function startInput() {
  if (timer) return;
  const hello = new DataView(new ArrayBuffer(15)); // présentation du client (type 8), un point de contact
  hello.setUint16(0, 8, true);
  hello.setFloat64(6, performance.now(), true);
  hello.setUint8(14, 1);
  sendRaw(input, hello);
  let lastPadStatus, pressedUntil = 0;
  timer = setInterval(() => {
    const pads = Array.from(navigator.getGamepads?.() || []).filter(p => p?.connected);
    syncSlots(pads);
    const state = added.flatMap((on, n) => (on ? [readPad(n, pads.find((p) => p.index === slots[n]))] : []));
    const key = JSON.stringify(state);
    const now = performance.now();
    if (key === sentKey && now - sentAt < 33) return; // rien de changé : un rappel toutes les 33 ms suffit
    sentKey = key;
    sentAt = now;
    if (input.readyState !== 'open') return;
    sendRaw(input, packet(state));
    if (pads.length && state.some(p => p.buttons || p.axes.some(Boolean) || p.triggers.some(Boolean))) pressedUntil = now + 350;
    const status = !inputActive() ? 'paused' : !pads.length ? 'missing' : now < pressedUntil ? 'pressed' : 'idle';
    if (status !== lastPadStatus) {
      lastPadStatus = status;
      stream.pad(status);
    }
  }, 8);
  // la console suit les images réellement affichées
  const video = $('#video');
  const onFrame = (_now, d) => {
    if (frames.length < 30) frames.push([d.rtpTimestamp, d.receiveTime, d.receiveTime, d.expectedDisplayTime, d.expectedDisplayTime]);
    if (!over) video.requestVideoFrameCallback(onFrame);
  };
  video.requestVideoFrameCallback(onFrame);
}
function onInput(v) {
  if (v.getUint8(0) !== 128 || v.byteLength < 13 || !inputActive()) return; // 128 : vibration
  const pad = navigator.getGamepads()[slots[v.getUint8(3)] ?? -1];
  pad?.vibrationActuator?.playEffect('dual-rumble', {
    startDelay: v.getUint16(10, true), duration: Math.min(5000, v.getUint16(8, true)),
    strongMagnitude: Math.min(1, v.getUint8(4) / 100), weakMagnitude: Math.min(1, v.getUint8(5) / 100),
  }).catch(() => {});
}

// Écran d'erreur à la manette : gauche/droite pour choisir, A pour valider, B pour fermer
let held = 0; // un bouton déjà enfoncé à l'arrivée ne compte pas
setInterval(() => {
  if (!over || $('#panel').className !== 'err' || !document.hasFocus()) return;
  const p = navigator.getGamepads().find((x) => x);
  const b = [0, 1, 14, 15].find((i) => p?.buttons[i]?.pressed);
  if (b === held) return;
  held = b;
  const all = [...document.querySelectorAll('#acts button')];
  const i = Math.max(0, all.indexOf(document.activeElement));
  if (b === 0) all[i].click();
  if (b === 1) window.close();
  if (b === 14 || b === 15) all[(i + (b === 15 ? 1 : -1) + all.length) % all.length].focus();
}, 60);
let idle = null;
addEventListener('mousemove', () => {
  document.body.classList.remove('idle');
  clearTimeout(idle);
  idle = setTimeout(() => { if (!over) document.body.classList.add('idle'); }, 2500);
});

if (localFirst) {
  const video = $('#video');
  video.addEventListener('playing', () => {
    videoStarted = true;
    clearTimeout(startupTimeout);
  }, { once: true });
  startupTimeout = setTimeout(() => failed('Connexion impossible', 'Délai de connexion locale dépassé.'), 25000);
}
start().catch((e) => failed('Connexion impossible', cleanErr(e)));
