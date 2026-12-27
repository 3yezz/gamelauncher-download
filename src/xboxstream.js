// Connexion directe aux consoles Xbox, sans passer par le site : compte Microsoft (code à saisir sur
// microsoft.com/link), puis session « Jouer à distance » chez Microsoft. L'image arrive ensuite en WebRTC
// (voir renderer/stream.js). Protocole non officiel, repris de deux projets sous licence MIT :
//   Greenlight — https://github.com/unknownskl/greenlight
//   xal-node   — https://github.com/unknownskl/xal-node
// Copyright (c) 2019-2023 UnknownSKL (Jim Kroon). Texte de la licence : THIRD-PARTY.txt
const { internetOnly, internetSdp } = require('./internet-ice');
const CLIENT_ID = '1f907974-e22b-4810-a9de-d9647380c97e'; // celui du lecteur web de xbox.com, comme Greenlight
const SCOPE = 'xboxlive.signin openid profile offline_access';
const TRANSFER_SCOPE = 'service::http://Passport.NET/purpose::PURPOSE_XBOX_CLOUD_CONSOLE_TRANSFER_TOKEN';
const OAUTH = 'https://login.microsoftonline.com/consumers/oauth2/v2.0';
const MARGIN = 60000; // un jeton est renouvelé une minute avant sa fin

const DEVICE_INFO = JSON.stringify({
  appInfo: { env: { clientAppId: 'Microsoft.GamingApp', clientAppType: 'native', clientAppVersion: '2203.1001.4.0', clientSdkVersion: '8.5.2', httpEnvironment: 'prod', sdkInstallId: '' } },
  dev: {
    hw: { make: 'Microsoft', model: 'Surface Pro', sdktype: 'native' },
    os: { name: 'Windows 11', ver: '22631.2715', platform: 'desktop' },
    displayInfo: { dimensions: { widthInPixels: 1920, heightInPixels: 1080 }, pixelDensity: { dpiX: 1, dpiY: 1 } },
  },
});
// refus de Xbox Live (champ XErr)
const XERR = {
  2148916233: 'Ce compte Microsoft n’a pas de profil Xbox : créez-le sur xbox.com',
  2148916235: 'Xbox Live n’est pas disponible dans le pays de ce compte',
  2148916236: 'Ce compte doit confirmer son âge sur xbox.com',
  2148916237: 'Ce compte doit confirmer son âge sur xbox.com',
  2148916238: 'Compte enfant : un adulte doit l’ajouter à une famille Microsoft',
};

const wait = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(new Error('Annulé'));
  const stop = () => { clearTimeout(t); reject(new Error('Annulé')); };
  const t = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
  signal?.addEventListener('abort', stop, { once: true });
});

