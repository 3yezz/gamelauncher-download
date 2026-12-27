// Historique de jeu : temps joué jour par jour et date de chaque lancement, déduits des changements de la
// bibliothèque à chaque enregistrement (tous les types de jeux passent par là). Sert au récap de l'année.
// { since, base: { id: s }, seen: { id: [temps, dernière session] }, days: { '2026-12-19': { id: s } }, starts: [[id, date]] }
// base : temps déjà compté avant la création de l'historique, rattaché à cette première année
const fs = require('fs');
const path = require('path');

const pad = (n) => String(n).padStart(2, '0');
const dayOf = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const yearOf = (ts) => new Date(ts).getFullYear();

module.exports = function createHistory(file, now = Date.now) {
  let h = null;
  function load() {
    if (h) return h;
    try {
      h = JSON.parse(fs.readFileSync(file(), 'utf8'));
      if (!h.since || !h.seen || !h.days || !h.starts) throw new Error('incomplet');
    } catch {
      if (fs.existsSync(file())) fs.copyFileSync(file(), `${file()}.illisible`); // gardé de côté, jamais écrasé sans copie
      h = { since: now(), base: {}, seen: {}, days: {}, starts: [] };
    }
    return h;
  }
  function track(games) {
    load();
    let changed = false;
    for (const g of games) {
      const time = Math.max(0, Math.round(g.playtime || 0)), last = g.lastPlayed || 0;
      const was = h.seen[g.id];
      if (was && was[0] === time && was[1] === last) continue;
      if (!was && !time && !last) continue;
      changed = true;
      if (!was) {
        // Steam donne le temps de toute la vie du jeu : il ne peut pas être attribué à cette année
        if (time && g.source !== 'steam' && yearOf(now()) === yearOf(h.since)) h.base[g.id] = time;
      } else if (time > was[0]) {
        const d = (h.days[dayOf(now())] ||= {});
        d[g.id] = (d[g.id] || 0) + time - was[0];
      }
      // un émulateur note aussi l'heure, à quelques secondes près : ce n'est pas un deuxième lancement
      // premier relevé : une dernière partie d'une autre année ne suffit pas à raconter cette année-là
      if (last && last > (was?.[1] || 0) && (was || yearOf(last) === yearOf(now())) && !h.starts.some(([id, at]) => id === g.id && Math.abs(at - last) < 600e3)) h.starts.push([g.id, last]);
      h.seen[g.id] = [time, last];
    }
    if (!changed) return;
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(`${file()}.tmp`, JSON.stringify(h));
    fs.renameSync(`${file()}.tmp`, file());
  }
  function years() {
    load();
    return [...new Set([...h.starts.map(([, at]) => yearOf(at)), ...Object.keys(h.days).map((d) => +d.slice(0, 4)), ...(Object.keys(h.base).length ? [yearOf(h.since)] : [])])].sort();
  }
  // Bilan d'une année ; games : jeux encore présents dans le lanceur
  function year(y, games) {
    load();
    const known = new Set(games.map((g) => g.id));
    const per = new Map();
    const of = (id) => per.get(id) || per.set(id, { id, time: 0, starts: 0, first: null }).get(id);
    const months = Array.from({ length: 12 }, () => ({ time: 0, ids: new Set() }));
    const hours = Array(24).fill(0);
    if (yearOf(h.since) === y) for (const [id, s] of Object.entries(h.base)) if (known.has(id)) of(id).time += s;
    let best = null; // plus grosse journée
    for (const [day, list] of Object.entries(h.days)) {
      if (+day.slice(0, 4) !== y) continue;
      let sum = 0;
      for (const [id, s] of Object.entries(list)) {
        if (!known.has(id)) continue;
        of(id).time += s;
        sum += s;
        const m = months[+day.slice(5, 7) - 1];
        m.time += s;
        m.ids.add(id);
      }
      if (sum > (best?.time || 0)) best = { day, time: sum };
    }
    let count = 0;
    for (const [id, at] of h.starts) {
      if (yearOf(at) !== y || !known.has(id)) continue;
      const g = of(id);
      g.starts++;
      g.first = Math.min(g.first || Infinity, at);
      months[new Date(at).getMonth()].ids.add(id);
      hours[new Date(at).getHours()]++;
      count++;
    }
    return {
      year: y, since: h.since, hours, starts: count, best,
      games: [...per.values()].sort((a, b) => b.time - a.time || b.starts - a.starts),
      months: months.map((m) => ({ time: m.time, games: m.ids.size })),
    };
  }
  return { track, years, year };
};
