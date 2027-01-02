// Icônes SVG de l'interface (trait, grille 24×24) : elles prennent la couleur et la taille du texte autour.
// Utilisation : ico('cloud') dans du HTML généré, ou <span data-ico="cloud"></span> dans index.html.
const ico = (() => {
const FOLDER = 'M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z';
const STAR = 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z';
const p = (...d) => d.map((x) => `<path d="${x}"/>`).join('');
const ICONS = {
  // jeux et plateformes
  gamepad: p('M7 7h10a5 5 0 0 1 4.9 4.2l.8 4.6a2.6 2.6 0 0 1-4.6 2L16 15H8l-2.1 2.8a2.6 2.6 0 0 1-4.6-2l.8-4.6A5 5 0 0 1 7 7z', 'M8 9.5v3M6.5 11h3M15 11h.01M17.5 11h.01'),
  joystick: p('M12 9v7', 'M5 16h14a1 1 0 0 1 1 1v3H4v-3a1 1 0 0 1 1-1z', 'M7 13h2') + '<circle cx="12" cy="6" r="3"/>',
  xbox: p('M5.8 18.5C7.5 14.5 9.8 11.3 12 9.3c2.2 2 4.5 5.2 6.2 9.2', 'M7.3 4.3C9.2 4.6 10.8 5.5 12 6.6c1.2-1.1 2.8-2 4.7-2.3') + '<circle cx="12" cy="12" r="9"/>',
  steam: p('M3.2 13.3l4 1.7M10.3 14.6l3-2.8') + '<circle cx="12" cy="12" r="9"/><circle cx="15" cy="9.5" r="2.8"/><circle cx="8.8" cy="15.8" r="1.9"/>',
  epic: p('M5 3h14v13.5L12 21l-7-4.5z', 'M14.5 7h-5v7h5M9.5 10.5h4'),
  pc: p('M6 8h2M6 11h2M13 20h6M16 16v4') + '<rect x="3" y="4" width="8" height="16" rx="1.5"/><path d="M14 7h6a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 20 16h-6"/>',
  switch: p('M7 5H6a3.5 3.5 0 0 0-3.5 3.5v7A3.5 3.5 0 0 0 6 19h1zM17 5h1a3.5 3.5 0 0 1 3.5 3.5v7A3.5 3.5 0 0 1 18 19h-1zM7 6.5h10M7 17.5h10', 'M4.8 9.5h.01M19.2 14h.01'),
  playstation: p('M7 3.5 10.2 9H3.8z', 'm14.8 14.8 5 5M19.8 14.8l-5 5') + '<circle cx="17.3" cy="6.5" r="3"/><rect x="4.3" y="14.5" width="5.5" height="5.5"/>',
  wii: p('M6 8v5M17.5 7.5v2M16.5 8.5h2M17.5 13h.01M17.5 16.5h.01') + '<rect x="3" y="3" width="7" height="18" rx="1"/><rect x="14.5" y="4" width="6" height="16" rx="1.5"/>',
  gamecube: p('M12 3l8 4.5v9L12 21l-8-4.5v-9z', 'M4 7.5l8 4.5 8-4.5M12 12v9'),
  gba: p('M5.5 6h13A3.5 3.5 0 0 1 22 9.5V14a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V9.5A3.5 3.5 0 0 1 5.5 6z', 'M4.7 10.5v3M19.3 10.5h.01M19.3 13.5h.01') + '<rect x="7.5" y="9" width="9" height="6" rx=".8"/>',
  console: p('M10 6.5h.01M12 6.5h.01M14 6.5h.01M10 9h.01M12 9h.01M14 9h.01M9 17.5h3') + '<rect x="6" y="3" width="12" height="18" rx="1.5"/>',
  cloud: p('M7 19a4.5 4.5 0 0 1-.6-8.96 6 6 0 0 1 11.5 1.5A3.8 3.8 0 0 1 17.5 19z'),
  play: p('M7 4.5v15l12-7.5z'),
  external: p('M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5'),
  user: p('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0'),
  shield: p('M12 3l7.5 2.8V11c0 4.8-3.1 8.2-7.5 10-4.4-1.8-7.5-5.2-7.5-10V5.800z'),
  gift: p('M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7S10.500 3 8 3.500 8 7 12 7s4.500-3 1.800-3.500S12 7 12 7z'),
  pause: p('M8 5v14M16 5v14'),
  // actions
  download: p('M12 4v11M7 10.5l5 5 5-5M5 20h14'),
  install: p('M12 3v9M8.5 8.5 12 12l3.5-3.5', 'M3 14v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4h-5l-1.5 2.5h-5L8 14z'),
  plus: p('M12 5v14M5 12h14'),
  close: p('m6 6 12 12M18 6 6 18'),
  check: p('m5 12.5 4.5 4.5L19 7.5'),
  edit: p('M4 20l1-4.5L16 4.5a2.1 2.1 0 0 1 3 0l.5.5a2.1 2.1 0 0 1 0 3L8.5 19z', 'm14 6.5 3.5 3.5'),
  refresh: p('M20 11a8 8 0 0 0-14.3-4L4 9M4 4v5h5', 'M4 13a8 8 0 0 0 14.3 4L20 15M20 20v-5h-5'),
  undo: p('M4 4v5h5', 'M4.5 9A8.5 8.5 0 1 1 3.5 13'),
  search: p('m20 20-4.3-4.3') + '<circle cx="10.5" cy="10.5" r="6.5"/>',
  power: p('M12 3v9', 'M17.7 6.5a8 8 0 1 1-11.4 0'),
  bluetooth: p('M7 7.5l10 9-5 4.5V3l5 4.5-10 9'),
  wifi: p('M2.5 9a14 14 0 0 1 19 0', 'M5.5 12.3a9.5 9.5 0 0 1 13 0', 'M8.6 15.6a5 5 0 0 1 6.8 0', 'M12 19.2h.01'),
  trash: p('M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13', 'M10 11v5.5M14 11v5.5'),
  bug: p('M8 9a4 4 0 0 1 8 0v6a4 4 0 0 1-8 0z', 'M9 6 7 3.5M15 6l2-2.5M8 10H4M8 14H4M20 10h-4M20 14h-4M9 18l-3 2.5M15 18l3 2.5M12 9v9'),
  qr: p('M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h2.5v2.5', 'M20 14v2.5', 'M14 20h2.5', 'M20 19.5v.5h-.5'),
  globe: p('M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18', 'M3 12h18', 'M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9', 'M12 3c-2.5 2.6-3.8 5.6-3.8 9s1.3 6.4 3.8 9'),
  link: p('M10 14a4.5 4.5 0 0 0 6.4 0l3-3A4.5 4.5 0 0 0 13 4.6L11.5 6', 'M14 10a4.5 4.5 0 0 0-6.4 0l-3 3A4.5 4.5 0 0 0 11 19.4l1.5-1.4'),
  backspace: p('M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6-7z', 'm12 9.5 5 5M17 9.5l-5 5'),
  shuffle: p('M3 7h3.5c5 0 5.5 10 10.5 10H21M3 17h3.5c1.8 0 3-1.2 4-2.8M13.5 9.5C14.4 8 15.5 7 17 7h4', 'm18 4 3 3-3 3M18 14l3 3-3 3'),
  clock: p('M12 7v5l3.5 2') + '<circle cx="12" cy="12" r="9"/>',
  filter: p('M4 7h16M7 12h10M10 17h4'),
  down: p('m6 9 6 6 6-6'),
  home: p('m3.5 11 8.5-7 8.5 7', 'M6 9.5V20h4.5v-5.5h3V20H18V9.5'),
  gear: p('M10.3 3h3.4l.6 2.6 1.7 1 2.6-.8 1.7 2.9-2 1.9v2l2 1.9-1.7 2.9-2.6-.8-1.7 1-.6 2.6h-3.4l-.6-2.6-1.7-1-2.6.8-1.7-2.9 2-1.9v-2l-2-1.9 1.7-2.9 2.6.8 1.7-1z') + '<circle cx="12" cy="11.6" r="2.8"/>',
  // objets
  trophy: p('M7 4h10v6a5 5 0 0 1-10 0z', 'M7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5a3.5 3.5 0 0 1-3.5 3.5M12 15v4M8.5 20h7'),
  star: p(STAR),
  'star-full': `<path d="${STAR}" fill="currentColor"/>`,
  image: p('m4 17 5-5 4 4 2.5-2.5L20 18') + '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="15.5" cy="9" r="1.5"/>',
  folder: p(FOLDER),
  'folder-open': p('M4 18V7a2 2 0 0 1 2-2h3.5l2 2.5H18a2 2 0 0 1 2 2V11', 'M4 19l2.6-7a1.5 1.5 0 0 1 1.4-1h12.6a1 1 0 0 1 1 1.3L19.5 18a1.5 1.5 0 0 1-1.4 1z'),
  books: p('M4 4h4v16H4zM8 4h4v16H8z', 'm13 5.5 3.8-1L21 19l-3.8 1z', 'M4 8h8'),
  monitor: p('M9 21h6M12 17v4') + '<rect x="3" y="4" width="18" height="13" rx="2"/>',
  key: p('m10.7 13.3 8.8-8.8M16 8l3 3M13.5 10.5l2 2') + '<circle cx="7.5" cy="16.5" r="4.5"/>',
  sliders: p('M4 7h8M18 7h2M4 17h2M12 17h8') + '<circle cx="15" cy="7" r="2.5"/><circle cx="9" cy="17" r="2.5"/>',
  list: p('M4 6h16M4 12h16M4 18h16'),
  keyboard: p('M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M8 14.5h8') + '<rect x="2" y="6" width="20" height="12" rx="2"/>',
  tv: p('m8 3 4 4 4-4') + '<rect x="3" y="7" width="18" height="13" rx="2"/>',
  film: p('M4 4h16v16H4z', 'M4 8h16M4 16h16M8 4v4M8 16v4M16 4v4M16 16v4') + '<path d="M7 10.5l4 2.5-4 2.5z" fill="currentColor"/>',
  camera: p('M4 7h3.5L9 4.5h6L16.5 7H20a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z') + '<circle cx="12" cy="12.5" r="3.5"/>',
  sound: p('M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z', 'M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11'),
  mute: p('M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z', 'm16 9.5 5 5M21 9.5l-5 5'),
  eye: p('M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z') + '<circle cx="12" cy="12" r="2.8"/>',
  'eye-off': p('M6.5 7.2C3.9 9 2.5 12 2.5 12S6 18.5 12 18.5c1.9 0 3.5-.6 4.9-1.5M10 5.7a9 9 0 0 1 2-.2c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.2 3', 'M10 10a2.8 2.8 0 0 0 4 4M4 4l16 16'),
  // fenêtre, touches
  grid: '<rect x="3" y="4" width="8" height="7" rx="1"/><rect x="13" y="4" width="8" height="7" rx="1"/><rect x="3" y="13" width="8" height="7" rx="1"/><rect x="13" y="13" width="8" height="7" rx="1"/>',
  minus: p('M5 12h14'),
  expand: p('M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5'),
  shrink: p('M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5'),
  windows: p('M15 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h3') + '<rect x="8" y="8" width="12" height="12" rx="1"/>',
  info: '<circle cx="12" cy="12" r="9"/>' + p('M12 16v-4M12 8h.01'),
  back: p('M20 12H4M10 6l-6 6 6 6'),
  horizontal: p('M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4'),
  vertical: p('M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4'),
  dpad: p('M9 3h6v6h6v6h-6v6H9v-6H3V9h6z'),
};
// Logo de Game Launcher (manette « deux joueurs », original : D:\Boot Selector\brand) : moitié gauche de la couleur de
// l'app, moitié droite plus sombre. --lg-a, --lg-b et --lg-c changent ses couleurs (sur un fond déjà de cette couleur).
// ico('logo') : fixe ; ico('logo-anime') : animé (styles dans le SVG, sur 4,5 s en boucle).
const LG_A = 'var(--lg-a, var(--tint, var(--accent, #d63a55)))', LG_B = `var(--lg-b, color-mix(in srgb, ${LG_A} 58%, #14060a))`, LG_C = 'var(--lg-c, #fff)';
const LG_ANIM = `<style>@keyframes lg-l{0%,12%{transform:none}24%,34%{transform:translate(-20px,0) rotate(-9deg)}40%,48%{transform:translate(-20px,-10px) rotate(5deg)}58%{transform:translate(4px,0)}65%,100%{transform:none}}
@keyframes lg-r{0%,12%{transform:none}24%,34%{transform:translate(20px,0) rotate(9deg)}40%,48%{transform:translate(20px,-10px) rotate(-5deg)}58%{transform:translate(-4px,0)}65%,100%{transform:none}}
@keyframes lg-b{0%,66%{transform:none}69%{transform:scale(.35)}74%,100%{transform:none}}
.lg-l,.lg-r,.lg-b{animation:lg-l 4.5s cubic-bezier(.6,0,.3,1) infinite;transform-origin:70px 85px}.lg-r{animation-name:lg-r;transform-origin:170px 85px}.lg-b{animation-name:lg-b;transform-box:fill-box;transform-origin:center}</style>`;
const logoSvg = (anim) => `<svg class="lg-svg" viewBox="${anim ? '-30 -30 300 230' : '6 15 228 146'}" aria-hidden="true">${anim ? LG_ANIM : ''}<g class="${anim ? 'lg-l' : ''}"><path d="M72 18C84 18 88 26 98 26H126L110 118H82C64 118 56 138 42 152C30 164 12 160 10 142C8 122 18 90 26 60C33 34 46 18 72 18Z" style="fill:${LG_A}"/><g style="fill:${LG_C}"><circle cx="72" cy="58" r="19"/><path d="M89 80H99V88H107V98H99V106H89V98H81V88H89Z"/></g></g><g class="${anim ? 'lg-r' : ''}"><path d="M138 26H142C152 26 156 18 168 18C194 18 207 34 214 60C222 90 232 122 230 142C228 160 210 164 198 152C184 138 176 118 158 118H122Z" style="fill:${LG_B}"/><g style="fill:${LG_C}">${[[170, 42.5], [185.5, 58], [170, 73.5], [154.5, 58]].map(([x, y], i) => `<circle class="${anim ? 'lg-b' : ''}" style="animation-delay:${(i * 0.225).toFixed(3)}s" cx="${x}" cy="${y}" r="7.5"/>`).join('')}<circle cx="146" cy="93" r="14"/></g></g></svg>`;
return (name) =>
  name === 'logo' || name === 'logo-anime' ? logoSvg(name !== 'logo') : ICONS[name] ? `<svg class="svg-ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>` : '';
})();
for (const el of document.querySelectorAll('[data-ico]')) el.innerHTML = ico(el.dataset.ico);
