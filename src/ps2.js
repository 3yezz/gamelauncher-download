// Émulateur PS2 intégré : PCSX2 (GPL-3, https://pcsx2.net), téléchargé par Game Launcher depuis sa page officielle
// GitHub et installé en version portable dans <userData>/emulators/pcsx2. Game Launcher écrit sa configuration
// (manette, plein écran, langue, mises à jour coupées) et le lance sans son interface (-nogui) : seul le jeu s'affiche.
// Bouton Xbox (ou Affichage + Menu, ou Échap) : menu de pause de PCSX2 (reprendre, états de sauvegarde, quitter).
// Le BIOS vient de la console de l'utilisateur : il l'importe (fichier ou dossier), ou il est repris d'un PCSX2 existant.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const INI = require('./controls').ini;

const VERSION = 'v2.8.2';
const URL = `https://github.com/PCSX2/pcsx2/releases/download/${VERSION}/pcsx2-${VERSION}-windows-x64-Qt.7z`;
const SIZE = 25670075;

// réglages modifiables depuis Game Launcher : [section, clé, valeurs possibles]
const SETTINGS = {
  upscale: ['EmuCore/GS', 'upscale_multiplier', ['1', '2', '3', '4', '6']],
  aspect: ['EmuCore/GS', 'AspectRatio', ['Auto 4:3/3:2', '4:3', '16:9', 'Stretch']],
  widescreen: ['EmuCore', 'EnableWideScreenPatches', ['false', 'true']],
  renderer: ['EmuCore/GS', 'Renderer', ['-1', '14', '3', '15', '12']], // auto, Vulkan, Direct3D 11, Direct3D 12, OpenGL
};
const DEFAULTS = { upscale: '2', aspect: 'Auto 4:3/3:2', widescreen: 'false', renderer: '-1' };

// manette (SDL, disposition Xbox) sur la manette 1 de la PS2
const PAD = {
  Type: 'DualShock2', Up: 'SDL-0/DPadUp', Right: 'SDL-0/DPadRight', Down: 'SDL-0/DPadDown', Left: 'SDL-0/DPadLeft',
  Triangle: 'SDL-0/FaceNorth', Circle: 'SDL-0/FaceEast', Cross: 'SDL-0/FaceSouth', Square: 'SDL-0/FaceWest',
  Select: 'SDL-0/Back', Start: 'SDL-0/Start', L1: 'SDL-0/LeftShoulder', L2: 'SDL-0/+LeftTrigger', R1: 'SDL-0/RightShoulder',
  R2: 'SDL-0/+RightTrigger', L3: 'SDL-0/LeftStick', R3: 'SDL-0/RightStick', LUp: 'SDL-0/-LeftY', LRight: 'SDL-0/+LeftX',
  LDown: 'SDL-0/+LeftY', LLeft: 'SDL-0/-LeftX', RUp: 'SDL-0/-RightY', RRight: 'SDL-0/+RightX', RDown: 'SDL-0/+RightY',
  RLeft: 'SDL-0/-RightX', LargeMotor: 'SDL-0/LargeMotor', SmallMotor: 'SDL-0/SmallMotor',
};
const BIOS_EXT = /\.(bin|rom\d?|mec|nvm)$/i;
// PCSX2 installé avec le système de la console (C:\\Console\\emulators) : copié pour chaque profil, sans téléchargement
const SYSTEM_DIR = 'C:\\Console\\emulators\\PCSX2';
// PCSX2 livré avec Game Launcher (installateur : resources\pcsx2, copié de vendor\pcsx2 à la compilation, sans BIOS)
const BUNDLED_DIR = process.resourcesPath ? path.join(process.resourcesPath, 'pcsx2') : '';
// copie de PCSX2 déjà sur l'ordinateur (console, puis celle de Game Launcher) : installée sans téléchargement
const localSource = () => (process.platform !== 'win32' ? null : [SYSTEM_DIR, BUNDLED_DIR].find((d) => d && fs.existsSync(path.join(d, 'pcsx2-qt.exe'))) || null);
const fromSystem = () => !!localSource();

