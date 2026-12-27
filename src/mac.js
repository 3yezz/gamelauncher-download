const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const execute = require('node:util').promisify(execFile);
const applicationDirs = ['/Applications', path.join(os.homedir(), 'Applications')];
const isBundle = file => /\.app$/i.test(file);
const filters = [{ name: 'Applications Mac', extensions: ['app'] }];

function application(name) {
  const paths = applicationDirs.map(dir => path.join(dir, name + '.app'));
  return paths.find(file => fs.existsSync(file)) || paths[0];
}

// Launch Services active aussi une application déjà ouverte. -W suit sa fermeture.
function command(file, args = [], wait = true) {
  if (!path.isAbsolute(file) || !isBundle(file) || !fs.existsSync(path.join(file, 'Contents', 'Info.plist')))
    throw new Error('Choisissez une application Mac (.app) valide dans les réglages ou la fiche du jeu.');
  if (path.resolve(file) === path.resolve(process.execPath, '../../..'))
    throw new Error('Choisissez un jeu, pas le lanceur lui-même.');
  return ['/usr/bin/open', [...(wait ? ['-W'] : []), file, ...(args.length ? ['--args', ...args] : [])]];
}

async function scan(root, known, progress, canceled) {
  const found = [];
  const systemFolder = applicationDirs.includes(path.resolve(root));
  async function visit(dir, depth) {
    if (depth > 4 || canceled()) return;
    let entries;
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); }
    catch (err) { if (!depth) throw err; return; }
    for (const [i, entry] of entries.entries()) {
      if (canceled()) return;
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const file = path.join(dir, entry.name);
      if (!depth) progress?.({ root, i, total: entries.length, name: entry.name, found: found.length });
      if (!isBundle(file)) {
        if (!/\.(framework|bundle|pkg|photoslibrary|plugin)$/i.test(file)) await visit(file, depth + 1);
        continue;
      }
      const key = file.toLowerCase();
      if (known.has(key) || /^Game Launcher\.app$/i.test(entry.name)) continue;
      const plist = path.join(file, 'Contents', 'Info.plist');
      if (!fs.existsSync(plist)) continue;
      // Éviter d'importer tous les utilitaires quand on sélectionne Applications.
      if (systemFolder) {
        const category = await execute('/usr/bin/plutil', ['-extract', 'LSApplicationCategoryType', 'raw', '-o', '-', plist]).catch(() => null);
        if (!category?.stdout.trim().endsWith('games')) continue;
      }
      found.push({ source: 'manual', appId: 'dir:' + key, name: entry.name.slice(0, -4), exePath: file });
    }
    if (!depth) progress?.({ root, i: entries.length, total: entries.length, name: '', found: found.length });
  }
  await visit(root, 0);
  return found;
}

module.exports = { application, command, filters, scan, open: file => execute(...command(file, [], false)) };
