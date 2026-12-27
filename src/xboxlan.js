// Consoles Xbox du réseau local : découverte et réveil (protocole SmartGlass, UDP 5050, messages en clair).
// Le flux vidéo, lui, passe par le Jouer à distance officiel (play.xbox.com/remoteplay/<identifiant>).
const dgram = require('dgram');
const os = require('os');
const { X509Certificate } = require('crypto');

const PORT = 5050;
const MULTICAST = '239.255.255.250';
const LIVE_ID = /^[0-9A-F]{16}$/i;

// Demande de présence : type DD00, 10 octets, version 0 ; drapeaux 0, client Android (8), versions 0 à 2
const DISCOVERY = Buffer.from('dd00000a000000000000000800000002', 'hex');

// Réveil : type DD02, identifiant de la console (longueur, texte, zéro final)
function powerOnPacket(liveId) {
  const id = Buffer.from(liveId, 'ascii');
  const b = Buffer.alloc(6 + 2 + id.length + 1);
  b.writeUInt16BE(0xdd02, 0);
  b.writeUInt16BE(id.length + 3, 2);
  b.writeUInt16BE(id.length, 6);
  id.copy(b, 8);
  return b;
}

// Réponse DD01 → { liveId, name, uuid, ip }, ou null si le message est incomplet ou vient d'autre chose
function parseResponse(b, ip) {
  try {
    if (b.readUInt16BE(0) !== 0xdd01) return null;
    let o = 12; // en-tête (6), drapeaux (4), type (2)
    const str = () => {
      const n = b.readUInt16BE(o);
      const s = b.toString('utf8', o + 2, o + 2 + n);
      o += n + 3;
      return s;
    };
    const name = str();
    const uuid = str();
    o += 4; // dernière erreur
    const n = b.readUInt16BE(o);
    const cert = new X509Certificate(b.subarray(o + 2, o + 2 + n));
    const liveId = cert.subject.match(/CN=([^\s,]+)/)?.[1];
    if (!LIVE_ID.test(liveId || '')) return null;
    return { liveId: liveId.toUpperCase(), name: name || 'Xbox', uuid, ip };
  } catch {
    return null;
  }
}

// Cartes réseau IPv4 du PC, avec leur adresse de diffusion
function lanInterfaces() {
  return Object.values(os.networkInterfaces()).flat()
    .filter((i) => i.family === 'IPv4' && !i.internal)
    .map((i) => {
      const mask = i.netmask.split('.').map(Number);
      return { address: i.address, broadcast: i.address.split('.').map((x, k) => (Number(x) & mask[k]) | (~mask[k] & 255)).join('.') };
    });
}

// Envoie les paquets de `packets()` sur toutes les cartes, toutes les `every` ms pendant `ms`.
// S'arrête dès que onConsole(console) renvoie true.
function exchange({ packets, ips = [], ms, every, onConsole }) {
  return new Promise((resolve) => {
    const socks = new Set();
    let timer = null;
    const finish = () => {
      clearTimeout(timer);
      for (const s of socks) { clearInterval(s.repeat); s.close(); }
      socks.clear();
      resolve();
    };
    for (const itf of lanInterfaces()) {
      const s = dgram.createSocket('udp4');
      socks.add(s);
      s.on('error', () => { // carte indisponible : on continue avec les autres
        if (!socks.delete(s)) return;
        clearInterval(s.repeat);
        s.close();
      });
      s.on('message', (b, r) => {
        const c = parseResponse(b, r.address);
        if (c && socks.has(s) && onConsole(c)) finish();
      });
      s.bind(0, itf.address, () => {
        if (!socks.has(s)) return;
        s.setBroadcast(true);
        const targets = new Set(['255.255.255.255', itf.broadcast, MULTICAST, ...ips]);
        const shout = () => { for (const p of packets()) for (const t of targets) s.send(p, PORT, t, () => {}); };
        shout();
        s.repeat = setInterval(shout, every);
      });
    }
    timer = setTimeout(finish, ms);
  });
}

// Consoles qui répondent sur le réseau ; ips : dernières adresses connues, interrogées aussi directement
async function discover({ ms = 2000, ips = [] } = {}) {
  const found = new Map();
  await exchange({ packets: () => [DISCOVERY], ips, ms, every: 500, onConsole: (c) => { found.set(c.liveId, c); } });
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// Réveille la console et attend qu'elle réponde ; null si elle reste muette
async function wake(liveId, { ip, ms = 45000 } = {}) {
  if (!LIVE_ID.test(liveId || '')) throw new Error('Identifiant de console invalide');
  let up = null;
  await exchange({
    packets: () => [powerOnPacket(liveId), DISCOVERY], ips: ip ? [ip] : [], ms, every: 1000,
    onConsole: (c) => { if (c.liveId !== liveId.toUpperCase()) return false; up = c; return true; },
  });
  return up;
}

module.exports = { discover, wake, parseResponse, powerOnPacket };
