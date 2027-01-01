// Couleur dominante d'une image (avatar Xbox), rendue assez foncée pour que le texte blanc reste lisible dessus.
// px : pixels BGRA (nativeImage.toBitmap) ; → '#rrggbb', ou null si l'image n'a pas de vraie couleur (noir et blanc)
const BINS = 24;
function hsl(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  if (!d) return [0, 0, l];
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, d / (1 - Math.abs(2 * l - 1)), l];
}
function rgb(h, s, l) {
  const f = (n) => { const k = (n + h * 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)];
}
const lum = (c) => { const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

function dominant(px) {
  const bins = Array.from({ length: BINS }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
  let seen = 0, colored = 0;
  for (let i = 0; i + 3 < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    seen++;
    const b = px[i] / 255, g = px[i + 1] / 255, r = px[i + 2] / 255;
    const [h, s, l] = hsl(r, g, b), chroma = Math.max(r, g, b) - Math.min(r, g, b);
    if (chroma < 0.18 || s < 0.25 || l < 0.12 || l > 0.92) continue;
    colored++;
    const bin = bins[Math.floor(h * BINS) % BINS];
    bin.w += chroma; bin.r += r * chroma; bin.g += g * chroma; bin.b += b * chroma;
  }
  if (!seen || colored / seen < 0.05) return null;
  // une teinte à cheval sur deux cases : on compte aussi les voisines
  const near = (i) => [bins[(i + BINS - 1) % BINS], bins[i], bins[(i + 1) % BINS]];
  const weight = (i) => near(i).reduce((s, x) => s + x.w, 0);
  let best = 0;
  for (let i = 1; i < BINS; i++) if (weight(i) > weight(best)) best = i;
  const sum = near(best).reduce((a, x) => ({ w: a.w + x.w, r: a.r + x.r, g: a.g + x.g, b: a.b + x.b }));
  let [h, s, l] = hsl(sum.r / sum.w, sum.g / sum.w, sum.b / sum.w);
  s = Math.min(0.85, Math.max(0.45, s));
  l = Math.max(0.2, Math.min(0.7, l));
  while (l > 0.15 && 1.05 / (lum(rgb(h, s, l)) + 0.05) < 3.2) l -= 0.01; // contraste avec le blanc
  while (l < 0.7 && lum(rgb(h, s, l)) < 0.1) l += 0.01; // et visible sur le fond sombre
  return '#' + rgb(h, s, l).map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
}
module.exports = { dominant };
