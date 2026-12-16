// App Kit on Cloudflare Pages: the same app as kit/core/server.js, run by Pages Functions.
//
//   - Data (signs, schedules, users, sign-ins) is kept in a D1 database (binding DB).
//   - Uploaded files (clips, photos, logos) go to an R2 bucket (binding FILES) and are served straight from it.
//   - The browser files are the Pages site itself, built into dist/ by cloudflare/build.js.
//
// Every request gets a fresh copy of the app: it reads the latest data from D1, answers, and writes the data back
// only if the request changed it. Two changes saved at the same moment can't overwrite each other: the second one
// is refused with "please try again".
//
// In functions/[[path]].js:
//   export const onRequest = pagesApp(env => ({ name, version, cookie, seed, setup }));

'use strict';
const { createCore, send, TooLarge } = require('./app');

// ---------- files in R2 ----------
async function sized(body, length, max) {
  // R2 needs to know how big a file is before it starts. Browsers send that (Content-Length);
  // anything else is read into memory first, up to `max`.
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
    if (max && body.byteLength > max) throw new TooLarge();
    return { body, size: body.byteLength };
  }
  if (length != null && length >= 0) {
    if (max && length > max) throw new TooLarge();
    const fixed = new FixedLengthStream(length);   // fails the upload if fewer or more bytes arrive
    body.pipeTo(fixed.writable).catch(() => {});
    return { body: fixed.readable, size: length };
  }
  const chunks = []; let size = 0; const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    size += value.byteLength; if (max && size > max) { reader.cancel().catch(() => {}); throw new TooLarge(); }
    chunks.push(value);
  }
  const out = new Uint8Array(size); let at = 0; for (const c of chunks) { out.set(c, at); at += c.byteLength; }
  return { body: out, size };
}

// Send a stored file, with support for seeking in videos (Range requests).
async function serveR2(bucket, req, name, cache = 'public, max-age=31536000, immutable') {
  const obj = req.method === 'HEAD' ? await bucket.head(name) : await bucket.get(name, { range: req.headers, onlyIf: req.headers });
  if (!obj) return send(404, 'Not found');
  const h = new Headers();
  obj.writeHttpMetadata(h);
  h.set('ETag', obj.httpEtag); h.set('Cache-Control', cache); h.set('Accept-Ranges', 'bytes');
  if (req.method === 'HEAD') { h.set('Content-Length', String(obj.size)); return new Response(null, { status: 200, headers: h }); }
  if (!('body' in obj) || !obj.body) return new Response(null, { status: 304, headers: h });   // the browser already has it
  if (obj.range && req.headers.has('range')) {
    const r = obj.range, start = r.offset != null ? r.offset : obj.size - r.suffix, len = r.length != null ? r.length : obj.size - start;
    h.set('Content-Range', `bytes ${start}-${start + len - 1}/${obj.size}`); h.set('Content-Length', String(len));
    return new Response(obj.body, { status: 206, headers: h });
  }
  h.set('Content-Length', String(obj.size));
  return new Response(obj.body, { status: 200, headers: h });
}

function r2Files(bucket) {
  return {
    async put(name, body, o = {}) {
      const s = await sized(body, o.length, o.max);
      await bucket.put(name, s.body, { httpMetadata: { contentType: o.type || 'application/octet-stream' } });
      return { size: s.size };
    },
    async putBytes(name, bytes, o = {}) { await bucket.put(name, bytes, { httpMetadata: { contentType: o.type || 'application/octet-stream' } }); return { size: bytes.byteLength }; },
    serve: (req, name, cache) => serveR2(bucket, req, name, cache),
    async remove(name) { await bucket.delete(name); },
    async size(name) { const o = await bucket.head(name); return o ? o.size : 0; },
    // Big files, in pieces: each piece is a part of an R2 multipart upload.
    async startParts(name, type) { return (await bucket.createMultipartUpload(name, { httpMetadata: { contentType: type || 'application/octet-stream' } })).uploadId; },
    async putPart(name, uploadId, n, body, max, length) {
      const s = await sized(body, length, max);
      const part = await bucket.resumeMultipartUpload(name, uploadId).uploadPart(n, s.body);
      return { partNumber: part.partNumber, etag: part.etag };
    },
    async finishParts(name, uploadId, parts) {
      const obj = await bucket.resumeMultipartUpload(name, uploadId).complete(parts.sort((a, b) => a.partNumber - b.partNumber));
      return { size: obj.size };
    },
  };
}

// ---------- data in D1 ----------
// One table of named values. The main data is JSON text, saved in pieces under a new name each time;
// the "db:meta" row points at the current pieces, and is only switched if nobody else switched it first.
const PIECE = 200000;   // characters per row
const TABLE = 'CREATE TABLE IF NOT EXISTS kit (k TEXT PRIMARY KEY, v TEXT NOT NULL)';
function conflict() { const e = new Error('Someone else saved a change at the same moment. Please try that again.'); e.status = 409; return e; }

