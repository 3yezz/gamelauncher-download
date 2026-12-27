// Données de la fiche d'un jeu : description, PEGI et images (catalogues publics Xbox et Steam),
// succès (Steam avec la clé enregistrée, Xbox avec le compte relié), captures d'écran de ce PC.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const DAY = 86400e3;
const ENT = { amp: '&', quot: '"', lt: '<', gt: '>', nbsp: ' ', '#39': "'" };
const plain = (s) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&(amp|quot|lt|gt|nbsp|#39);/g, (_, e) => ENT[e]).replace(/\s+/g, ' ').trim();
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[™®©]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');

// Contenus signalés par PEGI : codes du Microsoft Store (PEGI:ExtVio…) ou texte anglais de Steam
const PEGI = [
  [/InGamPur|InAppPur|in-?game purchase/i, 'Achats intégrés', true],
  [/IncRanIte|random item/i, 'Objets aléatoires', true],
  [/UsersInteract|UseInt|online/i, 'Interactions en ligne', true],
  [/ExtVio|extreme violence/i, 'Violence extrême'], [/Vio/i, 'Violence'], [/Lan/i, 'Langage grossier'], [/Sex|nudity/i, 'Sexe'],
  [/Drug/i, 'Drogue'], [/Fea|Horror/i, 'Peur'], [/Gam?b/i, 'Jeux de hasard'], [/Dis/i, 'Discrimination'],
];
function pegi(age, words) {
  age = Number(age);
  if (![3, 7, 12, 16, 18].includes(age)) return null;
  const tags = new Set(), extras = new Set();
  for (const w of words) {
    const hit = PEGI.find(([re]) => re.test(w));
    if (hit) (hit[2] ? extras : tags).add(hit[1]);
  }
  return { age, tags: [...tags], extras: [...extras] };
}

// Genres du Microsoft Store (en anglais) et de Steam (en français), sous un même nom
const GENRES = {
  'Action & adventure': ['Action', 'Aventure'], 'Role playing': ['RPG'], Shooter: ['Tir'], 'Racing & flying': ['Course'], 'Course automobile': ['Course'],
  Strategy: ['Stratégie'], Fighting: ['Combat'], Platformer: ['Plateforme'], 'Puzzle & trivia': ['Réflexion'], 'Family & kids': ['Famille'], Sport: ['Sports'],
  Simulation: ['Simulation'], Sports: ['Sports'], Action: ['Action'], Aventure: ['Aventure'], RPG: ['RPG'], Stratégie: ['Stratégie'], Indépendant: ['Indépendant'],
  Occasionnel: ['Occasionnel'], 'Massivement multijoueur': ['Multijoueur'], 'Multi-Player Online Battle Arena': ['Multijoueur'], Music: ['Musique'], 'Card & board': ['Cartes et plateau'],
};
const genresOf = (list) => [...new Set(list.flatMap((n) => GENRES[n] || []))];
const yearIn = (s) => { const y = Number(String(s || '').match(/\b(19[789]\d|20\d\d)\b/)?.[1]); return y || null; };

// cacheFile : fiches déjà lues (30 jours) ; steam() → { key, id, dir } ; xbox() → compte relié ou null
module.exports = function createDetails({ cacheFile, steam, xbox, captureDirs, fetch = (...a) => globalThis.fetch(...a) }) {
  let cache = null;
  const pending = new Map(); // une seule demande à la fois pour une même fiche
  function cached(key, read) {
    if (!pending.has(key)) pending.set(key, load(key, read).finally(() => pending.delete(key)));
    return pending.get(key);
  }
  async function load(key, read) {
    if (!cache) { try { cache = JSON.parse(fs.readFileSync(cacheFile(), 'utf8')); } catch { cache = {}; } }
    const c = cache[key];
    const old = c?.v?.shots && !c.v.genres; // fiche lue avant l'ajout des genres
    if (c && !old && Date.now() - c.at < (c.v ? 30 * DAY : DAY)) return c.v; // introuvable : on réessaie le lendemain
    const v = await read();
    cache[key] = { at: Date.now(), v };
    fs.writeFileSync(cacheFile(), JSON.stringify(cache));
    return v;
  }
  async function json(url, opts = {}) {
    const r = await fetch(url, { signal: AbortSignal.timeout(15000), ...opts });
    if (!r.ok) throw Object.assign(new Error(`Erreur ${r.status}`), { status: r.status });
    return r.json();
  }

  const productId = (g) => g.productId || (g.link || g.cloudUrl || '').match(/xbox\.com\/.*\/([A-Z0-9]{12})\b/i)?.[1]?.toUpperCase() || null;
  const fromXbox = (id, inPack = false) => cached(`ms:${id}`, async () => {
    const p = (await json(`https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${id}&market=FR&languages=fr-fr`)).Products?.[0];
    if (!p) return null;
    const l = p.LocalizedProperties?.[0] || {};
    const rating = (p.MarketProperties?.[0]?.ContentRatings || []).find((r) => r.RatingSystem === 'PEGI');
    const titleId = (p.AlternateIds || []).find((a) => a.IdType === 'XboxTitleId')?.Value || null;
    // pack ou édition spéciale : les succès et la vraie description sont ceux du jeu qu'il contient
    const pack = (p.DisplaySkuAvailabilities || []).flatMap((d) => d.Sku?.Properties?.BundledSkus || []);
    const main = pack.find((b) => b.IsPrimary) || pack[0];
    const base = !titleId && !inPack && main ? await fromXbox(main.BigId, true) : null;
    return {
      publisher: l.PublisherName || '', description: (main?.IsPrimary && base?.description) || plain(l.ShortDescription || l.ProductDescription),
      pegi: rating ? pegi(rating.RatingId.split(':')[1], [...(rating.RatingDescriptors || []), ...(rating.InteractiveElements || [])]) : null,
      shots: (l.Images || []).filter((i) => i.ImagePurpose === 'Screenshot').slice(0, 12).map(({ Uri }) => {
        const url = Uri.startsWith('//') ? `https:${Uri}` : Uri;
        return { thumb: `${url}?w=640`, url: `${url}?w=1920` };
      }),
      titleId: titleId || base?.titleId || null,
      genres: genresOf([p.Properties?.Category, ...(p.Properties?.Categories || [])]),
      year: yearIn(p.MarketProperties?.[0]?.OriginalReleaseDate),
      page: `https://www.xbox.com/fr-FR/games/store/jeu/${id}`,
    };
  });
  const fromSteam = (id) => cached(`steam:${id}`, async () => {
    const d = (await json(`https://store.steampowered.com/api/appdetails?appids=${id}&l=french&cc=fr`))[id]?.data;
    if (!d) return null;
    return {
      publisher: d.publishers?.[0] || '', description: plain(d.short_description),
      pegi: d.ratings?.pegi ? pegi(d.ratings.pegi.rating, String(d.ratings.pegi.descriptors || '').split(/[\r\n,]+/).filter(Boolean)) : null,
      shots: (d.screenshots || []).slice(0, 12).map((s) => ({ thumb: s.path_thumbnail, url: s.path_full })),
      genres: genresOf((d.genres || []).map((x) => x.description)),
      year: d.release_date?.coming_soon ? null : yearIn(d.release_date?.date),
      page: `https://store.steampowered.com/app/${id}`,
    };
  });
  // jeu PC sans identifiant : seulement si un jeu Steam porte exactement le même nom
  const steamIdByName = (name) => cached(`nom:${norm(name)}`, async () =>
    (await json(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(name)}&l=french&cc=fr`)).items
      ?.find((x) => x.type === 'app' && norm(x.name) === norm(name))?.id || null);

  async function info(g) {
    const ms = productId(g);
    if (ms) { const d = await fromXbox(ms); if (d) return d; }
    const link = g.link?.match(/(?:store\.steampowered\.com\/app|steam:\/\/(?:rungameid|run))\/(\d{1,9})\b/i)?.[1];
    const id = g.source === 'steam' ? g.appId : link || (['manual', 'epic', 'xbox'].includes(g.source) ? await steamIdByName(g.name) : null);
    return id ? fromSteam(id) : null;
  }

  // → null (pas de succès), { need: 'xbox' | 'steam' } ou { earned, total, score, maxScore, recent: [{ name, icon }] }
  async function achievements(g) {
    if (g.source === 'steam') {
      const { key, id } = await steam();
      if (!key || !id) return { need: 'steam' };
      const q = `key=${encodeURIComponent(key)}&appid=${g.appId}&l=french`;
      let mine;
      try {
        mine = (await json(`https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v1/?${q}&steamid=${id}`)).playerstats?.achievements;
      } catch (e) {
        if (e.status === 400) return null; // jeu sans succès
        if (e.status === 403) throw new Error('Succès Steam illisibles : profil privé ou clé refusée');
        throw e;
      }
      if (!mine?.length) return null;
      const won = mine.filter((a) => a.achieved).sort((a, b) => b.unlocktime - a.unlocktime);
      const schema = won.length ? await json(`https://api.steampowered.com/ISteamUserStats/GetSchemaForGame/v2/?${q}`).catch(() => null) : null;
      const icon = (n) => schema?.game?.availableGameStats?.achievements?.find((a) => a.name === n)?.icon || null;
      return { earned: won.length, total: mine.length, recent: won.slice(0, 3).map((a) => ({ name: a.name || a.apiname, icon: icon(a.apiname) })) };
    }
    const ms = productId(g);
    const titleId = ms && (await fromXbox(ms))?.titleId;
    if (!titleId) return null;
    const account = xbox();
    if (!account) return { need: 'xbox' };
    const { xuid, authorization } = await account.web();
    const headers = { Authorization: authorization, 'x-xbl-contract-version': '2', 'Accept-Language': 'fr-FR' };
    const list = (await json(`https://achievements.xboxlive.com/users/xuid(${xuid})/achievements?titleId=${titleId}&maxItems=1000`, { headers })).achievements || [];
    const played = await json('https://userstats.xboxlive.com/batch', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ arrangebyfield: 'xuid', xuids: [xuid], stats: [{ name: 'MinutesPlayed', titleId }] }) }).catch(() => null);
    const minutes = Number(played?.statlistscollection?.[0]?.stats?.[0]?.value) || 0;
    if (!list.length) return minutes ? { playtime: minutes * 60 } : null;
    const score = (a) => Number((a.rewards || []).find((r) => r.type === 'Gamerscore')?.value) || 0;
    const sum = (l) => l.reduce((n, a) => n + score(a), 0);
    const when = (a) => Date.parse(a.progression?.timeUnlocked) || 0;
    const won = list.filter((a) => a.progressState === 'Achieved').sort((a, b) => when(b) - when(a));
    return {
      earned: won.length, total: list.length, score: sum(won), maxScore: sum(list), playtime: minutes * 60,
      recent: won.slice(0, 3).map((a) => ({ name: a.name, icon: (a.mediaAssets || []).find((m) => m.type === 'Icon')?.url?.replace(/^http:/, 'https:') || null })),
    };
  }

  // Captures du lanceur et de la Xbox Game Bar (le nom du fichier commence par celui du jeu), et de Steam
  async function captures(g) {
    const out = [];
    const add = (dir, ok, thumbDir) => {
      let files;
      try { files = fs.readdirSync(dir); } catch { return; }
      for (const f of files) {
        if (!/\.(png|jpe?g)$/i.test(f) || !ok(f)) continue;
        const file = path.join(dir, f), thumb = thumbDir && path.join(thumbDir, f);
        const url = pathToFileURL(file).href;
        try { out.push({ at: fs.statSync(file).mtimeMs, url, thumb: thumb && fs.existsSync(thumb) ? pathToFileURL(thumb).href : url }); } catch {}
      }
    };
    // ce qui suit le nom doit être une date : « Forza Horizon » ne prend pas les captures de « Forza Horizon 5 »
    const name = norm(g.name);
    const mine = (f) => norm(f.replace(/\.\w+$/, '').replace(/[\s_-]+(\d{4}[-_]\d{1,2}[-_]\d{1,2}|\d{1,2}[-_]\d{1,2}[-_]\d{4}).*$/, '')) === name;
    if (name) for (const dir of captureDirs()) add(dir, mine);
    if (g.source === 'steam') {
      const { id, dir } = await steam();
      if (id && dir) {
        const shots = path.join(dir, 'userdata', String(BigInt(id) & 0xffffffffn), '760', 'remote', String(g.appId), 'screenshots');
        add(shots, () => true, path.join(shots, 'thumbnails'));
      }
    }
    return out.sort((a, b) => b.at - a.at).slice(0, 30);
  }
  return { info, achievements, captures };
};
