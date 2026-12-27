// Lecture des métadonnées (nom, éditeur, version, icône, title ID) d'un fichier .nsp
// à l'aide des clés de l'émulateur (prod.keys). Tout se fait en local, en lecture seule.
const fs = require('fs');
const crypto = require('crypto');

function loadKeys(file) {
  const keys = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([\w]+)\s*=\s*([0-9a-fA-F]+)\s*$/);
    if (m) keys[m[1].toLowerCase()] = Buffer.from(m[2], 'hex');
  }
  return keys;
}

function readAt(fd, pos, len) {
  const b = Buffer.alloc(len);
  const n = fs.readSync(fd, b, 0, len, pos);
  return b.subarray(0, n);
}

// Conteneur PFS0 (le .nsp lui-même) : liste des fichiers avec leur position
function readPfs0(fd, base = 0) {
  const h = readAt(fd, base, 0x10);
  if (h.toString('ascii', 0, 4) !== 'PFS0') return null;
  const count = h.readUInt32LE(4), strSize = h.readUInt32LE(8);
  const table = readAt(fd, base + 0x10, count * 0x18 + strSize);
  const strings = table.subarray(count * 0x18);
  const dataStart = base + 0x10 + count * 0x18 + strSize;
  const files = [];
  for (let i = 0; i < count; i++) {
    const e = table.subarray(i * 0x18);
    const nameOff = e.readUInt32LE(16);
    const name = strings.toString('utf8', nameOff, strings.indexOf(0, nameOff));
    files.push({ name, offset: dataStart + Number(e.readBigUInt64LE(0)), size: Number(e.readBigUInt64LE(8)) });
  }
  return files;
}

const ecbDecrypt = (key, data) => {
  const d = crypto.createDecipheriv('aes-128-ecb', key, null);
  d.setAutoPadding(false);
  return Buffer.concat([d.update(data), d.final()]);
};
const ecbEncrypt = (key, data) => {
  const c = crypto.createCipheriv('aes-128-ecb', key, null);
  c.setAutoPadding(false);
  return Buffer.concat([c.update(data), c.final()]);
};

// En-tête NCA : AES-128-XTS par secteurs de 0x200, tweak = numéro de secteur en big-endian.
// Implémenté à la main sur AES-ECB (la crypto d'Electron ne fournit pas XTS).
function decryptNcaHeader(enc, headerKey) {
  const k1 = headerKey.subarray(0, 16), k2 = headerKey.subarray(16, 32);
  const out = Buffer.alloc(enc.length);
  for (let s = 0; s * 0x200 < enc.length; s++) {
    const sector = enc.subarray(s * 0x200, (s + 1) * 0x200);
    const tweak = Buffer.alloc(16);
    tweak.writeBigUInt64BE(BigInt(s), 8);
    let t = ecbEncrypt(k2, tweak);
    const tweaks = Buffer.alloc(sector.length);
    for (let j = 0; j < sector.length; j += 16) {
      t.copy(tweaks, j);
      // multiplication par alpha dans GF(2^128) (convention little-endian de XTS)
      const next = Buffer.alloc(16);
      let carry = 0;
      for (let i = 0; i < 16; i++) {
        next[i] = ((t[i] << 1) | carry) & 0xff;
        carry = t[i] >> 7;
      }
      if (carry) next[0] ^= 0x87;
      t = next;
    }
    const x = Buffer.alloc(sector.length);
    for (let i = 0; i < sector.length; i++) x[i] = sector[i] ^ tweaks[i];
    const d = ecbDecrypt(k1, x);
    for (let i = 0; i < sector.length; i++) out[s * 0x200 + i] = d[i] ^ tweaks[i];
  }
  return out;
}

// Lecture déchiffrée (AES-CTR) d'une plage d'une section NCA
function ctrRead(fd, ncaOffset, absOffset, len, key, ctrHigh) {
  const start = absOffset - (absOffset % 16);
  const skip = absOffset - start;
  const enc = readAt(fd, ncaOffset + start, len + skip);
  const iv = Buffer.alloc(16);
  ctrHigh.copy(iv, 0);
  iv.writeBigUInt64BE(BigInt(start / 16), 8);
  const d = crypto.createDecipheriv('aes-128-ctr', key, iv);
  return Buffer.concat([d.update(enc), d.final()]).subarray(skip, skip + len);
}

