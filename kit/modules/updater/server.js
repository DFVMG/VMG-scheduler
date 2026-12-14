// Updater module: updates the app from its GitHub repository with one button, keeping all data.
//
//   app.use(require('./kit/modules/updater/server'), { repo: 'owner/name', branch: 'main' });
//
// Start the app through kit/core/supervise.js so it restarts by itself after an update.
// What's replaced: server.js, public/, kit/ (and examples/, README.md, start scripts if the app has them).
// Never touched: the data folder (clips, settings, users). The files from before an update are kept in
// data/update-backup so a failed update can be undone.

'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ALWAYS = ['server.js', 'public', 'kit'];                                        // every app has these
const IF_PRESENT = ['examples', 'README.md', '.gitignore', 'Start VMG Scheduler.command']; // replaced only if the app already has them
const VERSION_RE = /version:\s*'([^']+)'/;

// Read a .tar file (what GitHub sends, after unzipping) into { 'path/in/repo': { data, mode } }.
function untar(buf) {
  const files = {}; let i = 0, longName = null;
  Object.defineProperty(files, 'sha', { value: null, writable: true, enumerable: false });
  const text = (a, b) => buf.toString('utf8', a, b).replace(/\0.*$/s, '');
  while (i + 512 <= buf.length) {
    if (buf[i] === 0) break;                                  // two empty blocks end the file
    const size = parseInt(text(i + 124, i + 136).trim() || '0', 8);
    const type = String.fromCharCode(buf[i + 156] || 48);
    const prefix = text(i + 345, i + 500);
    let name = longName || (prefix ? prefix + '/' : '') + text(i, i + 100);
    longName = null;
    const body = buf.subarray(i + 512, i + 512 + size);
    if (type === 'g') { const m = /\d+ comment=([0-9a-f]{40})\n/.exec(body.toString('utf8')); if (m) files.sha = m[1]; }  // GitHub puts the commit id here
    else if (type === 'x') { const m = /\d+ path=([^\n]+)\n/.exec(body.toString('utf8')); if (m) longName = m[1]; }
    else if (type === 'L') longName = body.toString('utf8').replace(/\0.*$/s, '');
    else if (type === '0' || type === '\0' || type === '7') {
      const mode = parseInt(text(i + 100, i + 108).trim() || '644', 8);
      files[name.split('/').slice(1).join('/')] = { data: Buffer.from(body), mode };  // drop GitHub's top folder
    }
    i += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

module.exports = {
  name: 'updater',
  platforms: ['node'],   // on Cloudflare, new versions arrive from GitHub by themselves
  needs: ['users'],
  untar, VERSION_RE,
  setup(app, o = {}) {
    const { send } = app;
    const repo = o.repo, branch = o.branch || 'main';
    // Both have no hourly limit: the download link, and the public list of changes (an Atom feed).
    const WEB = o.web || process.env.KIT_UPDATE_WEB || 'https://github.com', DL = o.download || process.env.KIT_UPDATE_DOWNLOAD || 'https://codeload.github.com';
    const root = app.root, stateFile = path.join(app.dataDir, 'update.json'), backup = path.join(app.dataDir, 'update-backup');
    const readState = () => { try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { return {}; } };
    const ask = (url, kind) => fetch(url, { headers: { 'User-Agent': 'app-kit-updater' }, cache: 'no-store' })
      .then(r => { if (!r.ok) throw new Error(r.status === 404 ? 'The update source couldn’t be found.' : 'GitHub answered ' + r.status + '. Try again in a few minutes.'); return kind === 'text' ? r.text() : r.arrayBuffer().then(b => Buffer.from(b)); });
    const unhtml = t => t.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();
    // Versions compare number by number, so 2026-12-11.10 is newer than 2026-12-11.9.
    const newer = (a, b) => {
      const x = String(a).match(/\d+/g) || [], y = String(b).match(/\d+/g) || [];
      for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = Number(x[i] || 0) - Number(y[i] || 0); if (d) return d > 0; }
      return false;
    };
    let busy = false;

    // Was a bad update undone by the supervisor? Tell the admins once.
    let rolledBack = null;
    try { rolledBack = JSON.parse(fs.readFileSync(path.join(app.dataDir, 'update-rolled-back.json'), 'utf8')); } catch {}
    app.state(user => (rolledBack && app.can(user, 'Administrator') ? { updateRolledBack: rolledBack } : {}));
    app.route('POST', '/api/update/dismiss', (req) => { rolledBack = null; try { fs.unlinkSync(path.join(app.dataDir, 'update-rolled-back.json')); } catch {} return send(200, { ok: true }); }, { role: 'Administrator' });

    // What's on GitHub, and what changed since this copy was installed.
    async function latest() {
      if (!repo) throw new Error('No update source is set up for this app.');
      const [files, feed] = await Promise.all([
        ask(`${DL}/${repo}/tar.gz/refs/heads/${encodeURIComponent(branch)}`, 'buf').then(b => untar(zlib.gunzipSync(b))),
        ask(`${WEB}/${repo}/commits/${encodeURIComponent(branch)}.atom`, 'text').catch(() => ''),
      ]);
      const m = files['server.js'] && VERSION_RE.exec(files['server.js'].data.toString('utf8'));
      // What changed since this copy was installed: newest first, up to the commit it came from.
      const mine = readState().sha, changes = [];
      for (const e of String(feed).split('<entry>').slice(1)) {
        const id = (/Commit\/([0-9a-f]{40})/.exec(e) || [])[1];
        if (id && id === mine) break;
        const title = (/<title[^>]*>([\s\S]*?)<\/title>/.exec(e) || [])[1], date = (/<updated>([^<]+)<\/updated>/.exec(e) || [])[1];
        if (title) changes.push({ title: unhtml(title).split('\n')[0], date });
      }
      return { sha: files.sha, version: m ? m[1] : null, files, changes };
    }

    // Checked when the app starts and every 30 minutes, so the Update App button can turn red by itself.
    let known = { available: false, latest: null, checked: null };
    async function check() {
      const l = await latest();
      known = { available: !!l.version && newer(l.version, app.version), latest: l.version, checked: new Date().toISOString() };
      return l;
    }
    if (repo && o.autoCheck !== false) {
      const quiet = () => check().catch(() => {});
      setTimeout(quiet, 5000).unref(); setInterval(quiet, (o.every || 30) * 60 * 1000).unref();
    }
    app.state(user => (app.can(user, 'Administrator') ? { update: known } : {}));
    // ?fresh=1 (sent when a page is opened or refreshed) checks GitHub now, unless it was checked in the last 30 seconds.
    app.route('GET', '/api/update/status', async (req, c) => {
      const stale = !known.checked || Date.now() - Date.parse(known.checked) > 30000;
      if (repo && c.url.searchParams.get('fresh') === '1' && stale) await check().catch(() => {});
      return send(200, known);
    }, { role: 'Administrator' });

    app.route('GET', '/api/update', async (req) => {
      try {
        const l = await check();
        return send(200, { current: app.version, latest: l.version, available: known.available, changes: l.changes.slice(0, 10), supervised: !!process.env.KIT_SUPERVISED });
      } catch (e) {
        return send(502, { error: /fetch failed|ENOTFOUND|EAI_AGAIN|ECONN/.test(String(e.cause || e.message)) ? 'Couldn’t reach GitHub. Check this computer’s internet connection and try again.' : e.message });
      }
    }, { role: 'Administrator' });

    app.route('POST', '/api/update', async (req) => {
      if (busy) return send(409, { error: 'An update is already running.' });
      busy = true;
      try {
        const l = await latest();
        if (!l.version || !newer(l.version, app.version)) { busy = false; return send(200, { installed: false, current: app.version }); }
        for (const need of ['server.js', 'public/index.html', 'kit/core/server.js', 'kit/core/supervise.js']) if (!l.files[need]) throw new Error('That version is missing ' + need + ', so it wasn’t installed.');

        // 1. Write the new files next to the app, in a folder of their own.
        const stage = path.join(root, '.update-new');
        fs.rmSync(stage, { recursive: true, force: true });
        const parts = ALWAYS.concat(IF_PRESENT.filter(n => fs.existsSync(path.join(root, n))));
        for (const [rel, f] of Object.entries(l.files)) {
          if (!rel || !parts.some(p => rel === p || rel.startsWith(p + '/'))) continue;
          const to = path.join(stage, rel);
          if (!to.startsWith(stage + path.sep)) continue;
          fs.mkdirSync(path.dirname(to), { recursive: true });
          fs.writeFileSync(to, f.data, { mode: (f.mode & 0o111) || /\.(command|sh)$/.test(rel) ? 0o755 : 0o644 });  // start files stay double-clickable
        }
        // 2. Keep the current files, so the update can be undone.
        fs.rmSync(backup, { recursive: true, force: true }); fs.mkdirSync(backup, { recursive: true });
        for (const p of parts) if (fs.existsSync(path.join(root, p))) fs.cpSync(path.join(root, p), path.join(backup, p), { recursive: true, preserveTimestamps: true });
        // 3. Swap the new files in.
        for (const p of parts) {
          if (!fs.existsSync(path.join(stage, p))) continue;
          fs.rmSync(path.join(root, p), { recursive: true, force: true });
          fs.renameSync(path.join(stage, p), path.join(root, p));
        }
        fs.rmSync(stage, { recursive: true, force: true });
        const prev = readState(); delete prev.previous;
        fs.writeFileSync(stateFile, JSON.stringify({ sha: l.sha, version: l.version, from: app.version, installed: new Date().toISOString(), previous: prev }, null, 2));
        const supervised = !!process.env.KIT_SUPERVISED;
        console.log('\nUpdated to ' + l.version + (supervised ? '. Restarting…' : '. Close this window and start the app again to finish.') + '\n');
        // Started through supervise.js: stop, and it starts the new version.
        if (supervised) setTimeout(() => { try { app.flush(); } catch {} process.exit(75); }, 500);
        return send(200, { installed: true, version: l.version, restarting: supervised });
      } catch (e) {
        busy = false;
        return send(502, { error: /fetch failed|ENOTFOUND|EAI_AGAIN|ECONN/.test(String(e.cause || e.message)) ? 'Couldn’t reach GitHub. Check this computer’s internet connection and try again.' : 'The update wasn’t installed: ' + e.message });
      }
    }, { role: 'Administrator' });
  },
};
