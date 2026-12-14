// App Kit on Node.js (a Mac or PC). Needs only Node.js 18 or newer.
//
//   const kit = require('./kit/core/server');
//   const app = kit.createApp({ name: 'My App', version: '1', root: __dirname, setup(app) {
//     app.use(require('./kit/modules/users/server'));
//     app.route('GET', '/api/hello', (req, c) => app.send(200, { hi: c.user.name }));
//   } });
//   app.listen();
//
// Keeps the data in data/db.json, uploads in data/media/, sign-ins in data/sessions.json, and serves the
// app's public/ folder at /app/ and the kit's browser files at /kit/. The same app runs on Cloudflare
// through kit/core/cloudflare.js.

'use strict';
if (!globalThis.crypto) globalThis.crypto = require('crypto').webcrypto;  // Node.js 18
const http = require('http');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const core = require('./app');

const KIT_DIR = path.join(__dirname, '..');

function lanAddresses() {
  const addrs = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) addrs.push(a.address);
  return addrs;
}
// Answer with a file from disk, with video seeking (Range) support.
async function fileResponse(req, file, cache = 'no-cache') {
  let st; try { st = await fsp.stat(file); } catch { return core.send(404, 'Not found'); }
  if (!st.isFile()) return core.send(404, 'Not found');
  const type = core.MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const range = req.headers.get('range');
  const body = (o) => req.method === 'HEAD' ? null : Readable.toWeb(fs.createReadStream(file, o));
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = m && m[1] ? Number(m[1]) : NaN, end = m && m[2] ? Number(m[2]) : st.size - 1;
    if (isNaN(start)) { start = Math.max(0, st.size - end); end = st.size - 1; }   // "bytes=-500": the last 500 bytes
    end = Math.min(end, st.size - 1);
    if (start >= st.size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${st.size}` } });
    return new Response(body({ start, end }), { status: 206, headers: { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes', 'Cache-Control': cache } });
  }
  return new Response(body(), { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(st.size), 'Accept-Ranges': 'bytes', 'Cache-Control': cache } });
}
// A file from inside a folder, never outside it.
function inside(dir, rel) {
  const file = path.join(dir, path.normalize('/' + rel).replace(/^(\.\.[/\\])+/, ''));
  return file.startsWith(dir + path.sep) ? file : null;
}

// opts: name, version, root (the app's folder), port, dataDir, publicDir, cookie, seed(app), setup(app)
function createApp(opts = {}) {
  const root = opts.root || process.cwd();
  const PORT = Number(opts.port || process.env.PORT) || 8080;
  const dataDir = path.resolve(opts.dataDir || path.join(root, 'data'));
  const filesDir = path.join(dataDir, 'media');
  const partsDir = path.join(dataDir, 'uploads');
  const publicDir = path.resolve(opts.publicDir || path.join(root, 'public'));
  const dbFile = path.join(dataDir, 'db.json'), sessionsFile = path.join(dataDir, 'sessions.json');
  fs.mkdirSync(filesDir, { recursive: true });
  const fileOf = name => path.join(filesDir, path.basename(name));

  const files = {
    // Save a file from a stream, stopping past `max` bytes.
    async put(name, body, o = {}) {
      const dest = fileOf(name); let size = 0;
      if (!body) throw Object.assign(new Error('That file is empty.'), { status: 400 });
      try { await pipeline(Readable.fromWeb(core.limited(body, o.max || Infinity, s => { size = s; })), fs.createWriteStream(dest)); }
      catch (e) { try { fs.unlinkSync(dest); } catch {} throw (e instanceof core.TooLarge || (e && e.cause instanceof core.TooLarge)) ? new core.TooLarge() : e; }
      return { size };
    },
    async putBytes(name, bytes) { fs.writeFileSync(fileOf(name), bytes); return { size: bytes.length }; },
    serve: (req, name, cache) => fileResponse(req, fileOf(name), cache),
    async remove(name) { try { fs.unlinkSync(fileOf(name)); } catch {} },
    async size(name) { try { return fs.statSync(fileOf(name)).size; } catch { return null; } },
    // Big files arrive in pieces: each is kept on its own, then joined.
    async startParts() { const up = core.id(16); fs.mkdirSync(path.join(partsDir, up), { recursive: true }); return up; },
    async putPart(name, up, n, body, max) {
      if (!/^[a-f0-9]{32}$/.test(up) || !fs.existsSync(path.join(partsDir, up))) throw Object.assign(new Error('That upload has expired. Try again.'), { status: 400 });
      const dest = path.join(partsDir, up, String(n));
      await pipeline(Readable.fromWeb(body), fs.createWriteStream(dest));
      const size = fs.statSync(dest).size;
      if (size > max) { fs.unlinkSync(dest); throw new core.TooLarge(); }
      return { partNumber: n, etag: String(size) };
    },
    async finishParts(name, up, parts) {
      const dir = path.join(partsDir, up);
      if (!/^[a-f0-9]{32}$/.test(up) || !fs.existsSync(dir)) throw Object.assign(new Error('That upload has expired. Try again.'), { status: 400 });
      const dest = fileOf(name), out = fs.createWriteStream(dest);
      for (const p of parts.slice().sort((a, b) => a.partNumber - b.partNumber)) {
        await pipeline(fs.createReadStream(path.join(dir, String(p.partNumber))), out, { end: false });
      }
      await new Promise(r => out.end(r));
      fs.rmSync(dir, { recursive: true, force: true });
      return { size: fs.statSync(dest).size };
    },
  };
  const store = {
    loadDb() { try { return JSON.parse(fs.readFileSync(dbFile, 'utf8')); } catch { return null; } },
    saveDb(db) { const tmp = dbFile + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(db, null, 2)); fs.renameSync(tmp, dbFile); },
    loadSessions() { try { return JSON.parse(fs.readFileSync(sessionsFile, 'utf8')); } catch { return {}; } },
    saveSessions(s) { try { fs.writeFileSync(sessionsFile, JSON.stringify(s), { mode: 0o600 }); } catch {} },
  };
  const platform = {
    kind: 'node', files, store,
    addresses: () => lanAddresses().map(a => `http://${a}:${PORT}`),
    servePublic: (req, rel) => { const f = inside(publicDir, rel); return f ? fileResponse(req, f) : core.send(403, 'Forbidden'); },
  };
  const app = core.createCore(opts, platform);
  Object.assign(app, { root, port: PORT, dataDir, filesDir, publicDir, kitDir: KIT_DIR, lanAddresses });
  // Old uploads that never finished (a closed page, say) are cleared after a day.
  setInterval(() => { try { for (const d of fs.readdirSync(partsDir)) { const p = path.join(partsDir, d); if (Date.now() - fs.statSync(p).mtimeMs > 86400000) fs.rmSync(p, { recursive: true, force: true }); } } catch {} }, 3600000).unref();

  async function answer(nreq, nres) {
    const url = new URL(nreq.url, `http://${nreq.headers.host || 'localhost'}`);
    let p; try { p = decodeURIComponent(url.pathname); } catch { p = url.pathname; }
    const headers = new Headers();
    for (const [k, v] of Object.entries(nreq.headers)) if (v != null) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    const hasBody = !['GET', 'HEAD'].includes(nreq.method);
    const req = new Request(url, { method: nreq.method, headers, body: hasBody ? Readable.toWeb(nreq) : undefined, duplex: hasBody ? 'half' : undefined });
    let res;
    if (p === '/app' || p.startsWith('/app/')) { const rel = p.slice(5) || 'index.html'; res = await platform.servePublic(req, rel === '/' || rel === '' ? 'index.html' : rel); }
    else if (p.startsWith('/kit/')) { const f = inside(KIT_DIR, p.slice(5)); res = f ? await fileResponse(req, f) : core.send(403, 'Forbidden'); }
    else res = await app.handle(req);
    const h = {}; res.headers.forEach((v, k) => { h[k] = h[k] ? [].concat(h[k], v) : v; });
    if (res.headers.getSetCookie) { const sc = res.headers.getSetCookie(); if (sc.length) h['set-cookie'] = sc; }
    nres.writeHead(res.status, h);
    if (!res.body || nreq.method === 'HEAD') { nres.end(); if (res.body) res.body.cancel().catch(() => {}); return; }
    await pipeline(Readable.fromWeb(res.body), nres).catch(() => {});
  }

  app.listen = function (onReady) {
    app.start().then(() => {
      const server = http.createServer((req, res) => {
        answer(req, res).catch(err => {
          console.error(err);
          if (!res.headersSent) { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Something went wrong.' })); }
        });
      });
      server.on('error', e => {
        if (e.code === 'EADDRINUSE') {
          console.log('\n' + app.name + ' is already running in another window (port ' + PORT + ').');
          console.log('Close that Terminal window first, then start this one again.\n');
          process.exit(1);
        }
        throw e;
      });
      // Started by a desktop app: stop when that app stops, so no copy is left running.
      if (process.env.VMG_PARENT_PID || process.env.KIT_PARENT_PID) {
        const parent = Number(process.env.VMG_PARENT_PID || process.env.KIT_PARENT_PID);
        setInterval(() => { try { process.kill(parent, 0); } catch (e) { process.exit(0); } }, 3000).unref();
      }
      // Save before stopping.
      for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { try { app.flush(); } catch {} process.exit(0); });
      server.listen(PORT, '0.0.0.0', () => { if (onReady) onReady(lanAddresses()); });
    }).catch(err => { console.error(err); process.exit(1); });
    return app;
  };
  return app;
}

module.exports = { createApp, ...core };
