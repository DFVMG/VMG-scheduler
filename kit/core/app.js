// App Kit core, shared by every place an app can run (a Mac or PC with Node.js, or Cloudflare).
// It knows routes, sign-ins, roles, the data, events and big uploads. Where things are kept
// (files, the data, sign-ins) comes from a "platform": kit/core/server.js for Node.js,
// kit/core/cloudflare.js for Cloudflare. Requests and responses are standard web ones.

'use strict';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
  '.m4v': 'video/mp4', '.ico': 'image/x-icon',
};
// Roles, lowest to highest. A route or page asks for the lowest role allowed.
const ROLE_RANK = { 'Contributor': 1, 'Administrator': 2, 'Super-Admin': 3 };
const PART_SIZE = 50 * 1024 * 1024;   // big uploads arrive in 50 MB pieces (Cloudflare takes up to 100 MB per request)

const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const id = (n = 8) => hex(crypto.getRandomValues(new Uint8Array(n)));
const now = () => new Date().toISOString();
const str = (v, max = 200) => String(v == null ? '' : v).slice(0, max).trim();
const sha256 = async text => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));

function send(status, body, headers = {}) {
  const isObj = body !== null && typeof body === 'object' && !(body instanceof Uint8Array) && !(body instanceof ReadableStream);
  return new Response(isObj ? JSON.stringify(body) : (body == null ? '' : body), {
    status, headers: { 'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
}
class TooLarge extends Error { constructor() { super('too large'); } }
// Read a request body into memory, refusing more than `limit` bytes.
async function readBytes(req, limit = 2 * 1024 * 1024) {
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader(), chunks = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { try { await reader.cancel(); } catch {} throw new TooLarge(); }
    chunks.push(value);
  }
  const out = new Uint8Array(size); let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
async function readJSON(req) {
  const b = await readBytes(req);
  if (!b.length) return {};
  try { return JSON.parse(new TextDecoder().decode(b)); } catch { return {}; }
}
// Count the bytes going through a stream, and stop it past `max`.
function limited(stream, max, onSize) {
  let size = 0;
  return stream.pipeThrough(new TransformStream({
    transform(chunk, ctl) { size += chunk.length; if (size > max) { ctl.error(new TooLarge()); return; } ctl.enqueue(chunk); },
    flush() { onSize(size); },
  }));
}

// platform: { kind, files, store, addresses(req), servePublic(req, path), stateless } (see server.js / pages.js)
// A "stateless" platform (Cloudflare Pages) starts every request fresh: it calls app.begin() before
// app.handle(req) and app.end() after, and the data is read from and written to its store each time.
function createCore(opts, platform) {
  const cookie = opts.cookie || 'kit_session';
  const SESSION_MS = 1000 * 60 * 60 * 12;
  const routes = [], stateParts = [], listeners = {}, loaded = [], defaultList = [];
  const sessions = new Map(); // sha256(cookie token) -> { userId, expires }   (kept in memory unless stateless)
  const stateless = !!platform.stateless, store = platform.store;
  let saveTimer = null, lazyTimer = null, sessTimer = null, dirty = false;

  const app = {
    name: opts.name || 'App', version: opts.version || '1', platform: platform.kind,
    ROLE_RANK, MIME, PART_SIZE, cookie, sessions, files: platform.files,
    id, now, str, send, readBytes, readJSON, limited, TooLarge,
    db: null,
    // Save the data soon. { lazy: true } waits up to a few minutes, for small things like "last seen".
    save(o = {}) {
      if (stateless) { dirty = true; return; }   // written once, at the end of the request
      if (o.lazy) { if (!lazyTimer && !saveTimer) lazyTimer = setTimeout(() => { lazyTimer = null; app.save(); }, o.wait || 5 * 60 * 1000); return; }
      clearTimeout(lazyTimer); lazyTimer = null;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => { saveTimer = null; platform.store.saveDb(app.db); }, 50);
    },
    flush() { clearTimeout(saveTimer); clearTimeout(lazyTimer); saveTimer = lazyTimer = null; dirty = false; return platform.store.saveDb(app.db); },
    // Small often-changing values (like when a sign last checked in), kept apart from the main data
    // so they don't rewrite it each time. app.mark(key, value, minGapMs) / app.marks[key]
    marks: {},
    mark(key, value, gap = 0) {
      const old = app.marks[key];
      app.marks[key] = value;
      if (stateless) { if (!old || !gap || Date.parse(value) - Date.parse(old) >= gap) return store.putMark(key, value); return; }
      app.db.marks = app.marks; app.save({ lazy: true });
    },
    // A module fills in the parts of the data file it owns, for new and older files alike.
    defaults(fields) { defaultList.push(fields); fill(fields); },
    can(user, role) { return !!user && ROLE_RANK[user.role] >= ROLE_RANK[role || 'Contributor']; },
    // route(method, '/api/things/:id', handler(req, c) -> Response, { auth: 'public' | 'user', role: 'Administrator' })
    route(method, pattern, handler, o = {}) {
      const keys = [];
      const re = pattern instanceof RegExp ? pattern : new RegExp('^' + pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\/:(\w+)(\\\?)?/g, (m, k, opt) => { keys.push(k); return opt ? '(?:/([^/]+))?' : '/([^/]+)'; }) + '$');
      routes.push({ method, re, keys, handler, auth: o.auth || 'user', role: o.role || null });
    },
    state(fn) { stateParts.push(fn); },
    on(event, fn) { (listeners[event] = listeners[event] || []).push(fn); },
    emit(event, ...args) { for (const fn of listeners[event] || []) fn(...args); },
    has(name) { return loaded.includes(name); },
    // await app.use(module, options): adds a module. Modules are added in order; one that needs another comes after it.
    async use(mod, options = {}) {
      for (const need of mod.needs || []) if (!loaded.includes(need)) throw new Error(`The ${mod.name} module needs the ${need} module. Add app.use(...) for ${need} first.`);
      if (mod.platforms && !mod.platforms.includes(platform.kind)) return app;  // e.g. the updater only runs on Node.js
      await mod.setup(app, options); loaded.push(mod.name); return app;
    },
    servePublic: (req, rel) => platform.servePublic(req, rel),
    // ---------- sign-ins (kept by a scrambled form of the cookie, never the cookie itself) ----------
    async startSession(user) {
      const tok = id(24);
      await sess.set(await sha256(tok), { userId: user.id, expires: Date.now() + SESSION_MS });
      return `${cookie}=${tok}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}` + (platform.secure ? '; Secure' : '');
    },
    async endSession(req) { const m = tokenOf(req); if (m) await sess.del(await sha256(m)); return `${cookie}=; Path=/; Max-Age=0`; },
    endSessionsFor(userId) { return sess.delUser(userId); },
    async getUser(req) {
      const tok = tokenOf(req); if (!tok) return null;
      const k = await sha256(tok), s = await sess.get(k);
      if (!s || s.expires < Date.now()) { if (s) await sess.del(k); return null; }
      if (s.expires - Date.now() < SESSION_MS - 30 * 60 * 1000) { s.expires = Date.now() + SESSION_MS; await sess.set(k, s); }  // stays signed in while in use
      return (app.db.users || []).find(u => u.id === s.userId) || null;
    },
    publicUser: u => ({ id: u.id, name: u.name, email: u.email, role: u.role, created: u.created }),

    // ---------- uploads, small or big ----------
    // Adds:  POST base              one request (files up to 90 MB)
    //        POST base/start        → { uploadId, file, partSize }   for bigger files, then
    //        PUT  base/part?uploadId&file&n   each 50 MB piece → { partNumber, etag }
    //        POST base/finish?uploadId&file   { parts }  → whatever done() returns
    // o: { accept(type) -> '.ext' | null, max, role, check(c) -> Response | null, done(c, { file, type, size }) -> Response }
    uploads(base, o) {
      const refuse = () => send(400, { error: o.refuseText || 'That kind of file can’t be added here.' });
      const typeOf = (req, c) => (c.url.searchParams.get('type') || req.headers.get('content-type') || '').split(';')[0].trim();
      const name = (c, ext) => { const f = c.url.searchParams.get('file'); return /^[a-f0-9]{24}\.[a-z0-9]{2,5}$/.test(f || '') && (!ext || f.endsWith(ext)) ? f : null; };
      const r = o.role ? { role: o.role } : {};
      app.route('POST', base, async (req, c) => {
        const bad = o.check && await o.check(c); if (bad) return bad;
        const type = typeOf(req, c), ext = o.accept(type); if (!ext) return refuse();
        const file = id(12) + ext;
        const length = Number(req.headers.get('content-length')) || null;
        if (length > o.max) throw new TooLarge();
        const { size } = await app.files.put(file, req.body, { type, max: o.max, length });
        return o.done(c, { file, type, size });
      }, r);
      app.route('POST', base + '/start', async (req, c) => {
        const bad = o.check && await o.check(c); if (bad) return bad;
        const type = typeOf(req, c), ext = o.accept(type); if (!ext) return refuse();
        if (Number(c.url.searchParams.get('size')) > o.max) throw new TooLarge();
        const file = id(12) + ext;
        return send(200, { uploadId: await app.files.startParts(file, type), file, partSize: PART_SIZE });
      }, r);
      app.route('PUT', base + '/part', async (req, c) => {
        const file = name(c), n = Number(c.url.searchParams.get('n')), up = c.url.searchParams.get('uploadId');
        if (!file || !up || !(n >= 1 && n <= 10000)) return send(400, { error: 'That piece of the upload wasn’t understood.' });
        return send(200, await app.files.putPart(file, up, n, req.body, PART_SIZE + 1024, Number(req.headers.get('content-length')) || null));
      }, r);
      app.route('POST', base + '/finish', async (req, c) => {
        const bad = o.check && await o.check(c); if (bad) return bad;
        const file = name(c), up = c.url.searchParams.get('uploadId'), type = typeOf(req, c), b = await readJSON(req);
        if (!file || !up || !o.accept(type) || !Array.isArray(b.parts) || !b.parts.length) return send(400, { error: 'The upload wasn’t complete.' });
        const { size } = await app.files.finishParts(file, up, b.parts.map(p => ({ partNumber: Number(p.partNumber), etag: String(p.etag) })));
        if (size > o.max) { await app.files.remove(file); throw new TooLarge(); }
        return o.done(c, { file, type, size });
      }, r);
    },

    // Answer one request. Every platform calls this.
    async handle(req) {
      const url = new URL(req.url);
      let p; try { p = decodeURIComponent(url.pathname); } catch { return send(400, 'Bad address'); }
      const method = req.method;
      let m;
      // Stored files (uploads, logos). Names are random, so they can be cached for good.
      if ((m = /^\/media\/([a-f0-9]+\.[a-z0-9]+)$/.exec(p))) return app.files.serve(req, m[1], 'public, max-age=31536000, immutable');
      if (p === '/') return new Response(null, { status: 302, headers: { Location: '/app/' } });
      const user = await app.getUser(req);
      for (const r of routes) {
        if (r.method !== method && !(r.method === 'GET' && method === 'HEAD')) continue;
        const mm = r.re.exec(p); if (!mm) continue;
        if (r.auth !== 'public') {
          if (!user) return send(401, { error: 'Please sign in.' });
          if (r.role && !app.can(user, r.role)) return send(403, { error: r.role === 'Administrator' ? 'Administrators only.' : 'Not allowed.' });
        }
        const params = {}; r.keys.forEach((k, i) => { params[k] = mm[i + 1]; });
        try {
          return await r.handler(req, { user, url, params, match: mm, method, path: p, req });
        } catch (err) {
          if (err instanceof TooLarge || err.message === 'too large' || (err.cause && err.cause instanceof TooLarge)) return send(413, { error: 'That file is too large.' });
          if (err.status) return send(err.status, { error: err.message });
          console.error(err);
          return send(500, { error: 'Something went wrong.' });
        }
      }
      if (!p.startsWith('/api/')) return send(404, 'Not found');
      if (!user) return send(401, { error: 'Please sign in.' });
      return send(404, { error: 'Not found' });
    },
  };
  function tokenOf(req) { const m = new RegExp('(?:^|;\\s*)' + cookie + '=([a-f0-9]+)').exec(req.headers.get('cookie') || ''); return m && m[1]; }
  function fill(fields) { for (const [k, v] of Object.entries(fields)) if (app.db[k] === undefined) { app.db[k] = typeof v === 'function' ? v() : v; app.save(); } }
  function saveSessions() { clearTimeout(sessTimer); sessTimer = setTimeout(() => { platform.store.saveSessions(Object.fromEntries(sessions)); }, 200); }
  // Sign-ins: in memory (saved now and then) on a Mac/PC; one stored row each on a stateless platform.
  const sess = stateless ? {
    get: k => store.getSession(k), set: (k, v) => store.putSession(k, v), del: k => store.deleteSession(k), delUser: u => store.deleteSessionsFor(u),
  } : {
    get: k => sessions.get(k), set: (k, v) => { sessions.set(k, v); saveSessions(); }, del: k => { sessions.delete(k); saveSessions(); },
    delUser: u => { for (const [k, s] of sessions) if (s.userId === u) sessions.delete(k); saveSessions(); },
  };

  // Load what was saved. A platform calls this once before answering requests
  // (a stateless platform makes a fresh app for every request, and calls app.end() after it).
  app.start = async function () {
    const saved = await platform.store.loadDb();
    app.isNew = !saved;
    app.db = saved || { version: 1 };
    if (!stateless) for (const [k, v] of Object.entries((await platform.store.loadSessions()) || {})) if (v.expires > Date.now()) sessions.set(k, v);
    app.marks = stateless ? await store.loadMarks() : (app.db.marks || {});
    dirty = false;
    if (app.isNew && opts.seed) opts.seed(app);
    if (opts.setup) await opts.setup(app);
    if (!stateless || app.isNew) app.save();
    return app;
  };
  // Stateless platforms: write the data after the request, if anything changed it.
  app.end = async function () { if (dirty) { dirty = false; await store.saveDb(app.db); } };

  // ---------- built-in routes ----------
  app.route('GET', '/api/version', () => send(200, { version: app.version, platform: platform.kind }), { auth: 'public' });
  app.route('GET', '/api/state', (req, c) => {
    const out = { addresses: platform.addresses(req), platform: platform.kind };
    for (const fn of stateParts) Object.assign(out, fn(c.user, c));
    return send(200, out);
  });
  return app;
}

module.exports = { createCore, MIME, ROLE_RANK, PART_SIZE, id, now, str, send, readBytes, readJSON, limited, sha256, TooLarge };
