// Dessins des écrans d'installation (carte : dessin à gauche, contenu à droite), aux couleurs de l'app.
// Un seul fichier pour la console, Game Launcher (copie : src\renderer\illus.js) et le programme de l'ISO (images
// fabriquées par brand\build-illus.js). Couleurs : --il-a (claire) et --il-b (foncée).
const ILLUS = {
  globe: `<circle cx="140" cy="158" r="112" fill="url(#G)"/>
    <g clip-path="url(#C)"><path d="M28 96q34-10 58 6t16 40-34 30-22 34-24 22-40-20V96z" fill="#fff" opacity=".2"/>
    <path d="M150 40q30 18 62 12t52 40-8 44-40-2-34 6-22-24-24-16-12-34 26-26z" fill="#fff" opacity=".2"/>
    <path d="M132 186q28-14 54 4t24 42-26 36-38 12-22-36-8-34 16-24z" fill="#fff" opacity=".2"/></g>
    <ellipse cx="140" cy="158" rx="50" ry="112" fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="3"/>
    <path d="M28 158h224" stroke="#fff" stroke-opacity=".22" stroke-width="3"/>
    <path d="M288 92 166 122l34 22z" fill="#fff"/><path d="M288 92 200 144l10 44z" fill="#ffd9df"/><path d="M200 144l10 44 14-30z" fill="#c9a7ae"/>`,
  disk: `<rect x="38" y="66" width="224" height="168" rx="28" fill="url(#G)"/>
    <rect x="62" y="90" width="176" height="76" rx="14" fill="#fff" opacity=".16"/>
    <path d="M84 114h74M84 138h46" stroke="#fff" stroke-width="9" stroke-linecap="round" opacity=".8"/>
    <circle cx="82" cy="200" r="9" fill="#fff"/><circle cx="110" cy="200" r="9" fill="#fff" opacity=".4"/>
    <circle cx="222" cy="214" r="50" fill="url(#L)"/><path d="M222 190v44m-20-18 20 20 20-20" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`,
  warn: `<path d="M150 62 252 236H48z" fill="url(#G)" stroke="url(#G)" stroke-width="44" stroke-linejoin="round"/>
    <path d="M150 112v64" stroke="#fff" stroke-width="20" stroke-linecap="round"/><circle cx="150" cy="214" r="13" fill="#fff"/>`,
  copy: `<rect x="128" y="34" width="104" height="104" rx="12" fill="#fff"/>
    <rect x="44" y="96" width="130" height="130" rx="14" fill="url(#G)"/><rect x="44" y="140" width="86" height="86" rx="12" fill="#000" opacity=".28"/>
    <rect x="44" y="184" width="42" height="42" rx="9" fill="#ffb3c0"/><circle cx="196" cy="212" r="62" fill="url(#L)"/>`,
  ok: `<circle cx="150" cy="150" r="124" fill="#fff" opacity=".07"/><circle cx="150" cy="150" r="98" fill="url(#G)"/>
    <path d="m104 152 32 32 62-66" fill="none" stroke="#fff" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>`,
  err: `<circle cx="150" cy="150" r="124" fill="#fff" opacity=".07"/><circle cx="150" cy="150" r="98" fill="url(#G)"/>
    <path d="m114 114 72 72m0-72-72 72" stroke="#fff" stroke-width="20" stroke-linecap="round"/>`,
  wifi: `<g fill="none" stroke="url(#U)" stroke-width="27"><path d="M28 124a172 172 0 0 1 244 0"/><path d="M68 166a116 116 0 0 1 164 0"/><path d="M108 207a60 60 0 0 1 84 0"/></g><circle cx="150" cy="246" r="23" fill="url(#U)"/>`,
};
let illusN = 0;
function illus(name) {
  const n = `il${++illusN}`; // dégradés propres à chaque dessin
  const g = (id, x, a, b) => `<linearGradient id="${n}${id}" ${x}>${a}${b}</linearGradient>`;
  const s = (o, c) => `<stop offset="${o}" style="stop-color:${c}"/>`;
  const A = 'var(--il-a, #f0607a)', B = 'var(--il-b, #8e2242)';
  return `<svg class="illus" viewBox="0 0 300 300" aria-hidden="true"><defs>${g('G', 'x1="0" y1="0" x2="1" y2="1"', s(0, A), s(1, B))}${g('L', 'x1="0" y1="0" x2="1" y2="1"', s(0, '#ffb3c0'), s(1, A))}`
    + `${g('U', 'gradientUnits="userSpaceOnUse" x1="20" y1="60" x2="280" y2="250"', s(0, A), s(1, B))}<clipPath id="${n}C"><circle cx="140" cy="158" r="112"/></clipPath></defs>${ILLUS[name].replace(/url\(#(\w)\)/g, `url(#${n}$1)`)}</svg>`;
}
if (typeof module !== 'undefined') module.exports = { illus, ILLUS };
