// Ne jamais confondre une adresse mémorisée ou une autre Xbox avec la console choisie.
async function localAvailable(lan, liveId) {
  try {
    const devices = await lan.discover({ ms: 1200 });
    return devices.some(device => device.liveId === liveId);
  } catch {
    return false;
  }
}
module.exports = { localAvailable };