function titleKeyFor(fd, files, rightsId, keys, rev) {
  const tik = files.find((f) => f.name.toLowerCase() === rightsId.toString('hex') + '.tik');
  const kek = keys['titlekek_' + rev.toString(16).padStart(2, '0')];
  if (!tik || !kek) return null;
  const t = readAt(fd, tik.offset, Math.min(tik.size, 0x400));
  // signature RSA-2048 (0x10004) : données du ticket à 0x140, clé de titre à +0x40
  const encKey = t.subarray(0x180, 0x190);
  return ecbDecrypt(kek, encKey);
}

function readNacp(buf) {
  // 16 langues de 0x300 octets : nom (0x200) puis éditeur (0x100)
  const entry = (i) => ({
    name: buf.toString('utf8', i * 0x300, i * 0x300 + 0x200).replace(/\0.*$/s, '').trim(),
    publisher: buf.toString('utf8', i * 0x300 + 0x200, i * 0x300 + 0x300).replace(/\0.*$/s, '').trim(),
  });
  // français (3), français canadien (9), anglais US (0), puis la première langue remplie
  const order = [3, 9, 0, 1, ...Array.from({ length: 16 }, (_, i) => i)];
  const lang = order.map(entry).find((e) => e.name) || { name: '', publisher: '' };
  return {
    name: lang.name,
    nameEn: entry(0).name || entry(1).name,
    publisher: lang.publisher,
    version: buf.toString('utf8', 0x3060, 0x3070).replace(/\0.*$/s, '').trim(),
    titleId: buf.readBigUInt64LE(0x3038).toString(16).padStart(16, '0'),
  };
}

function nspMeta(file, keysFile) {
  const keys = loadKeys(keysFile);
  if (!keys.header_key) throw new Error('header_key absent de prod.keys');
  const fd = fs.openSync(file, 'r');
  try {
    const files = readPfs0(fd);
    if (!files) return null;
    for (const f of files.filter((x) => /\.nca$/i.test(x.name))) {
      const h = decryptNcaHeader(readAt(fd, f.offset, 0xc00), keys.header_key);
      if (!['NCA3', 'NCA2'].includes(h.toString('ascii', 0x200, 0x204))) continue;
      if (h[0x205] !== 2) continue; // 2 = Control (nom + icônes)
      const gen = Math.max(h[0x206], h[0x220]);
      const rev = gen > 0 ? gen - 1 : 0;
      const rightsId = h.subarray(0x230, 0x240);

      let key;
      if (rightsId.some((b) => b)) {
        key = titleKeyFor(fd, files, rightsId, keys, rev);
      } else {
        const kak = keys['key_area_key_application_' + rev.toString(16).padStart(2, '0')];
        if (kak) key = ecbDecrypt(kak, h.subarray(0x300, 0x340)).subarray(0x20, 0x30);
      }
      if (!key) return null;

      // Section 0 = RomFS
      const sectionStart = h.readUInt32LE(0x240) * 0x200;
      const fsh = h.subarray(0x400, 0x600);
      if (fsh[0x4] !== 3) continue; // chiffrement CTR attendu
      const ctrHigh = Buffer.from(fsh.subarray(0x140, 0x148)).reverse();
      // IVFC : le niveau 6 contient la RomFS
      const lvl = fsh.subarray(0x8 + 0x10 + 5 * 0x18);
      const romfs = sectionStart + Number(lvl.readBigUInt64LE(0));
      const rd = (off, len) => ctrRead(fd, f.offset, romfs + off, len, key, ctrHigh);

      const rh = rd(0, 0x50);
      const fileMetaOff = Number(rh.readBigUInt64LE(0x38)), fileMetaSize = Number(rh.readBigUInt64LE(0x40));
      const dataOff = Number(rh.readBigUInt64LE(0x48));
      const meta = rd(fileMetaOff, fileMetaSize);
      const entries = {};
      for (let p = 0; p + 0x20 <= meta.length; ) {
        const nameLen = meta.readUInt32LE(p + 0x1c);
        const name = meta.toString('utf8', p + 0x20, p + 0x20 + nameLen);
        entries[name] = { off: Number(meta.readBigUInt64LE(p + 0x8)), size: Number(meta.readBigUInt64LE(p + 0x10)) };
        p += 0x20 + Math.ceil(nameLen / 4) * 4;
      }
      const nacpE = entries['control.nacp'];
      if (!nacpE) return null;
      const info = readNacp(rd(dataOff + nacpE.off, nacpE.size));
      const iconName = ['icon_French.dat', 'icon_AmericanEnglish.dat', ...Object.keys(entries).filter((n) => /^icon_.*\.dat$/.test(n))].find((n) => entries[n]);
      if (iconName) info.icon = rd(dataOff + entries[iconName].off, entries[iconName].size);
      return info;
    }
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

module.exports = { nspMeta };
