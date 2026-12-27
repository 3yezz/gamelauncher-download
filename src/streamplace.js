// Où ouvrir une fenêtre de stream, sans jamais déplacer celles déjà ouvertes :
// sa dernière place, sinon un écran sans stream (en plein écran), sinon une fenêtre décalée.
// displays : [{ id, workArea }] ; busy : écrans qui montrent déjà un stream ; home : écran du lanceur
// saved : { x, y, width, height, full } ou undefined ; full : plein écran souhaité
const W = 1280, H = 760;
const centered = (a) => {
  const width = Math.min(W, a.width), height = Math.min(H, a.height);
  return { x: a.x + Math.round((a.width - width) / 2), y: a.y + Math.round((a.height - height) / 2), width, height };
};
const displayAt = (displays, b) => {
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  return displays.find(({ workArea: a }) => x >= a.x && x < a.x + a.width && y >= a.y && y < a.y + a.height);
};
function place({ displays, busy, home, saved, full }) {
  const used = new Set(busy);
  if (saved && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(saved[k]))) {
    const d = displayAt(displays, saved); // un écran débranché ne compte plus
    if (d && !(saved.full && used.has(d.id))) return { x: saved.x, y: saved.y, width: saved.width, height: saved.height, full: !!saved.full };
  }
  const free = displays.filter((d) => !used.has(d.id));
  const d = free.find((x) => x.id === home) || free[0];
  if (d) return { ...centered(d.workArea), full };
  // tous les écrans ont déjà un stream : petite fenêtre, sans cacher entièrement l'autre
  const a = (displays.find((x) => x.id === home) || displays[0]).workArea;
  const width = Math.min(960, a.width), height = Math.min(570, a.height), shift = 40 * (busy.length % 5);
  return { x: a.x + a.width - width - Math.min(shift, a.width - width), y: a.y + a.height - height - Math.min(shift, a.height - height), width, height, full: false };
}
module.exports = { place, centered };
