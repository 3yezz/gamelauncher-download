// Fenêtres de stream : la manette n'agit que dans la fenêtre active. Sans cela, une page visible mais
// inactive continue de la lire, et plusieurs consoles ouvertes côte à côte seraient pilotées en même temps.
// On renvoie une manette au repos (et non absente) pour que le site ne la croie pas débranchée.
const { contextBridge } = require('electron');

contextBridge.executeInMainWorld({
  func: () => {
    const real = Navigator.prototype.getGamepads;
    const idle = (p) => p && {
      id: p.id, index: p.index, connected: p.connected, mapping: p.mapping, timestamp: p.timestamp,
      axes: p.axes.map(() => 0),
      buttons: p.buttons.map(() => ({ pressed: false, touched: false, value: 0 })),
      vibrationActuator: p.vibrationActuator,
    };
    Navigator.prototype.getGamepads = function getGamepads() {
      const pads = real.call(this);
      return document.hasFocus() ? pads : Array.from(pads, idle);
    };
  },
});
