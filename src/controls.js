// Configuration des touches des émulateurs (PCSX2, Dolphin, VisualBoyAdvance-M, lichii)
// Une commande = une touche du clavier et/ou un bouton de manette, écrits directement
// dans le fichier de configuration de l'émulateur, dans son propre format.
//
// Liaison abstraite :
//   clavier : { key: 'A' | '0' | 'ArrowUp' | 'Enter' | ..., scan?: 'KeyQ' }  (scan = touche physique)
//   manette : { b: n }  bouton n de la disposition standard (0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 6 LT, 7 RT,
//             8 View, 9 Menu, 10 L3, 11 R3, 12-15 croix ↑↓←→, 16 Xbox)
//             { a: n, d: '+' | '-' }  axe n (0 stick G X, 1 stick G Y (+ = bas), 2 stick D X, 3 stick D Y)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

// ---------- Touches du clavier ----------
// label, VBA-M (wx), PCSX2 (nom Qt), lichii (code Qt), Dolphin (DirectInput)
const KEYS = {
  ArrowUp: ['↑', 'UP', 'Up', 0x01000013, 'UP'],
  ArrowDown: ['↓', 'DOWN', 'Down', 0x01000015, 'DOWN'],
  ArrowLeft: ['←', 'LEFT', 'Left', 0x01000012, 'LEFT'],
  ArrowRight: ['→', 'RIGHT', 'Right', 0x01000014, 'RIGHT'],
  Enter: ['Entrée', 'ENTER', 'Return', 0x01000004, 'RETURN'],
  Space: ['Espace', 'SPACE', 'Space', 0x20, 'SPACE'],
  Backspace: ['Retour arrière', 'BACK', 'Backspace', 0x01000003, 'BACK'],
  Tab: ['Tab', 'TAB', 'Tab', 0x01000001, 'TAB'],
  ShiftLeft: ['Maj', 'SHIFT', 'Shift', 0x01000020, 'LSHIFT'],
  ShiftRight: ['Maj droite', 'SHIFT', 'Shift', 0x01000020, 'RSHIFT'],
  ControlLeft: ['Ctrl', 'CTRL', 'Control', 0x01000021, 'LCONTROL'],
  ControlRight: ['Ctrl droite', 'CTRL', 'Control', 0x01000021, 'RCONTROL'],
  AltLeft: ['Alt', 'ALT', 'Alt', 0x01000023, 'LMENU'],
};
for (let i = 1; i <= 12; i++) KEYS['F' + i] = ['F' + i, 'F' + i, 'F' + i, 0x01000030 + i - 1, 'F' + i];
for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') KEYS[c] = [c, c, c, c.charCodeAt(0), c];
const KI = { label: 0, vba: 1, qt: 2, qtCode: 3, di: 4 };
const keyField = (key, f) => KEYS[key]?.[KI[f]];
const keyFrom = (f, v) => Object.keys(KEYS).find((k) => String(KEYS[k][KI[f]]).toUpperCase() === String(v).toUpperCase());
const DI_EXTRA = { SHIFT: 'ShiftLeft', CTRL: 'ControlLeft', ALT: 'AltLeft', LMENU: 'AltLeft' };

