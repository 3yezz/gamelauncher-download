// Ne jamais transmettre au navigateur l’adresse de connexion ou ses paramètres.
function browserTarget(start) {
  const home = 'https://play.xbox.com/fr-FR';
  try {
    const url = new URL(start);
    if (!['https://play.xbox.com', 'https://www.xbox.com'].includes(url.origin)) return home;
    if (!/^\/(?:[a-z]{2}-[a-z]{2}\/)?(?:play\/launch|remoteplay|stream)(?:\/|$)/i.test(url.pathname)) return home;
    return url.origin + url.pathname;
  } catch { return home; }
}

function isPasskey(url) {
  try {
    const u = new URL(url);
    return ['https://login.microsoft.com', 'https://login.live.com', 'https://login.microsoftonline.com'].includes(u.origin)
      && /^\/(?:(?:consumers|common|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/)?(?:fido\/get|bridge\/fido)\/?$/i.test(u.pathname);
  } catch { return false; }
}

// Ne remonter que la chaîne FIDO en cours, sans recopier de paramètres OAuth.
function authorizationIndex(history) {
  if (!history) return -1;
  const current = history.getActiveIndex();
  for (let i = current - 1; i >= 0 && current - i <= 8; i--) {
    const raw = history.getEntryAtIndex(i)?.url;
    if (isPasskey(raw)) continue;
    try {
      const url = new URL(raw);
      if (url.origin === 'https://login.live.com' && !url.username && !url.password &&
          url.pathname.toLowerCase() === '/oauth20_authorize.srf' && url.searchParams.get('client_id')) return i;
    } catch {}
    break;
  }
  return -1;
}

function watchLogin(win, start, { dialog, shell }) {
  const wc = win.webContents;
  let timer, pending = false;
  // Une seule transition automatique vers l’autre écran après le choix explicite.
  let follow = null, returned = false;
  const step = () => new URL(wc.getURL()).pathname.toLowerCase().includes('/bridge/fido') ? 'bridge' : 'get';
  const canFollow = () => follow && Date.now() < follow.until && follow.from !== step();
  function cancel() { clearTimeout(timer); }
  const active = () => !win.isDestroyed() && !wc.isDestroyed() && isPasskey(wc.getURL());
  async function offer() {
    if (!active() || pending) return;
    pending = true;
    try {
      // Une seule fois par tentative. Si Microsoft impose de nouveau une clé,
      // garder les options de connexion accessibles sans boucle de navigation.
      if (!returned && !follow) {
        const index = authorizationIndex(wc.navigationHistory);
        if (index >= 0) {
          returned = true;
          wc.navigationHistory.goToIndex(index);
          return;
        }
      }
      const next = canFollow();
      follow = null;
      const result = next ? { response: 0 } : await dialog.showMessageBox(win, {
        type: 'info', message: 'Microsoft attend une clé d’accès',
        detail: shell ? 'Pour rester dans Game Launcher, revenez aux options Microsoft et choisissez une autre méthode de connexion. Pour utiliser Touch ID, ouvrez Xbox dans votre navigateur. La partie y restera pour cette session.' : 'Revenez aux options Microsoft pour choisir une autre méthode de connexion dans Game Launcher.',
        buttons: shell ? ['Autre méthode de connexion', 'Ouvrir Xbox dans le navigateur', 'Attendre'] : ['Autre méthode de connexion', 'Attendre'],
        defaultId: 0, cancelId: shell ? 2 : 1,
      });
      if (!active()) return;
      if (shell && result.response === 1) {
        await shell.openExternal(browserTarget(start()));
        if (active()) win.close();
      } else if (result.response === 0) {
        if (!next) follow = { from: step(), until: Date.now() + 15000 };
        // Utiliser uniquement les commandes de navigation proposées par Microsoft.
        const back = await wc.executeJavaScript(`(() => {
          if (!(${isPasskey.toString()})(location.href)) return false;
          const visible = el => !el.disabled && el.getClientRects().length;
          const controls = [...document.querySelectorAll('button, a, [role="button"], [role="link"]')].filter(visible);
          const label = el => (el.getAttribute('aria-label') || el.title || el.textContent || '').trim();
          const options = controls.find(el => /^(autres? (moyens|méthodes|options) de connexion|options de connexion|se connecter autrement|utiliser une autre méthode|sign in another way|other ways to sign in|sign-in options)$/i.test(label(el)));
          const el = options || controls.find(el => /^(retour|back)$/i.test(label(el))) || document.querySelector('#iBack, #idBtn_Back');
          if (!el || !visible(el)) return false;
          el.click();
          return true;
        })()`);
        if (!back) follow = null;
        if (!back && active()) await dialog.showMessageBox(win, { message: 'Cliquez sur la flèche à gauche de votre adresse Microsoft, puis choisissez une autre méthode de connexion.' });
      }
    } catch {
      if (active()) dialog.showErrorBox('Connexion Xbox', 'Revenez avec la flèche Microsoft ou choisissez le navigateur dans les réglages Xbox.');
    } finally { pending = false; }
  }
  function check() {
    cancel();
    if (active()) timer = setTimeout(offer, canFollow() ? 1000 : 5000);
    else {
      follow = null;
      if (!wc.isDestroyed() && /^https:\/\/(?:play|www)\.xbox\.com\//i.test(wc.getURL())) returned = false;
    }
  }
  wc.on('did-navigate', check);
  wc.on('did-navigate-in-page', (_event, _url, main) => { if (main) check(); });
  wc.once('destroyed', cancel);
  wc.on('did-create-window', child => watchLogin(child, start, { dialog, shell }));
  check();
}
module.exports = { watchLogin, browserTarget, isPasskey };