module.exports = function ps2({ app, send }) {
  const dir = () => path.join(app.getPath('userData'), 'emulators', 'pcsx2');
  const exe = () => path.join(dir(), 'pcsx2-qt.exe');
  const iniFile = () => path.join(dir(), 'inis', 'PCSX2.ini');
  const biosDir = () => path.join(dir(), 'bios');
  const installed = () => fs.existsSync(exe());
  let job = null; // installation en cours : { got, total }

  function ini() {
    const f = iniFile();
    if (!fs.existsSync(f)) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, '[UI]\r\nSettingsVersion = 1\r\n'); }
    return INI.readIni(f);
  }
  const get = (i, sec, key) => INI.getValues(i, sec, key)[0];
  const set = (i, sec, key, v) => INI.setValues(i, sec, key, Array.isArray(v) ? v : [String(v)], ' = ');

  const biosFiles = () => { try { return fs.readdirSync(biosDir()).filter((n) => /\.bin$/i.test(n) && fs.statSync(path.join(biosDir(), n)).size >= 4 * 1024 * 1024); } catch { return []; } };

  // configuration imposée à chaque lancement (le reste : réglages de l'utilisateur)
  function prepare({ lang, fullscreen }) {
    const i = ini();
    const ui = { SetupWizardIncomplete: 'false', ConfirmShutdown: 'false', StartFullscreen: String(!!fullscreen), HideMouseCursor: 'true',
      PauseOnFocusLoss: 'false', InhibitScreensaver: 'true', HideMainWindowWhenRunning: 'true',
      Language: { fr: 'fr-FR', en: 'en-US', es: 'es-ES' }[lang] || 'fr-FR' };
    for (const [k, v] of Object.entries(ui)) set(i, 'UI', k, v);
    set(i, 'AutoUpdater', 'CheckAtStartup', 'false');
    set(i, 'EmuCore', 'EnableFastBoot', get(i, 'EmuCore', 'EnableFastBoot') ?? 'true');
    set(i, 'EmuCore', 'EnableDiscordPresence', 'false');
    for (const [k, v] of Object.entries(DEFAULTS)) { const [sec, key] = SETTINGS[k]; if (get(i, sec, key) === undefined) set(i, sec, key, v); }
    set(i, 'Folders', 'Bios', 'bios');
    const bios = biosFiles();
    if (bios.length && !bios.includes(get(i, 'Filenames', 'BIOS'))) set(i, 'Filenames', 'BIOS', bios.find((n) => /eur|pal/i.test(n)) || bios.sort()[0]);
    set(i, 'InputSources', 'SDL', 'true');
    set(i, 'InputSources', 'XInput', 'false');
    // manette : disposition Xbox tant que la manette 1 n'est pas réglée (Commandes des émulateurs)
    if (!INI.getValues(i, 'Pad1', 'Cross').some((v) => v.startsWith('SDL-'))) for (const [k, v] of Object.entries(PAD)) set(i, 'Pad1', k, v);
    // menu de pause : bouton Xbox, Affichage + Menu, Échap
    set(i, 'Hotkeys', 'OpenPauseMenu', ['Keyboard/Escape', 'SDL-0/Guide', 'SDL-0/Back & SDL-0/Start']);
    INI.writeIni(i);
    // la touche Xbox ne doit plus aussi basculer le mode analogique de la manette PS2
    const j = ini();
    if (INI.getValues(j, 'Pad1', 'Analog').includes('SDL-0/Guide')) { INI.setValues(j, 'Pad1', 'Analog', [], ' = '); INI.writeIni(j); }
  }

  // arguments de lancement : sans interface, se ferme avec le jeu
  const args = (full, rom) => ['-nogui', '-batch', ...(full ? ['-fullscreen'] : []), '--', rom];

  function state() {
    const i = installed() && fs.existsSync(iniFile()) ? ini() : null;
    const values = {};
    for (const [k, [sec, key]] of Object.entries(SETTINGS)) values[k] = (i && get(i, sec, key)) ?? DEFAULTS[k];
    return { installed: installed(), local: fromSystem(), version: VERSION, size: SIZE, installing: job, bios: biosFiles(), biosName: (i && get(i, 'Filenames', 'BIOS')) || '', values, choices: Object.fromEntries(Object.entries(SETTINGS).map(([k, v]) => [k, v[2]])) };
  }
  function setValue(key, value) {
    const d = SETTINGS[key];
    if (!d || !d[2].includes(String(value))) throw new Error('Réglage inconnu');
    const i = ini();
    set(i, d[0], d[1], String(value));
    INI.writeIni(i);
    return state();
  }

  // BIOS : fichiers .bin de 4 Mo (et leurs fichiers liés .rom1/.nvm…) d'un fichier ou d'un dossier choisi
  function importBios(src) {
    const files = [];
    const st = fs.statSync(src);
    const scan = (d, depth) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory() && depth < 2) scan(p, depth + 1);
        else if (e.isFile() && BIOS_EXT.test(e.name)) files.push(p);
      }
    };
    if (st.isDirectory()) scan(src, 0);
    else { files.push(src); const base = src.replace(/\.[^.]+$/, ''); for (const x of ['.rom1', '.rom2', '.erom', '.nvm', '.mec']) if (fs.existsSync(base + x)) files.push(base + x); }
    // BIOS européen en premier (PAL, langues européennes), puis par nom
    const eur = (f) => (/eur|pal/i.test(path.basename(f)) ? 0 : 1);
    const bins = files.filter((f) => /\.bin$/i.test(f) && fs.statSync(f).size >= 4 * 1024 * 1024)
      .sort((a, b) => eur(a) - eur(b) || path.basename(a).localeCompare(path.basename(b)));
    if (!bins.length) throw new Error('Aucun BIOS PS2 (fichier .bin de 4 Mo) dans ce choix');
    fs.mkdirSync(biosDir(), { recursive: true });
    for (const f of files) fs.copyFileSync(f, path.join(biosDir(), path.basename(f)));
    const i = ini();
    if (!get(i, 'Filenames', 'BIOS') || !biosFiles().includes(get(i, 'Filenames', 'BIOS'))) { set(i, 'Filenames', 'BIOS', path.basename(bins[0])); INI.writeIni(i); }
    return bins.length;
  }
  // BIOS absent : repris tout seul d'un dossier connu (émulateurs de la console, Documents\\PCSX2, ancien PCSX2)
  // dossier « bios » de l'application : src\bios quand Game Launcher tourne depuis ses sources, et dossier « bios »
  // à côté de Game Launcher.exe une fois installé (ex. C:\Console\Game Launcher\bios). Un BIOS posé là est repris
  // dès que Game Launcher regarde (démarrage, lancement d'un jeu PS2, Paramètres › Émulateurs), même si un autre est déjà là.
  // Jamais publié : src\bios est exclu de la compilation (package.json) et de git (.gitignore).
  const appBiosDirs = () => [path.join(app.getAppPath(), 'src', 'bios'), path.join(path.dirname(process.execPath), 'bios')];
  function appBios() {
    let n = 0;
    const have = new Set(biosFiles().map((f) => f.toLowerCase()));
    for (const d of appBiosDirs()) {
      try {
        if (!fs.existsSync(d)) continue;
        const scan = (x, depth) => fs.readdirSync(x, { withFileTypes: true }).flatMap((e) =>
          e.isDirectory() && depth < 2 ? scan(path.join(x, e.name), depth + 1) : e.isFile() && /\.bin$/i.test(e.name) && fs.statSync(path.join(x, e.name)).size >= 4 * 1024 * 1024 ? [e.name] : []);
        if (scan(d, 0).some((f) => !have.has(f.toLowerCase()))) n += importBios(d);
      } catch {}
    }
    return n > 0;
  }
  function autoBios(extra = []) {
    if (!installed()) return false;
    const fromApp = appBios();
    if (biosFiles().length) return fromApp;
    for (const d of [path.join(SYSTEM_DIR, 'bios'), path.join(app.getPath('documents'), 'PCSX2', 'bios'), ...extra]) {
      try { if (d && fs.existsSync(d) && importBios(d)) return true; } catch {}
    }
    return false;
  }
  function setBios(name) {
    if (!biosFiles().includes(name)) throw new Error('BIOS introuvable');
    const i = ini();
    set(i, 'Filenames', 'BIOS', name);
    INI.writeIni(i);
    return state();
  }

  // reprise d'un PCSX2 déjà installé (dossier choisi auparavant) : BIOS et cartes mémoire (sauvegardes des jeux)
  function adoptFrom(oldExe) {
    try {
      const old = path.dirname(oldExe);
      const f = path.join(old, 'inis', 'PCSX2.ini');
      if (!fs.existsSync(f)) return;
      const o = INI.readIni(f);
      // dossier réglé dans sa configuration, sinon son dossier par défaut (le réglage peut viser un disque absent)
      const folder = (key, def) => [INI.getValues(o, 'Folders', key)[0], def].filter(Boolean).map((p) => (path.isAbsolute(p) ? p : path.join(old, p))).find((p) => fs.existsSync(p));
      const bios = folder('Bios', 'bios');
      if (!biosFiles().length && bios) { try { importBios(bios); } catch {} }
      const name = INI.getValues(o, 'Filenames', 'BIOS')[0];
      if (name && biosFiles().includes(name)) setBios(name);
      const mc = folder('MemoryCards', 'memcards');
      const dest = path.join(dir(), 'memcards');
      if (mc && !(fs.existsSync(dest) && fs.readdirSync(dest).some((n) => /\.ps2$/i.test(n)))) {
        fs.mkdirSync(dest, { recursive: true });
        for (const n of fs.readdirSync(mc)) if (/\.ps2$/i.test(n)) fs.copyFileSync(path.join(mc, n), path.join(dest, n));
      }
    } catch (e) { console.error('Reprise de PCSX2 :', e.message); }
  }

  // ---------- installation (écritures synchrones : voir shop.js) ----------
  async function install({ adopt } = {}) {
    if (job) return state();
    job = { got: 0, total: SIZE };
    const tmp = path.join(app.getPath('userData'), 'emulators', `.pcsx2-${Date.now()}`);
    const archive = tmp + '.7z';
    try {
      fs.mkdirSync(tmp, { recursive: true });
      if (fromSystem()) {
        job.extract = true;
        send('ps2:progress', job);
        await new Promise((resolve, reject) => {
          const c = spawn('robocopy.exe', [localSource(), tmp, '/E', '/R:1', '/W:1', '/NFL', '/NDL', '/NJH', '/NJS', '/NP'], { windowsHide: true });
          c.on('error', reject);
          c.on('close', (code) => (code < 8 ? resolve() : reject(new Error(`copie de PCSX2 impossible (${code})`))));
        });
      } else {
        const res = await fetch(URL, { signal: AbortSignal.timeout(10 * 60000) });
        if (!res.ok) throw new Error(`téléchargement de PCSX2 refusé (${res.status})`);
        job.total = Number(res.headers.get('content-length')) || SIZE;
        const out = fs.openSync(archive, 'w');
        let last = 0;
        try {
          for await (const chunk of res.body) {
            fs.writeSync(out, chunk);
            job.got += chunk.length;
            if (Date.now() - last > 300) { last = Date.now(); send('ps2:progress', job); }
          }
        } finally { fs.closeSync(out); }
        if (job.got < job.total) throw new Error('téléchargement interrompu');
        job.extract = true;
        send('ps2:progress', job);
        await new Promise((resolve, reject) => {
          const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
          const c = spawn(tar, ['-xf', archive, '-C', tmp], { windowsHide: true });
          c.on('error', reject);
          c.on('close', (code) => (code === 0 ? resolve() : reject(new Error('décompression de PCSX2 impossible'))));
        });
      }
      // archive avec ou sans dossier racine
      let src = tmp;
      if (!fs.existsSync(path.join(src, 'pcsx2-qt.exe'))) {
        const sub = fs.readdirSync(tmp).map((n) => path.join(tmp, n)).find((p) => fs.existsSync(path.join(p, 'pcsx2-qt.exe')));
        if (!sub) throw new Error('pcsx2-qt.exe absent de l’archive');
        src = sub;
      }
      // mise à jour : les fichiers du programme sont remplacés, la configuration, le BIOS et les sauvegardes restent
      fs.mkdirSync(dir(), { recursive: true });
      for (const n of fs.readdirSync(src)) {
        const to = path.join(dir(), n);
        if (/^(bios|inis|memcards|sstates)$/i.test(n) && fs.existsSync(to)) { // déjà là : on garde ceux du profil
          if (n.toLowerCase() === 'bios') for (const f of fs.readdirSync(path.join(src, n))) if (!fs.existsSync(path.join(to, f))) fs.renameSync(path.join(src, n, f), path.join(to, f));
          continue;
        }
        fs.rmSync(to, { recursive: true, force: true });
        fs.renameSync(path.join(src, n), to);
      }
      fs.writeFileSync(path.join(dir(), 'portable.ini'), '');
      fs.writeFileSync(path.join(dir(), 'GAME-LAUNCHER.txt'), `PCSX2 ${VERSION} (GPL-3.0) : https://github.com/PCSX2/pcsx2\r\nInstallé et configuré par Game Launcher.\r\n`);
      ini();
      if (adopt && fs.existsSync(adopt)) adoptFrom(adopt);
    } finally {
      job = null;
      fs.rmSync(archive, { force: true });
      fs.rmSync(tmp, { recursive: true, force: true });
      send('ps2:progress', null);
    }
    return state();
  }

  return { exe, dir, installed, prepare, args, state, setValue, importBios, setBios, install, biosFiles, autoBios, fromSystem, VERSION };
};