// ---------- Manette ----------
const PAD_LABELS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3', 'Croix ↑', 'Croix ↓', 'Croix ←', 'Croix →', 'Xbox'];
const AXIS_LABELS = [['Stick G ←', 'Stick G →'], ['Stick G ↑', 'Stick G ↓'], ['Stick D ←', 'Stick D →'], ['Stick D ↑', 'Stick D ↓']];
const padLabel = (p) => (p.b != null ? PAD_LABELS[p.b] : AXIS_LABELS[p.a]?.[p.d === '+' ? 1 : 0]) || '?';
const RAW_LABELS = { 'Cursor Y-': 'Souris ↑', 'Cursor Y+': 'Souris ↓', 'Cursor X-': 'Souris ←', 'Cursor X+': 'Souris →', 'Click 0': 'Clic gauche', 'Click 1': 'Clic droit', 'Click 2': 'Clic molette' };
const rawLabel = (r) => { const c = r.replace(/`/g, '').replace(/^.*[/:](?=[^/:]+$)/, ''); return RAW_LABELS[c] || c.slice(0, 18); };
const bindLabel = (x) => (!x ? null : x.raw ? rawLabel(x.raw) :x.key ? keyField(x.key, 'label') || x.key : padLabel(x));
const isPad = (x) => x && (x.b != null || x.a != null);

// raccourcis des valeurs par défaut : nombre = bouton, 'a1-' = axe, texte = touche
function short(v) {
  if (v == null) return null;
  if (typeof v === 'number') return { b: v };
  if (v.startsWith('`')) return { raw: v }; // expression Dolphin telle quelle (ex. souris)
  const m = /^a(\d)([+-])$/.exec(v);
  return m ? { a: +m[1], d: m[2] } : { key: v };
}

// ---------- Formats des émulateurs ----------
const SDL_GC = [0, 1, 2, 3, 9, 10, null, null, 4, 6, 7, 8, 11, 12, 13, 14, 5]; // VBA-M (SDL GameController)
const HATS = { N: 12, S: 13, W: 14, E: 15 };

const VBA = {
  sep: 'vba',
  isKb: (t) => !/^Joy\d/i.test(t),
  enc(x) {
    if (x.key) return keyField(x.key, 'vba');
    if (x.b === 6) return 'Joy1-Axis4+';
    if (x.b === 7) return 'Joy1-Axis5+';
    if (x.b != null) return `Joy1-Button${SDL_GC[x.b]}`;
    return `Joy1-Axis${x.a}${x.d}`;
  },
  dec(t) {
    let m;
    if (this.isKb(t)) { const k = keyFrom('vba', t); return k ? { key: k } : null; }
    if ((m = /^Joy\d-Button(\d+)$/i.exec(t))) { const b = SDL_GC.indexOf(+m[1]); return b >= 0 ? { b } : null; }
    if ((m = /^Joy\d-Axis(\d)([+-])$/i.exec(t))) return +m[1] === 4 ? { b: 6 } : +m[1] === 5 ? { b: 7 } : { a: +m[1], d: m[2] };
    if ((m = /^Joy\d-Hat\d([NSWE])$/i.exec(t))) return { b: HATS[m[1].toUpperCase()] };
    return null;
  },
};

const PCSX2_PAD = ['FaceSouth', 'FaceEast', 'FaceWest', 'FaceNorth', 'LeftShoulder', 'RightShoulder', '+LeftTrigger', '+RightTrigger', 'Back', 'Start', 'LeftStick', 'RightStick', 'DPadUp', 'DPadDown', 'DPadLeft', 'DPadRight', 'Guide'];
const PCSX2_AXES = ['LeftX', 'LeftY', 'RightX', 'RightY'];
const PCSX2 = {
  sep: 'lines',
  isKb: (t) => /^Keyboard\//i.test(t),
  enc: (x) => (x.key ? `Keyboard/${keyField(x.key, 'qt')}` : x.b != null ? `SDL-0/${PCSX2_PAD[x.b]}` : `SDL-0/${x.d}${PCSX2_AXES[x.a]}`),
  dec(t) {
    let m;
    if ((m = /^Keyboard\/(.+)$/i.exec(t))) { const k = keyFrom('qt', m[1]); return k ? { key: k } : null; }
    if (!(m = /^\w+-\d+\/(.+)$/.exec(t))) return null;
    const b = PCSX2_PAD.indexOf(m[1]);
    if (b >= 0) return { b };
    const a = /^([+-])(\w+)$/.exec(m[1]);
    return a && PCSX2_AXES.includes(a[2]) ? { a: PCSX2_AXES.indexOf(a[2]), d: a[1] } : null;
  },
};

// Dolphin : manette écrite en XInput (manettes Xbox), clavier en DirectInput, toujours avec le nom
// complet du périphérique pour ne pas dépendre de la ligne « Device » de la section
const DOL_KB = 'DInput/0/Keyboard Mouse';
const DOL_PAD = 'XInput/0/Gamepad';
const XI = ['Button A', 'Button B', 'Button X', 'Button Y', 'Shoulder L', 'Shoulder R', 'Trigger L', 'Trigger R', 'Back', 'Start', 'Thumb L', 'Thumb R', 'Pad N', 'Pad S', 'Pad W', 'Pad E', 'Guide'];
const SDLN = ['Button S', 'Button E', 'Button W', 'Button N', ...XI.slice(4)];
const XI_AXES = ['Left X', 'Left Y', 'Right X', 'Right Y'];
const DOLPHIN = {
  sep: 'expr',
  // jeton → [périphérique, contrôle]
  split(t, device) {
    const s = t.trim().replace(/^`|`$/g, '');
    const m = /^([^:]+\/\d+\/[^:]+):(.+)$/.exec(s);
    return m ? [m[1], m[2]] : [device || '', s];
  },
  isKb(t, device) { return /keyboard/i.test(this.split(t, device)[0]); },
  enc(x) {
    if (x.key) return `\`${DOL_KB}:${x.scan ? x.scan.replace(/^(Key|Digit)/, '') : keyField(x.key, 'di')}\``;
    if (x.b != null) return `\`${DOL_PAD}:${XI[x.b]}\``;
    const up = x.a % 2 === 1; // XInput : Y vers le haut = +
    return `\`${DOL_PAD}:${XI_AXES[x.a]}${up ? (x.d === '+' ? '-' : '+') : x.d}\``;
  },
  dec(t, device) {
    const [dev, c] = this.split(t, device);
    if (/keyboard/i.test(dev)) { const k = keyFrom('di', c) || DI_EXTRA[c.toUpperCase()]; return k ? { key: k } : null; }
    const xin = /^XInput/i.test(dev);
    let b = (xin ? XI : SDLN).indexOf(c);
    if (b < 0) b = XI.indexOf(c);
    if (b >= 0) return { b };
    const m = /^(Left|Right) ([XY])([+-])$/.exec(c);
    if (!m) return null;
    const a = (m[1] === 'Right' ? 2 : 0) + (m[2] === 'Y' ? 1 : 0);
    const d = m[2] === 'Y' && xin ? (m[3] === '+' ? '-' : '+') : m[3];
    return { a, d };
  },
};

// lichii (base yuzu) : une seule commande par bouton ; manette = indices SDL bruts d'une manette Xbox
const YZ_BTN = [0, 1, 2, 3, 4, 5, 'axis:2', 'axis:5', 6, 7, 8, 9, 'up', 'down', 'left', 'right', 10];
const YZ_AXES = [0, 1, 3, 4];
const YUZU = {
  sep: 'single',
  isKb: (t) => /engine:keyboard/.test(t),
  enc(x, ctx) {
    if (x.key) return `engine:keyboard,code:${keyField(x.key, 'qtCode')},toggle:0`;
    if (!ctx.guid) throw new Error("Aucune manette connue de l'émulateur Switch 2 : configurez-la une fois dans lichii (Émulation → Configurer → Commandes)");
    const dev = `port:0,guid:${ctx.guid}`;
    if (x.a != null) return `engine:sdl,invert:+,${dev},axis:${YZ_AXES[x.a]},threshold:${x.d === '+' ? '0.500000' : '-0.500000'}`;
    const r = YZ_BTN[x.b];
    if (typeof r === 'number') return `engine:sdl,button:${r},${dev}`;
    if (r.startsWith('axis:')) return `engine:sdl,invert:+,${dev},${r},threshold:0.500000`;
    return `engine:sdl,direction:${r},${dev},hat:0`;
  },
  dec(t) {
    const f = Object.fromEntries(t.split(',').map((p) => p.split(':')));
    if (f.engine === 'keyboard') { const k = keyFrom('qtCode', f.code); return k ? { key: k } : null; }
    if (f.engine !== 'sdl') return null;
    if (f.button != null) { const b = YZ_BTN.indexOf(+f.button); return b >= 0 ? { b } : null; }
    if (f.direction) return { b: YZ_BTN.indexOf(f.direction) };
    if (f.axis != null) {
      if (f.axis === '2' || f.axis === '5') return { b: f.axis === '2' ? 6 : 7 };
      const a = YZ_AXES.indexOf(+f.axis);
      return a >= 0 ? { a, d: parseFloat(f.threshold) < 0 ? '-' : '+' } : null;
    }
    return null;
  },
};

// ---------- Fichiers INI (on ne touche qu'aux lignes concernées) ----------
function readIni(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const bom = raw.charCodeAt(0) === 0xfeff;
  const nl = raw.includes('\r\n') ? '\r\n' : '\n';
  return { file, bom, nl, lines: (bom ? raw.slice(1) : raw).split(/\r?\n/) };
}
function writeIni(ini) {
  fs.writeFileSync(ini.file, (ini.bom ? '﻿' : '') + ini.lines.join(ini.nl), 'utf8');
}
function sectionRange(ini, sec) {
  const start = ini.lines.findIndex((l) => l.trim() === `[${sec}]`);
  if (start < 0) return null;
  let end = ini.lines.findIndex((l, i) => i > start && /^\[.*\]\s*$/.test(l.trim()));
  if (end < 0) end = ini.lines.length;
  return [start, end];
}
const lineKey = (l) => { const i = l.indexOf('='); return i < 0 ? null : l.slice(0, i).trim(); };
const lineVal = (l) => l.slice(l.indexOf('=') + 1).trim();

function getValues(ini, sec, key) {
  const r = sectionRange(ini, sec);
  if (!r) return [];
  return ini.lines.slice(r[0] + 1, r[1]).filter((l) => lineKey(l) === key).map(lineVal);
}
function setValues(ini, sec, key, values, eq) {
  let r = sectionRange(ini, sec);
  if (!r) {
    while (ini.lines.length && ini.lines[ini.lines.length - 1] === '') ini.lines.pop();
    ini.lines.push(`[${sec}]`);
    r = [ini.lines.length - 1, ini.lines.length];
  }
  let at = -1;
  for (let i = r[1] - 1; i > r[0]; i--) {
    if (lineKey(ini.lines[i]) === key) { ini.lines.splice(i, 1); at = i; r[1]--; }
  }
  if (at < 0) { at = r[1]; while (at - 1 > r[0] && ini.lines[at - 1].trim() === '') at--; }
  ini.lines.splice(at, 0, ...values.map((v) => `${key}${eq}${v}`));
}

// Jetons d'une commande, selon le format
function readTokens(ini, emu, key) {
  const vals = getValues(ini, emu.section, key);
  switch (emu.codec.sep) {
    case 'vba': return (vals[0] || '').split(',').map((s) => s.trim()).filter(Boolean);
    case 'lines': return vals.filter(Boolean);
    case 'expr': return (vals[0] || '').split(/\s*\|\s*/).filter(Boolean);
    case 'single': { const v = (vals[0] || '').replace(/^"|"$/g, ''); return v && v !== '[empty]' ? [v] : []; }
  }
}
function writeTokens(ini, emu, key, toks) {
  switch (emu.codec.sep) {
    case 'vba': return setValues(ini, emu.section, key, [toks.join(',')], '=');
    case 'lines': return setValues(ini, emu.section, key, toks, ' = ');
    case 'expr': return setValues(ini, emu.section, key, toks.length ? [toks.join(' | ')] : [], ' = ');
    case 'single':
      setValues(ini, emu.section, `${key}\\default`, ['false'], '=');
      return setValues(ini, emu.section, key, [toks.length ? `"${toks[0]}"` : '[empty]'], '=');
  }
}

module.exports = controls;
module.exports.ini = { readIni, writeIni, setValues, getValues };
function controls({ retroExe, switchExe, ensurePortable }) {
  const docs = path.join(os.homedir(), 'Documents');
  const pcsx2Ini = () => {
    const local = path.join(path.dirname(retroExe('ps2')), 'inis', 'PCSX2.ini');
    return fs.existsSync(local) ? local : path.join(docs, 'PCSX2', 'inis', 'PCSX2.ini');
  };
  const dolphinCfg = (f) => {
    const local = path.join(path.dirname(retroExe('dolphin')), 'User', 'Config');
    const dirs = [local, path.join(docs, 'Dolphin Emulator', 'Config'), path.join(process.env.APPDATA || '', 'Dolphin Emulator', 'Config')];
    return path.join(dirs.find((d) => fs.existsSync(d)) || local, f);
  };
  const vbaIni = () => {
    const local = path.join(path.dirname(retroExe('gba')), 'vbam.ini');
    return fs.existsSync(local) ? local : path.join(process.env.LOCALAPPDATA || '', 'visualboyadvance-m', 'vbam.ini');
  };

  // id, libellé, clavier par défaut, manette par défaut, [clés du fichier si différentes de l'id]
  const A = (id, label, kb, pad, keys) => ({ id, label, kb, pad, keys: keys || [id] });
  const EMUS = [
    {
      id: 'ps2', label: 'PS2 (PCSX2)', exe: () => retroExe('ps2'), file: pcsx2Ini, section: 'Pad1', codec: PCSX2, prep: () => ensurePortable('ps2'),
      groups: [
        ['Boutons', [A('Cross', 'Croix ✕', 'K', 0), A('Circle', 'Rond ○', 'L', 1), A('Square', 'Carré □', 'J', 2), A('Triangle', 'Triangle △', 'I', 3),
          A('L1', 'L1', 'Q', 4), A('R1', 'R1', 'E', 5), A('L2', 'L2', '1', 6), A('R2', 'R2', '3', 7), A('L3', 'L3', '2', 10), A('R3', 'R3', '4', 11),
          A('Select', 'Select', 'Backspace', 8), A('Start', 'Start', 'Enter', 9), A('Analog', 'Analog', null, 16)]],
        ['Croix directionnelle', [A('Up', 'Haut', 'ArrowUp', 12), A('Down', 'Bas', 'ArrowDown', 13), A('Left', 'Gauche', 'ArrowLeft', 14), A('Right', 'Droite', 'ArrowRight', 15)]],
        ['Stick gauche', [A('LUp', 'Haut', 'W', 'a1-'), A('LDown', 'Bas', 'S', 'a1+'), A('LLeft', 'Gauche', 'A', 'a0-'), A('LRight', 'Droite', 'D', 'a0+')]],
        ['Stick droit', [A('RUp', 'Haut', 'T', 'a3-'), A('RDown', 'Bas', 'G', 'a3+'), A('RLeft', 'Gauche', 'F', 'a2-'), A('RRight', 'Droite', 'H', 'a2+')]],
      ],
    },
    {
      id: 'wii', label: 'Wii (Dolphin)', exe: () => retroExe('dolphin'), file: () => dolphinCfg('WiimoteNew.ini'), section: 'Wiimote1', codec: DOLPHIN, prep: () => ensurePortable('dolphin'),
      groups: [
        ['Wiimote', [A('Buttons/A', 'A', 'K', 0), A('Buttons/B', 'B (gâchette)', 'J', 7), A('Buttons/1', '1', '1', 2), A('Buttons/2', '2', '2', 3),
          A('Buttons/-', '−', 'Backspace', 8), A('Buttons/+', '+', 'Enter', 9), A('Buttons/Home', 'Home', 'H', 16),
          A('Shake', 'Secouer', 'Space', 5, ['Shake/X', 'Shake/Y', 'Shake/Z'])]],
        ['Croix directionnelle', [A('D-Pad/Up', 'Haut', 'ArrowUp', 12), A('D-Pad/Down', 'Bas', 'ArrowDown', 13), A('D-Pad/Left', 'Gauche', 'ArrowLeft', 14), A('D-Pad/Right', 'Droite', 'ArrowRight', 15)]],
        // clavier par défaut : la souris vise l'écran
        ['Pointeur (viser l\'écran)', [A('IR/Up', 'Haut', `\`${DOL_KB}:Cursor Y-\``, 'a3-'), A('IR/Down', 'Bas', `\`${DOL_KB}:Cursor Y+\``, 'a3+'),
          A('IR/Left', 'Gauche', `\`${DOL_KB}:Cursor X-\``, 'a2-'), A('IR/Right', 'Droite', `\`${DOL_KB}:Cursor X+\``, 'a2+')]],
        ['Nunchuk', [A('Nunchuk/Buttons/C', 'C', 'C', 4), A('Nunchuk/Buttons/Z', 'Z', 'Z', 6),
          A('Nunchuk/Stick/Up', 'Stick haut', 'W', 'a1-'), A('Nunchuk/Stick/Down', 'Stick bas', 'S', 'a1+'), A('Nunchuk/Stick/Left', 'Stick gauche', 'A', 'a0-'), A('Nunchuk/Stick/Right', 'Stick droite', 'D', 'a0+'),
          A('NunchukShake', 'Secouer le Nunchuk', null, 10, ['Nunchuk/Shake/X', 'Nunchuk/Shake/Y', 'Nunchuk/Shake/Z'])]],
      ],
    },
    {
      id: 'gamecube', label: 'GameCube (Dolphin)', exe: () => retroExe('dolphin'), file: () => dolphinCfg('GCPadNew.ini'), section: 'GCPad1', codec: DOLPHIN, prep: () => ensurePortable('dolphin'),
      groups: [
        ['Boutons', [A('Buttons/A', 'A', 'X', 0), A('Buttons/B', 'B', 'Z', 1), A('Buttons/X', 'X', 'C', 2), A('Buttons/Y', 'Y', 'S', 3),
          A('Buttons/Z', 'Z', 'D', 5), A('Buttons/Start', 'Start', 'Enter', 9), A('Triggers/L', 'L', 'Q', 6), A('Triggers/R', 'R', 'W', 7)]],
        ['Stick principal', [A('Main Stick/Up', 'Haut', 'ArrowUp', 'a1-'), A('Main Stick/Down', 'Bas', 'ArrowDown', 'a1+'), A('Main Stick/Left', 'Gauche', 'ArrowLeft', 'a0-'), A('Main Stick/Right', 'Droite', 'ArrowRight', 'a0+')]],
        ['Stick C', [A('C-Stick/Up', 'Haut', 'I', 'a3-'), A('C-Stick/Down', 'Bas', 'K', 'a3+'), A('C-Stick/Left', 'Gauche', 'J', 'a2-'), A('C-Stick/Right', 'Droite', 'L', 'a2+')]],
        ['Croix directionnelle', [A('D-Pad/Up', 'Haut', 'T', 12), A('D-Pad/Down', 'Bas', 'G', 13), A('D-Pad/Left', 'Gauche', 'F', 14), A('D-Pad/Right', 'Droite', 'H', 15)]],
      ],
    },
    {
      id: 'gba', label: 'GBA (VisualBoyAdvance-M)', exe: () => retroExe('gba'), file: vbaIni, section: 'Joypad/1', codec: VBA,
      groups: [
        ['Boutons', [A('A', 'A', 'L', 1), A('B', 'B', 'K', 0), A('L', 'L', 'I', 4), A('R', 'R', 'O', 5), A('Select', 'Select', 'Backspace', 8), A('Start', 'Start', 'Enter', 9), A('Speed', 'Accélérer', 'Space', 7)]],
        // le stick gauche suit toujours la croix (ajouté automatiquement)
        ['Croix directionnelle', [A('Up', 'Haut', 'W', 12), A('Down', 'Bas', 'S', 13), A('Left', 'Gauche', 'A', 14), A('Right', 'Droite', 'D', 15)]],
      ],
    },
    {
      id: 'switch2', label: 'Switch 2 (lichii)', exe: switchExe, file: () => path.join(path.dirname(switchExe()), 'user', 'config', 'qt-config.ini'), section: 'Controls', codec: YUZU, single: true,
      groups: [
        ['Boutons', [A('player_0_button_a', 'A', 'C', 1), A('player_0_button_b', 'B', 'X', 0), A('player_0_button_x', 'X', 'V', 3), A('player_0_button_y', 'Y', 'Z', 2),
          A('player_0_button_l', 'L', 'Q', 4), A('player_0_button_r', 'R', 'E', 5), A('player_0_button_zl', 'ZL', 'R', 6), A('player_0_button_zr', 'ZR', 'T', 7),
          A('player_0_button_plus', '+', 'M', 9), A('player_0_button_minus', '−', 'N', 8), A('player_0_button_home', 'Home', 'H', 16), A('player_0_button_screenshot', 'Capture', null, null),
          A('player_0_button_lstick', 'Stick G (clic)', 'F', 10), A('player_0_button_rstick', 'Stick D (clic)', 'G', 11)]],
        ['Croix directionnelle', [A('player_0_button_dup', 'Haut', 'ArrowUp', 12), A('player_0_button_ddown', 'Bas', 'ArrowDown', 13), A('player_0_button_dleft', 'Gauche', 'ArrowLeft', 14), A('player_0_button_dright', 'Droite', 'ArrowRight', 15)]],
      ],
    },
  ];
  const byId = (id) => {
    const e = EMUS.find((x) => x.id === id);
    if (!e) throw new Error('Émulateur inconnu');
    return e;
  };
  const actionOf = (e, id) => e.groups.flatMap((g) => g[1]).find((a) => a.id === id);

  const running = (e) => {
    try {
      return execFileSync('tasklist', ['/FI', `IMAGENAME eq ${path.basename(e.exe())}`, '/NH'], { windowsHide: true }).toString().toLowerCase().includes(path.basename(e.exe()).toLowerCase());
    } catch { return false; }
  };

  function open(e) {
    e.prep?.();
    const file = e.file();
    if (!fs.existsSync(file)) throw new Error(`Fichier de configuration introuvable : ${file}\nLancez l'émulateur une fois pour le créer.`);
    const ini = readIni(file);
    const r = sectionRange(ini, e.section);
    const device = r ? ini.lines.slice(r[0] + 1, r[1]).filter((l) => lineKey(l) === 'Device').map(lineVal)[0] : '';
    // manette déjà connue de lichii (son identifiant est nécessaire pour écrire une commande manette)
    const guid = /guid:([0-9a-f]{32})/.exec(r ? ini.lines.slice(r[0], r[1]).find((l) => /^player_0_.*engine:sdl.*guid:/.test(l)) || '' : '')?.[1];
    return { ini, ctx: { device, guid } };
  }

  // les deux commandes (clavier / manette) d'une action
  function current(e, ini, ctx, a) {
    const toks = readTokens(ini, e, a.keys[0]);
    const kbTok = toks.find((t) => e.codec.isKb(t, ctx.device));
    const padTok = toks.find((t) => !e.codec.isKb(t, ctx.device));
    const dec = (t) => (t ? e.codec.dec(t, ctx.device) || { raw: t } : null);
    return { kb: dec(kbTok), pad: dec(padTok) };
  }

  function view(e) {
    const base = { id: e.id, label: e.label, single: !!e.single };
    if (!fs.existsSync(e.exe())) return { ...base, error: 'Émulateur introuvable : ' + e.exe() };
    let o;
    try { o = open(e); } catch (err) { return { ...base, error: err.message }; }
    return {
      ...base,
      groups: e.groups.map(([name, acts]) => ({
        name,
        actions: acts.map((a) => {
          const c = current(e, o.ini, o.ctx, a);
          return { id: a.id, label: a.label, kb: bindLabel(c.kb), pad: bindLabel(c.pad) };
        }),
      })),
    };
  }

  // écrit une commande : remplace la commande du même type (clavier ou manette), garde l'autre
  function apply(e, ini, ctx, a, kind, bind) {
    let toks = readTokens(ini, e, a.keys[0]);
    if (e.single) toks = bind ? [e.codec.enc(bind, ctx)] : [];
    else {
      toks = toks.filter((t) => (kind === 'kb') !== !!e.codec.isKb(t, ctx.device));
      if (e.codec === VBA && kind === 'pad') toks = toks.filter((t) => !/^Joy\d/i.test(t));
      if (bind) {
        const t = bind.raw || e.codec.enc(bind, ctx);
        if (kind === 'kb') toks.unshift(t); else toks.push(t);
        // GBA : le stick gauche dirige aussi, comme la croix
        const stick = { Up: 'Joy1-Axis1-', Down: 'Joy1-Axis1+', Left: 'Joy1-Axis0-', Right: 'Joy1-Axis0+' }[a.id];
        if (e.codec === VBA && kind === 'pad' && stick && t !== stick) toks.push(stick);
      }
    }
    for (const k of a.keys) writeTokens(ini, e, k, toks);
  }

  function guard(e) {
    if (running(e)) throw new Error(`Fermez ${e.label.replace(/ \(.*/, '')} avant de changer ses commandes : il réécrit sa configuration en quittant.`);
  }

  return {
    list: () => EMUS.map((e) => ({ id: e.id, label: e.label, available: fs.existsSync(e.exe()) })),
    get: (id) => view(byId(id)),
    // bind : liaison clavier ou manette ; null + kind = effacer ce type
    set(id, actionId, bind, kind) {
      const e = byId(id);
      guard(e);
      const a = actionOf(e, actionId);
      if (!a) throw new Error('Commande inconnue');
      if (bind?.key && !KEYS[bind.key]) throw new Error('Cette touche ne peut pas être utilisée');
      const { ini, ctx } = open(e);
      if (bind) apply(e, ini, ctx, a, isPad(bind) ? 'pad' : 'kb', bind);
      else for (const k of kind ? [kind] : ['kb', 'pad']) apply(e, ini, ctx, a, k, null);
      writeIni(ini);
      return view(e);
    },
    // remet toutes les commandes : manette Xbox + clavier
    reset(id) {
      const e = byId(id);
      guard(e);
      const { ini, ctx } = open(e);
      for (const a of e.groups.flatMap((g) => g[1])) {
        if (e.single) {
          const b = ctx.guid && a.pad != null ? short(a.pad) : short(a.kb);
          apply(e, ini, ctx, a, 'pad', b);
          continue;
        }
        apply(e, ini, ctx, a, 'kb', short(a.kb));
        apply(e, ini, ctx, a, 'pad', short(a.pad));
      }
      writeIni(ini);
      return view(e);
    },
  };
}
