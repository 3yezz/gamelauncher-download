// Signaler un bug (renderer/bug.js) : capture de la fenêtre du lanceur, montrée avant l'envoi, puis envoyée au serveur de
// la boutique avec le code de l'installation. Le serveur la garde (onglet Bugs) et la transmet au salon Discord.
module.exports = ({ ipcMain, fromWin, serverCall }) => {
  let shot = null; // dernière capture : gardée ici, seul ce que la personne a vu peut partir
  ipcMain.handle('bug:capture', async (event) => {
    if (!fromWin(event)) return null;
    let img = await event.sender.capturePage();
    if (img.isEmpty()) throw new Error('La capture n’a pas pu être faite');
    if (img.getSize().width > 1920) img = img.resize({ width: 1920, quality: 'best' });
    shot = img.toJPEG(82);
    return 'data:image/jpeg;base64,' + shot.toString('base64');
  });
  ipcMain.handle('bug:send', async (event, text, page) => {
    if (!fromWin(event) || !shot) return null;
    const r = await serverCall('bug', { image: shot.toString('base64'), text: String(text || '').slice(0, 1000), page: String(page || '').slice(0, 80) });
    shot = null;
    return { id: r.id };
  });
  ipcMain.handle('bug:cancel', (event) => { if (fromWin(event)) shot = null; });
};