function d1Store(db, rid) {
  let meta = null;   // the db:meta row as it was read
  let made = null;
  const init = () => (made = made || db.prepare(TABLE).run());
  const one = async k => { await init(); const r = await db.prepare('SELECT v FROM kit WHERE k = ?').bind(k).first(); return r ? JSON.parse(r.v) : null; };
  const put = (k, v) => db.prepare('INSERT INTO kit (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v').bind(k, JSON.stringify(v));
  const many = async prefix => { await init(); return (await db.prepare('SELECT k, v FROM kit WHERE k LIKE ?').bind(prefix + '%').all()).results || []; };
  return {
    async loadDb() {
      await init();
      for (let tries = 0; tries < 3; tries++) {
        const m = await db.prepare("SELECT v FROM kit WHERE k = 'db:meta'").first();
        if (!m) { meta = null; return null; }
        const { gen, n } = JSON.parse(m.v);
        const rows = await many(`db:${gen}:`);
        if (rows.length === n) {
          rows.sort((a, b) => Number(a.k.slice(a.k.lastIndexOf(':') + 1)) - Number(b.k.slice(b.k.lastIndexOf(':') + 1)));
          meta = m.v;
          return JSON.parse(rows.map(r => r.v).join(''));
        }
      }
      throw new Error('The saved data could not be read. Please refresh the page.');
    },
    async saveDb(data) {
      await init();
      const text = JSON.stringify(data), old = meta ? JSON.parse(meta) : null;
      const gen = rid(), n = Math.max(1, Math.ceil(text.length / PIECE));
      const pieces = [];
      for (let i = 0; i < n; i++) pieces.push(db.prepare('INSERT INTO kit (k, v) VALUES (?, ?)').bind(`db:${gen}:${i}`, text.slice(i * PIECE, (i + 1) * PIECE)));
      for (let i = 0; i < pieces.length; i += 50) await db.batch(pieces.slice(i, i + 50));
      const next = JSON.stringify({ gen, n, prev: old ? old.gen : null });
      const r = old
        ? await db.prepare("UPDATE kit SET v = ? WHERE k = 'db:meta' AND v = ?").bind(next, meta).run()
        : await db.prepare("INSERT INTO kit (k, v) VALUES ('db:meta', ?) ON CONFLICT (k) DO NOTHING").bind(next).run();
      if (!r.meta || !r.meta.changes) {   // somebody else saved first: throw our pieces away
        await db.prepare('DELETE FROM kit WHERE k LIKE ?').bind(`db:${gen}:%`).run();
        throw conflict();
      }
      meta = next;
      // Keep the pieces just replaced (a request may still be reading them); remove the ones before.
      if (old && old.prev) await db.prepare('DELETE FROM kit WHERE k LIKE ?').bind(`db:${old.prev}:%`).run();
    },
    // Sign-ins: one row each.
    getSession: k => one('s:' + k),
    putSession: async (k, v) => { await init(); await put('s:' + k, v).run(); },
    deleteSession: async k => { await init(); await db.prepare('DELETE FROM kit WHERE k = ?').bind('s:' + k).run(); },
    async deleteSessionsFor(userId) {
      const gone = (await many('s:')).filter(r => { try { return JSON.parse(r.v).userId === userId; } catch { return true; } });
      if (gone.length) await db.batch(gone.map(r => db.prepare('DELETE FROM kit WHERE k = ?').bind(r.k)));
    },
    // Small often-changing values (app.mark).
    async loadMarks() { const out = {}; for (const r of await many('m:')) out[r.k.slice(2)] = JSON.parse(r.v); return out; },
    putMark: async (k, v) => { await init(); await put('m:' + k, v).run(); },
  };
}

// ---------- the Pages Function ----------
// makeOpts(env) → the same options as createApp() in kit/core/server.js.
function pagesApp(makeOpts) {
  const noStorage = () => { const e = new Error('File storage (R2) isn’t switched on for this site yet, so files can’t be uploaded.'); e.status = 503; throw e; };
  const missing = new Proxy({}, { get: () => noStorage });
  const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
  return async function onRequest(context) {
    const { request: req, env } = context;
    const url = new URL(req.url);
    if (url.pathname === '/') return Response.redirect(url.origin + '/app/', 302);
    const m = /^\/media\/([a-f0-9]+\.[a-z0-9]+)$/.exec(url.pathname);
    if (m && (req.method === 'GET' || req.method === 'HEAD')) return env.FILES ? serveR2(env.FILES, req, m[1]) : send(404, 'Not found');
    if (!env.DB) return send(500, { error: 'The D1 database (binding DB) isn’t connected to this Pages project.' });
    const app = createCore(makeOpts(env), {
      kind: 'cloudflare', secure: url.protocol === 'https:', stateless: true,
      files: env.FILES ? r2Files(env.FILES) : missing,
      store: d1Store(env.DB, rid),
      addresses: r => [new URL(r.url).origin],
      // Browser files are the Pages site: this tells the code below which one to send.
      servePublic: (r, rel) => new Response(null, { status: 200, headers: { 'x-kit-asset': '/app/' + String(rel).replace(/^\/+/, '') } }),
    });
    let res;
    try {
      await app.start();
      res = await app.handle(req);
      await app.end();
    } catch (err) {
      if (err.status) return send(err.status, { error: err.message });
      console.error(err);
      return send(500, { error: 'Something went wrong. Please try again.' });
    }
    const asset = res.headers.get('x-kit-asset');
    if (asset && env.ASSETS) {
      // Pages answers "/app/player.html" with a redirect to "/app/player", so ask for that form directly.
      const at = asset.replace(/\/index\.html$/, '/').replace(/\.html$/, '');
      return env.ASSETS.fetch(new Request(new URL(at, url), { method: req.method === 'HEAD' ? 'HEAD' : 'GET', headers: req.headers }));
    }
    return res;
  };
}

module.exports = { pagesApp, serveR2, r2Files, d1Store };
