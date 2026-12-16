// Prepares the Cloudflare Pages edition. Pages runs this before every deploy (Build command: node cloudflare/build.js,
// Build output directory: dist).
//   dist/          the browser files (Workers Static Assets): public/ at /app/, the kit's browser files at /kit/,
//                  and the sign player at the top (/player.js, /player-sw.js)
//   cloudflare/version.js   the version number, read from server.js (the one place it's kept)
'use strict';
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), dist = path.join(root, 'dist');

const version = /version:\s*'([^']+)'/.exec(fs.readFileSync(path.join(root, 'server.js'), 'utf8'))[1];
fs.writeFileSync(path.join(__dirname, 'version.js'), `export const VERSION = '${version}';\n`);

fs.rmSync(dist, { recursive: true, force: true });
fs.cpSync(path.join(root, 'public'), path.join(dist, 'app'), { recursive: true });
for (const f of ['player.js', 'player-sw.js']) if (fs.existsSync(path.join(root, 'public', f))) fs.copyFileSync(path.join(root, 'public', f), path.join(dist, f));
// The kit's browser files only (no server code).
(function copy(from, to) {
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) { if (e.name !== 'apps') copy(a, b); continue; }
    if (!/\.(css|png|svg|woff2?)$/.test(e.name) && !/client\.js$/.test(e.name)) continue;
    fs.mkdirSync(to, { recursive: true }); fs.copyFileSync(a, b);
  }
})(path.join(root, 'kit'), path.join(dist, 'kit'));
// No Update App button online: Cloudflare installs each new version from GitHub by itself.
fs.rmSync(path.join(dist, 'kit', 'modules', 'updater'), { recursive: true, force: true });
const index = path.join(dist, 'app', 'index.html');
fs.writeFileSync(index, fs.readFileSync(index, 'utf8').replace(/\s*<(script|link)[^>]*\/kit\/modules\/updater\/[^>]*>(<\/script>)?/g, ''));
// Which addresses go to the app (functions/[[path]].js); everything else is a plain file.
fs.writeFileSync(path.join(dist, '_routes.json'), JSON.stringify({ version: 1, include: ['/', '/api/*', '/media/*', '/player/*'], exclude: [] }, null, 2));
console.log(`Built VMG Scheduler ${version} for Cloudflare Pages.`);