async function request(fetch, url, { method = 'GET', headers = {}, json, form, signal } = {}) {
  const limit = AbortSignal.timeout(20000);
  let r, text;
  try {
    r = await fetch(url, {
      method,
      headers: { Accept: 'application/json', ...(json ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: json ? JSON.stringify(json) : form ? new URLSearchParams(form) : undefined,
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
    });
    text = await r.text();
  } catch (e) {
    if (signal?.aborted) throw new Error('Annulé');
    throw Object.assign(new Error('Pas de réponse de Microsoft : vérifiez la connexion Internet'), { cause: e });
  }
  let body = null;
  try { body = JSON.parse(text); } catch {}
  if (r.ok) return { status: r.status, body };
  const why = body?.errorDetails?.message || body?.message || body?.error_description?.split(/\r?\n/)[0] || '';
  throw Object.assign(new Error(XERR[body?.XErr] || `Microsoft a refusé la demande (${r.status})${why ? ` : ${why}` : ''}`), { status: r.status, code: body?.error });
}

// store : { get() → jeton de renouvellement ou null, set(jeton ou null) }
function createAccount({ store, fetch = globalThis.fetch }) {
  let access = null, streams = new Map(), xsts = {}; // { …, until } ; xsts : un jeton par service
  let renewing = null, login = null;
  const forget = () => { access = null; streams.clear(); xsts = {}; };
  const fresh = (t) => t && t.until - MARGIN > Date.now();

  function keep(body) {
    if (body.refresh_token) store.set(body.refresh_token);
    access = { token: body.access_token, until: Date.now() + body.expires_in * 1000 };
  }
  async function accessToken() {
    if (fresh(access)) return access.token;
    // plusieurs consoles ouvertes ensemble : une seule demande, le jeton de renouvellement change à chaque fois
    renewing ||= (async () => {
      const refresh = store.get();
      if (!refresh) throw new Error('Connectez d’abord votre compte Microsoft');
      try {
        const { body } = await request(fetch, `${OAUTH}/token`, { method: 'POST', form: { client_id: CLIENT_ID, grant_type: 'refresh_token', refresh_token: refresh, scope: SCOPE } });
        if (store.get() !== refresh) throw new Error('Le compte Microsoft a changé : réessayez'); // déconnexion pendant la demande
        keep(body);
      } catch (e) {
        if (e.code !== 'invalid_grant') throw e;
        store.set(null);
        forget();
        throw new Error('La connexion à votre compte Microsoft a expiré : reconnectez-vous');
      }
    })().finally(() => { renewing = null; });
    await renewing;
    return access.token;
  }
  async function xstsToken(service) {
    if (fresh(xsts[service])) return xsts[service];
    const headers = { 'x-xbl-contract-version': '1' };
    const user = (await request(fetch, 'https://user.auth.xboxlive.com/user/authenticate', { method: 'POST', headers, json: {
      Properties: { AuthMethod: 'RPS', RpsTicket: `d=${await accessToken()}`, SiteName: 'user.auth.xboxlive.com' },
      RelyingParty: 'http://auth.xboxlive.com', TokenType: 'JWT',
    } })).body;
    const x = (await request(fetch, 'https://xsts.auth.xboxlive.com/xsts/authorize', { method: 'POST', headers, json: {
      Properties: { SandboxId: 'RETAIL', UserTokens: [user.Token] }, RelyingParty: service, TokenType: 'JWT',
    } })).body;
    const who = x.DisplayClaims?.xui?.[0] || {};
    return (xsts[service] = { token: x.Token, xuid: who.xid, uhs: who.uhs, until: Date.parse(x.NotAfter) });
  }

  return {
    signedIn: () => !!store.get(),
    signOut() { login?.abort(); store.set(null); forget(); },
    cancelLogin() { login?.abort(); },
    // → { code, url, done } ; done se termine quand le code a été saisi (ou refusé, ou expiré)
    async login() {
      login?.abort();
      const ctl = login = new AbortController();
      const d = (await request(fetch, `${OAUTH}/devicecode`, { method: 'POST', form: { client_id: CLIENT_ID, scope: SCOPE }, signal: ctl.signal })).body;
      const poll = async () => {
        let every = (d.interval || 5) * 1000;
        const end = Date.now() + d.expires_in * 1000;
        while (Date.now() < end) {
          await wait(every, ctl.signal);
          try {
            const { body } = await request(fetch, `${OAUTH}/token`, { method: 'POST', signal: ctl.signal,
              form: { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: CLIENT_ID, device_code: d.device_code } });
            if (ctl.signal.aborted) throw new Error('Annulé');
            forget();
            return keep(body);
          } catch (e) {
            if (ctl.signal.aborted) throw e;
            if (e.code === 'slow_down') every += 5000;
            else if (e.code === 'authorization_declined') throw new Error('Connexion refusée sur la page Microsoft');
            else if (e.code === 'expired_token') break;
            else if (e.code && e.code !== 'authorization_pending') throw e; // sans code : coupure réseau, on réessaie
          }
        }
        throw new Error('Le code a expiré : recommencez');
      };
      return { code: d.user_code, url: d.verification_uri, done: poll() };
    },
    // service de streaming : { host, token }
    async streaming(mode = 'home') {
      const offer = mode === 'cloud' ? 'xgpuweb' : 'xhome';
      const cached = streams.get(offer);
      if (fresh(cached)) return cached;
      const origin = 'https://' + offer + '.gssv-play-prod.xboxlive.com';
      const token = (await xstsToken('http://gssv.xboxlive.com/')).token;
      const owner = store.get();
      const { body } = await request(fetch, origin + '/v2/login/user', { method: 'POST',
        headers: { 'x-gssv-client': 'XboxComBrowser' }, json: { token, offeringId: offer } });
      if (!owner || owner !== store.get()) throw new Error('Compte modifié, réessayez.');
      const regions = body?.offeringSettings?.regions || [];
      const base = new URL((regions.find(r => r.isDefault) || regions[0])?.baseUri || origin);
      if (!body?.gsToken || base.protocol !== 'https:' || !base.hostname.endsWith('.xboxlive.com')) throw new Error('Service Xbox indisponible');
      const session = { host: base.origin, token: body.gsToken, until: Date.now() + body.durationInSeconds * 1000 };
      streams.set(offer, session);
      return session;
    },
    // consoles du compte : [{ liveId, name, type, power }]
    async consoles() {
      const s = await this.streaming();
      const { body } = await request(fetch, `${s.host}/v6/servers/home?mr=50`, { headers: { Authorization: `Bearer ${s.token}` } });
      return (body?.results || []).filter((c) => /^[0-9A-F]{16}$/i.test(c.serverId || ''))
        .map((c) => ({ liveId: c.serverId.toUpperCase(), name: c.deviceName || 'Xbox', type: c.consoleType, power: c.powerState }));
    },
    // services Xbox Live du compte (succès, temps de jeu)
    async web() {
      const x = await xstsToken('http://xboxlive.com');
      return { xuid: x.xuid, authorization: `XBL3.0 x=${x.uhs};${x.token}` };
    },
    // la console demande ce jeton pour ouvrir la session au nom du compte
    async transferToken() {
      await accessToken(); // renouvelle d'abord la connexion si besoin
      return (await request(fetch, 'https://login.live.com/oauth20_token.srf', { method: 'POST',
        form: { client_id: CLIENT_ID, scope: TRANSFER_SCOPE, grant_type: 'refresh_token', refresh_token: store.get() } })).body.access_token;
    },
  };
}

// Une adresse Teredo (IPv6 2001:0000:…) contient l'adresse IPv4 et le port de la console, masqués par un XOR
function teredo(ip) {
  const [head, tail] = ip.toLowerCase().split('::');
  const a = head.split(':'), b = tail ? tail.split(':') : [];
  const w = (ip.includes('::') ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a).map((x) => parseInt(x, 16));
  if (w.length !== 8 || w.some(Number.isNaN) || w[0] !== 0x2001 || w[1] !== 0) return null;
  const hi = w[6] ^ 0xffff, lo = w[7] ^ 0xffff;
  return { ip: [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.'), port: w[5] ^ 0xffff };
}
function parseIce(value) {
  if (typeof value === 'string') return /^(a=)?candidate:/i.test(value.trim()) ? [{candidate:value.trim()}] : [];
  if (!value || typeof value !== 'object') return [];
  if (typeof value.candidate === 'string') return [value];
  return Object.values(value).flatMap(parseIce);
}
// Certaines sessions Xbox publient le point de terminaison uniquement dans /configuration.
function sessionAddresses(details) {
  const out = [];
  for (const [field, portField] of [['ipAddress','port'],['ipV4Address','ipV4Port'],['ipV6Address','ipV6Port']]) {
    const ip = details?.[field];
    if (!require('node:net').isIP(ip)) continue;
    for (const port of new Set([Number(details[portField]), 9002])) {
      if (!Number.isInteger(port) || port < 1 || port > 65535) continue;
      out.push({candidate: `candidate:${100+out.length} 1 udp 16777215 ${ip} ${port} typ host`, sdpMid:'0', sdpMLineIndex:0});
    }
  }
  return out;
}
function withTeredo(list) {
  return list.filter((c) => c?.candidate && !c.candidate.includes('end-of-candidates')).flatMap((c) => {
    const t = teredo(c.candidate.trim().split(/\s+/)[4] || '');
    const to = (candidate) => ({ candidate, sdpMid: c.sdpMid, sdpMLineIndex: Number(c.sdpMLineIndex) || 0 });
    const host = (n, port) => to(`candidate:${n} 1 UDP 1 ${t.ip} ${port} typ host`);
    return [...(t ? [host(10, 9002), host(11, t.port)] : []), to(c.candidate.replace(/^a=/, '').trim())];
  });
}

// Une session de streaming vers une console : open() → offer(sdp) → ice(candidats) → … → close()
function createSession({ account, liveId, productId, online = false, fetch = globalThis.fetch, locale = 'fr-FR', pollMs = 1000, keepaliveMs = 30000 }) {
  const ctl = new AbortController();
  const cloud = productId != null;
  if (cloud && (!/^[a-z0-9]{12}$/i.test(productId) || liveId)) throw new Error('Identifiant Cloud incorrect');
  const mode = cloud ? 'cloud' : 'home';
  const internet = online && !cloud;
  const peer = cloud ? 'Le service Cloud' : 'La console';
  let extra = [];
  let path = null, keepalive = null, closing = null;
  async function call(url, opts = {}) {
    const s = await account.streaming(mode);
    return request(fetch, s.host + url, { signal: ctl.signal, ...opts, headers: { Authorization: `Bearer ${s.token}`, 'X-MS-Device-Info': DEVICE_INFO } });
  }
  // le service répond 204 tant que la console n'a pas répondu
  async function answer(what, ms = 20000) {
    for (const end = Date.now() + ms; Date.now() < end; await wait(Math.min(750, pollMs), ctl.signal)) {
      const { body } = await call(`${path}/${what}`);
      if (body?.errorDetails?.code) throw new Error(`${peer} a refusé la connexion (${body.errorDetails.code})`);
      if (body?.exchangeResponse) return JSON.parse(body.exchangeResponse);
    }
    throw new Error(`${peer} n’a pas répondu à temps`);
  }
  const release = () => call(path, { method: 'DELETE', signal: undefined }).catch(() => {});
  return {
    async open(onStep = () => {}, ms = cloud ? 1200000 : 90000) {
      onStep('account');
      if (internet) {
        onStep('online');
        const consoles = await account.consoles();
        if (!consoles.some(c => c.liveId === liveId)) throw new Error('Cette Xbox est absente du compte relié. Vérifiez le compte et les fonctionnalités à distance de la console.');
        if (ctl.signal.aborted) throw new Error('Annulé');
      }
      await account.streaming(mode);
      let titleId = '';
      if (cloud) {
        onStep('catalog');
        const { body } = await call('/v2/titles?mr=5000');
        const titles = Array.isArray(body) ? body : body?.results || body?.titles || [];
        const game = titles.find(t => String(t.details?.productId || t.productId).toUpperCase() === productId.toUpperCase());
        if (!game?.titleId) throw new Error('Jeu absent du catalogue Cloud de ce compte. Essayez le site Xbox.');
        titleId = game.titleId;
      }
      if (ctl.signal.aborted) throw new Error('Annulé');
      onStep(cloud ? 'cloud' : 'console');
      // pas d'annulation pendant cette demande : il faut connaître la session créée pour pouvoir la libérer
      const { body } = await call(`/v5/sessions/${mode}/play`, { method: 'POST', signal: undefined, json: {
        titleId, systemUpdateGroup: '', clientSessionId: '', serverId: cloud ? '' : liveId, fallbackRegionNames: [],
        settings: {
          nanoVersion: 'V3;WebrtcTransport.dll', enableTextToSpeech: false, highContrast: 0, locale, useIceConnection: false,
          timezoneOffsetMinutes: -new Date().getTimezoneOffset(), sdkType: 'web', osName: 'windows',
        },
      } });
      const p = `/${String(body?.sessionPath || '').replace(/^\/+/, '')}`;
      if (!/^\/v\d+\/sessions\/(home|cloud)\/[\w-]+$/.test(p) || p.split('/')[3] !== mode) throw new Error('Réponse inattendue du service de streaming');
      path = p;
      if (ctl.signal.aborted) { await release(); throw new Error('Annulé'); }
      let sent = false;
      for (const end = Date.now() + ms; Date.now() < end; await wait(pollMs, ctl.signal)) {
        const st = (await call(`${path}/state`)).body || {};
        if (st.state === 'Provisioned') {
          if (internet) {
            const config = await call(`${path}/configuration`, {signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(3500)])}).catch(() => null);
            if (ctl.signal.aborted) throw new Error('Annulé');
            extra = sessionAddresses(config?.body?.serverDetails);
          }
          return;
        }
        if (cloud && st.state === 'WaitingForResources') onStep('queue');
        if (['Failed', 'Ended', 'Cancelled'].includes(st.state)) throw new Error(`${peer} a refusé la session${st.errorDetails ? ` (${[st.errorDetails.code, st.errorDetails.message].filter(Boolean).join(' : ')})` : ''}`);
        if (st.state === 'ReadyToConnect' && !sent) {
          await call(`${path}/connect`, { method: 'POST', json: { userToken: await account.transferToken() } });
          sent = true;
        }
      }
      if (cloud) throw new Error('Attente Cloud trop longue. Réessayez ou passez par le site Xbox.');
      throw new Error('La console ne répond pas : vérifiez que « Fonctionnalités à distance » est activé dans ses paramètres');
    },
    async offer(sdp) {
      const v = (minVersion, maxVersion) => ({ minVersion, maxVersion });
      await call(`${path}/sdp`, { method: 'POST', json: { messageType: 'offer', sdp: internet ? internetSdp(sdp) : sdp, configuration: {
        chatConfiguration: { bytesPerSample: 2, expectedClipDurationMs: 20, format: { codec: 'opus', container: 'webm' }, numChannels: 1, sampleFrequencyHz: 24000 },
        chat: v(1, 1), control: v(1, 3), input: v(1, 8), message: v(1, 1),
      } } });
      const response = (await answer('sdp')).sdp;
      return internet ? internetSdp(response) : response;
    },
    async ice(candidates) {
      if (internet) candidates = internetOnly(candidates);
      await call(`${path}/ice`, { method: 'POST', json: { messageType: 'iceCandidate', candidate: candidates } });
      const remote = withTeredo([...parseIce(await answer('ice')), ...extra]);
      const list = internet ? internetOnly(remote) : remote;
      if (internet && !list.length) throw new Error('Xbox ne fournit aucune adresse Internet utilisable pour cette console.');
      if (ctl.signal.aborted) throw new Error('Annulé');
      clearInterval(keepalive);
      keepalive = setInterval(() => call(`${path}/keepalive`, { method: 'POST', json: {} }).catch((e) => console.error('Stream :', e.message)), keepaliveMs);
      return list;
    },
    // libère la console tout de suite, au lieu d'attendre que Microsoft constate l'absence du PC
    close() {
      clearInterval(keepalive);
      ctl.abort();
      return closing ||= path ? release() : Promise.resolve();
    },
  };
}

function cloudProduct(url) {
  try {
    const u = new URL(url);
    if (!['https://www.xbox.com','https://play.xbox.com'].includes(u.origin)) return null;
    const match = u.pathname.match(/^\/(?:[a-z]{2}-[a-z]{2}\/)?(?:play\/launch\/[^/]+\/|stream\/)([a-z0-9]{12})(?:\/|$)/i);
    return match ? match[1].toUpperCase() : null;
  } catch { return null; }
}

module.exports = { sessionAddresses, parseIce, cloudProduct, createAccount, createSession, teredo, withTeredo };
