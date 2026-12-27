// Navigateur intégré : Game Launcher peut être le navigateur par défaut de Windows. Les liens http/https cliqués
// ailleurs (jeux, apps, raccourcis) s'ouvrent dans sa fenêtre navigateur ; si le lanceur est déjà ouvert, le lien
// lui est passé (instance unique) au lieu de lancer une deuxième copie.
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const isWeb = (u) => /^https?:\/\/\S+$/i.test(String(u || ''));
// le lien passé par Windows ("exe" "%1") ; les autres arguments (Chromium, --console…) sont ignorés
const urlFrom = (argv) => (argv || []).slice(1).find(isWeb) || null;

let browserWin = null;
function openBrowser(url) {
  if (!isWeb(url)) return;
  if (browserWin && !browserWin.isDestroyed()) {
    browserWin.loadURL(url);
    if (browserWin.isMinimized()) browserWin.restore();
    browserWin.show();
    return browserWin.focus();
  }
  browserWin = new BrowserWindow({
    width: 1280, height: 800, show: false, autoHideMenuBar: true, backgroundColor: '#ffffff', title: 'Game Launcher',
    icon: path.join(__dirname, 'renderer', 'icons', 'app.png'),
    webPreferences: { partition: 'persist:browser', preload: path.join(__dirname, 'browser-preload.js'), sandbox: true, contextIsolation: true },
  });
  browserWin.setMenu(null);
  const wc = browserWin.webContents;
  // pas d'onglets : un lien qui demande une nouvelle fenêtre s'ouvre à la place de la page
  wc.setWindowOpenHandler(({ url: u }) => { if (isWeb(u)) wc.loadURL(u); return { action: 'deny' }; });
  wc.on('page-title-updated', (e, t) => { e.preventDefault(); browserWin.setTitle(`${t} – Game Launcher`); });
  wc.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown') return;
    const k = i.key;
    if ((i.alt && k === 'ArrowLeft') || k === 'BrowserBack') { e.preventDefault(); if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); }
    else if ((i.alt && k === 'ArrowRight') || k === 'BrowserForward') { e.preventDefault(); if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward(); }
    else if (k === 'F5' || (i.control && k.toLowerCase() === 'r')) { e.preventDefault(); wc.reload(); }
    else if (i.control && k.toLowerCase() === 'w') { e.preventDefault(); browserWin.close(); }
  });
  browserWin.once('ready-to-show', () => { browserWin.maximize(); browserWin.show(); });
  browserWin.on('closed', () => { browserWin = null; });
  browserWin.loadURL(url);
}

// manette (browser-preload.js) : B revient en arrière, ou ferme s'il n'y a plus de page précédente ; Select + Start ferme
ipcMain.on('browser:back', (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w || w !== browserWin) return;
  if (e.sender.navigationHistory.canGoBack()) e.sender.navigationHistory.goBack();
  else w.close();
});
ipcMain.on('browser:close', (e) => { const w = BrowserWindow.fromWebContents(e.sender); if (w && w === browserWin) w.close(); });

// Inscription comme navigateur pour l'utilisateur (Windows, version installée). Windows interdit aux apps de se
// choisir elles-mêmes par défaut : l'utilisateur le fait dans Paramètres > Applications par défaut (openDefaultSettings).
const APP_KEY = 'Software\\Clients\\StartMenuInternet\\GameLauncher';
function registerBrowser() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  const exe = process.execPath;
  const q = (s) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const cmd = q(`"${exe}" "%1"`), icon = q(`${exe},0`);
  const reg = [
    'Windows Registry Editor Version 5.00', '',
    '[HKEY_CURRENT_USER\\Software\\Classes\\GameLauncherURL]', '@="Lien web (Game Launcher)"', '',
    '[HKEY_CURRENT_USER\\Software\\Classes\\GameLauncherURL\\DefaultIcon]', `@="${icon}"`, '',
    '[HKEY_CURRENT_USER\\Software\\Classes\\GameLauncherURL\\shell\\open\\command]', `@="${cmd}"`, '',
    `[HKEY_CURRENT_USER\\${APP_KEY}]`, '@="Game Launcher"', '',
    `[HKEY_CURRENT_USER\\${APP_KEY}\\DefaultIcon]`, `@="${icon}"`, '',
    `[HKEY_CURRENT_USER\\${APP_KEY}\\shell\\open\\command]`, `@="${q(`"${exe}"`)}"`, '',
    `[HKEY_CURRENT_USER\\${APP_KEY}\\Capabilities]`, '"ApplicationName"="Game Launcher"',
    '"ApplicationDescription"="Lanceur de jeux, avec un navigateur pour les liens web"', `"ApplicationIcon"="${icon}"`, '',
    `[HKEY_CURRENT_USER\\${APP_KEY}\\Capabilities\\StartMenu]`, '"StartMenuInternet"="GameLauncher"', '',
    `[HKEY_CURRENT_USER\\${APP_KEY}\\Capabilities\\URLAssociations]`, '"http"="GameLauncherURL"', '"https"="GameLauncherURL"', '',
    '[HKEY_CURRENT_USER\\Software\\RegisteredApplications]', `"Game Launcher"="${q(APP_KEY + '\\Capabilities')}"`, '',
  ].join('\r\n');
  const file = path.join(os.tmpdir(), `game-launcher-browser-${process.pid}.reg`);
  try { fs.writeFileSync(file, '\ufeff' + reg, 'utf16le'); } catch { return; }
  execFile('reg.exe', ['import', file], { windowsHide: true }, () => fs.rm(file, { force: true }, () => {}));
}
const openDefaultSettings = () => shell.openExternal('ms-settings:defaultapps?registeredAppUser=Game%20Launcher');

module.exports = { urlFrom, openBrowser, registerBrowser, openDefaultSettings };
