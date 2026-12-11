// App Kit core: a small web server for admin apps. Needs only Node.js 18 or newer.
//
//   const kit = require('./kit/core/server');
//   const app = kit.createApp({ name: 'My App', version: '1', root: __dirname });
//   app.use(require('./kit/modules/users/server'));
//   app.route('GET', '/api/hello', (req, res, c) => app.send(res, 200, { hi: c.user.name }));
//   app.listen();
//
// What the core gives every app: a JSON data file, file storage at /media/, sign-in sessions
// with roles, a router, one /api/state call that every module adds to, and the web pages
// (the app's public/ folder at /app/, the kit's own browser files at /kit/).

'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
  '.m4v': 'video/mp4', '.ico': 'image/x-icon',
};
// Roles, lowest to highest. A route or page asks for the lowest role allowed.
const ROLE_RANK = { 'Contributor': 1, 'Administrator': 2, 'Super-Admin': 3 };
const KIT_DIR = path.join(__dirname, '..');

const id = (n = 8) => crypto.randomBytes(n).toString('hex');
const now = () => new Date().toISOString();
const str = (v, max = 200) => String(v == null ? '' : v).slice(0, max).trim();

function send(res, status, body, headers = {}) {
  const isObj = body !== null && typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, { 'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
}
function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readJSON(req) {
  const b = await readBody(req);
  if (!b.length) return {};
  try { return JSON.parse(b.toString('utf8')); } catch { return {}; }
}
function serveFile(req, res, file, cache = 'no-cache') {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found');
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const range = req.headers.range;
    if (range) { // needed for video seeking
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      const start = m && m[1] ? Number(m[1]) : 0;
      const end = m && m[2] ? Number(m[2]) : st.size - 1;
      if (start >= st.size || end >= st.size || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { 'Content-Type': type, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes', 'Cache-Control': cache });
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes', 'Cache-Control': cache });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}
// Serve a file from inside a folder, never outside it.
function serveFrom(req, res, dir, rel) {
  const file = path.join(dir, path.normalize('/' + rel).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(dir + path.sep)) return send(res, 403, 'Forbidden');
  return serveFile(req, res, file);
}
function lanAddresses() {
  const addrs = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) addrs.push(a.address);
  return addrs;
}

// opts: name, version, root (the app's folder), port, dataDir, publicDir, cookie, seed()
function createApp(opts = {}) {
  const root = opts.root || process.cwd();
  const PORT = Number(opts.port || process.env.PORT) || 8080;
  const dataDir = path.resolve(opts.dataDir || path.join(root, 'data'));
  const filesDir = path.join(dataDir, 'media');
  const dbFile = path.join(dataDir, 'db.json');
  const publicDir = path.resolve(opts.publicDir || path.join(root, 'public'));
  const cookie = opts.cookie || 'kit_session';
  const SESSION_MS = 1000 * 60 * 60 * 12;
  fs.mkdirSync(filesDir, { recursive: true });

  const routes = [];          // { method, re, keys, handler, auth, role }
  const stateParts = [];      // functions(user) -> fields for /api/state
  const listeners = {};       // event name -> [fn]
  const loaded = [];          // modules in use, by name
  // Sign-ins: kept by a scrambled form of the cookie (never the cookie itself) and saved in the data folder,
  // so restarting the app (after an update, say) doesn't sign everyone out.
  const sessions = new Map(); // sha256(token) -> { userId, expires }
  const sessionsFile = path.join(dataDir, 'sessions.json');
  const tokenKey = tok => crypto.createHash('sha256').update(tok).digest('hex');
  try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(sessionsFile, 'utf8')))) if (v.expires > Date.now()) sessions.set(k, v); } catch {}
  let saveTimer = null, sessTimer = null;
  const saveSessions = () => { clearTimeout(sessTimer); sessTimer = setTimeout(() => { try { fs.writeFileSync(sessionsFile, JSON.stringify(Object.fromEntries(sessions)), { mode: 0o600 }); } catch {} }, 200); };

  const app = {
    name: opts.name || 'App', version: opts.version || '1', port: PORT,
    root, dataDir, filesDir, publicDir, kitDir: KIT_DIR, ROLE_RANK, sessions, cookie,
    id, now, str, send, readBody, readJSON, serveFile, lanAddresses, MIME,
    db: null,
    save() {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        const tmp = dbFile + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(app.db, null, 2));
        fs.renameSync(tmp, dbFile);
      }, 50);
    },
    // A module fills in the parts of the data file it owns, for new and older files alike.
    defaults(fields) { for (const [k, v] of Object.entries(fields)) if (app.db[k] === undefined) { app.db[k] = typeof v === 'function' ? v() : v; app.save(); } },
    can(user, role) { return !!user && ROLE_RANK[user.role] >= ROLE_RANK[role || 'Contributor']; },
    // route(method, '/api/things/:id', handler, { auth: 'public' | 'user', role: 'Administrator' })
    route(method, pattern, handler, o = {}) {
      const keys = [];
      const re = pattern instanceof RegExp ? pattern : new RegExp('^' + pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\/:(\w+)(\\\?)?/g, (m, k, opt) => { keys.push(k); return opt ? '(?:/([^/]+))?' : '/([^/]+)'; }) + '$');
      routes.push({ method, re, keys, handler, auth: o.auth || 'user', role: o.role || null });
    },
    state(fn) { stateParts.push(fn); },
    on(event, fn) { (listeners[event] = listeners[event] || []).push(fn); },
    emit(event, ...args) { for (const fn of listeners[event] || []) fn(...args); },
    has(name) { return loaded.includes(name); },
    use(mod, options = {}) {
      for (const need of mod.needs || []) if (!loaded.includes(need)) throw new Error(`The ${mod.name} module needs the ${need} module. Add app.use(...) for ${need} first.`);
      mod.setup(app, options); loaded.push(mod.name); return app;
    },
    // Sessions: modules sign people in and out with these.
    startSession(user, res) {
      const tok = id(24);
      sessions.set(tokenKey(tok), { userId: user.id, expires: Date.now() + SESSION_MS }); saveSessions();
      return `${cookie}=${tok}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}`;
    },
    endSession(req) { const m = new RegExp('(?:^|;\\s*)' + cookie + '=([a-f0-9]+)').exec(req.headers.cookie || ''); if (m) { sessions.delete(tokenKey(m[1])); saveSessions(); } return `${cookie}=; Path=/; Max-Age=0`; },
    endSessionsFor(userId) { for (const [k, s] of sessions) if (s.userId === userId) sessions.delete(k); saveSessions(); },
    getUser(req) {
      const m = new RegExp('(?:^|;\\s*)' + cookie + '=([a-f0-9]+)').exec(req.headers.cookie || '');
      if (!m) return null;
      const k = tokenKey(m[1]), s = sessions.get(k);
      if (!s || s.expires < Date.now()) { if (s) { sessions.delete(k); saveSessions(); } return null; }
      s.expires = Date.now() + SESSION_MS;
      return (app.db.users || []).find(u => u.id === s.userId) || null;
    },
    publicUser: u => ({ id: u.id, name: u.name, email: u.email, role: u.role, created: u.created }),
  };

  // ---------- data file ----------
  try { app.db = JSON.parse(fs.readFileSync(dbFile, 'utf8')); app.isNew = false; }
  catch { app.db = { version: 1 }; app.isNew = true; }
  if (app.isNew && opts.seed) opts.seed(app);
  app.save();

  // ---------- built-in routes ----------
  app.route('GET', '/api/version', (req, res) => send(res, 200, { version: app.version }), { auth: 'public' });
  app.route('GET', '/api/state', (req, res, c) => {
    const out = {};
    for (const fn of stateParts) Object.assign(out, fn(c.user));
    send(res, 200, out);
  });
  app.state(() => ({ addresses: lanAddresses().map(a => `http://${a}:${PORT}`) }));

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const p = decodeURIComponent(url.pathname);
    const method = req.method;
    let m;
    // Stored files (uploads, logos). Names are random, so they can be cached for good.
    if ((m = /^\/media\/([a-f0-9]+\.[a-z0-9]+)$/.exec(p))) return serveFile(req, res, path.join(filesDir, m[1]), 'public, max-age=31536000, immutable');
    if (p === '/') { res.writeHead(302, { Location: '/app/' }); return res.end(); }
    if (p === '/app' || p.startsWith('/app/')) { const rel = p.slice(5) || 'index.html'; return serveFrom(req, res, publicDir, rel === '/' ? 'index.html' : rel); }
    if (p.startsWith('/kit/')) return serveFrom(req, res, KIT_DIR, p.slice(5));

    const user = app.getUser(req);
    for (const r of routes) {
      if (r.method !== method && !(r.method === 'GET' && method === 'HEAD')) continue;
      const mm = r.re.exec(p); if (!mm) continue;
      if (r.auth !== 'public') {
        if (!user) return send(res, 401, { error: 'Please sign in.' });
        if (r.role && !app.can(user, r.role)) return send(res, 403, { error: r.role === 'Administrator' ? 'Administrators only.' : 'Not allowed.' });
      }
      const params = {}; r.keys.forEach((k, i) => { params[k] = mm[i + 1]; });
      return r.handler(req, res, { user, url, params, match: mm, method, path: p });
    }
    if (!p.startsWith('/api/')) return send(res, 404, 'Not found');
    if (!user) return send(res, 401, { error: 'Please sign in.' });
    return send(res, 404, { error: 'Not found' });
  }

  app.listen = function (onReady) {
    const server = http.createServer((req, res) => {
      handle(req, res).catch(err => {
        console.error(err);
        if (!res.headersSent) send(res, err.message === 'too large' ? 413 : 500, { error: err.message === 'too large' ? 'That file is too large.' : 'Something went wrong.' });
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
    server.listen(PORT, '0.0.0.0', () => { if (onReady) onReady(lanAddresses()); });
    return server;
  };
  return app;
}

module.exports = { createApp, ROLE_RANK, MIME, id, now, str, send, readBody, readJSON, serveFile };
