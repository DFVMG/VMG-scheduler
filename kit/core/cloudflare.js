// App Kit on Cloudflare: the same app as kit/core/server.js, run by a Worker.
//
//   - The whole app (data, sign-ins, routes) lives in one Durable Object, so there's exactly one copy of the data.
//     Its data is saved in the Durable Object's own storage.
//   - Uploaded files (clips, photos, logos) go to an R2 bucket and are served straight from it.
//   - The browser files (public/ and the kit's client files) are Workers Static Assets, built by cloudflare/build.js.
//
// In the app's Worker (see cloudflare/worker.js):
//   export const KitApp = durableApp(env => ({ name, version, cookie, seed, setup }));
//   export default { fetch: worker() };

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

// ---------- data in the Durable Object's storage ----------
// Saved as JSON text in pieces (a stored value has a size limit). Each save writes a new set of pieces,
// then points at it, then removes the old set, so a save that's cut short never leaves half-written data.
const PIECE = 32 * 1024;   // characters per piece (at most ~96 KB)
function doStore(storage) {
  let queue = Promise.resolve();
  const later = fn => (queue = queue.then(fn, fn));   // one save at a time, in order
  async function read(key) {
    const meta = await storage.get(key + ':meta'); if (!meta) return null;
    const keys = Array.from({ length: meta.n }, (_, i) => `${key}:${meta.gen}:${i}`);
    let text = '';
    for (let i = 0; i < keys.length; i += 128) { const got = await storage.get(keys.slice(i, i + 128)); for (const k of keys.slice(i, i + 128)) text += got.get(k) || ''; }
    return JSON.parse(text);
  }
  function write(key, value) {
    return later(async () => {
      const text = JSON.stringify(value), meta = (await storage.get(key + ':meta')) || { gen: 0, n: 0 };
      const gen = meta.gen + 1, n = Math.max(1, Math.ceil(text.length / PIECE)), entries = {};
      for (let i = 0; i < n; i++) entries[`${key}:${gen}:${i}`] = text.slice(i * PIECE, (i + 1) * PIECE);
      const names = Object.keys(entries);
      for (let i = 0; i < names.length; i += 128) { const part = {}; for (const k of names.slice(i, i + 128)) part[k] = entries[k]; await storage.put(part); }
      await storage.put(key + ':meta', { gen, n });
      const old = Array.from({ length: meta.n }, (_, i) => `${key}:${meta.gen}:${i}`);
      for (let i = 0; i < old.length; i += 128) await storage.delete(old.slice(i, i + 128));
    });
  }
  return {
    loadDb: () => read('db'), saveDb: db => write('db', db),
    loadSessions: () => read('sessions'), saveSessions: s => write('sessions', s),
  };
}

// ---------- the Durable Object that runs the app ----------
// makeOpts(env) → the same options as createApp() in kit/core/server.js.
function durableApp(makeOpts) {
  return class KitApp {
    constructor(ctx, env) { this.ctx = ctx; this.env = env; this.ready = null; }
    boot() {
      const env = this.env;
      const platform = {
        kind: 'cloudflare', secure: true,
        files: r2Files(env.FILES),
        store: doStore(this.ctx.storage),
        addresses: req => [new URL(req.url).origin],
        // Browser files are Static Assets, which the Worker serves: this tells it which one.
        servePublic: (req, rel) => new Response(null, { status: 200, headers: { 'x-kit-asset': '/app/' + String(rel).replace(/^\/+/, '') } }),
      };
      this.app = createCore(makeOpts(env), platform);
      return this.app.start();
    }
    async fetch(req) {
      if (!this.ready) this.ready = this.boot().catch(e => { this.ready = null; throw e; });
      await this.ready;
      return this.app.handle(req);
    }
  };
}

// ---------- the Worker in front ----------
// Clips are sent straight from R2 (fast, and no Durable Object request needed); everything else goes to the app.
function worker() {
  return async function fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/') return Response.redirect(url.origin + '/app/', 302);
    const m = /^\/media\/([a-f0-9]+\.[a-z0-9]+)$/.exec(url.pathname);
    if (m && (req.method === 'GET' || req.method === 'HEAD')) return serveR2(env.FILES, req, m[1]);
    const app = env.APP.get(env.APP.idFromName('main'));
    const res = await app.fetch(req);
    const asset = res.headers.get('x-kit-asset');
    if (asset && env.ASSETS) {
      // Static Assets answer "/app/player.html" with a redirect to "/app/player", so ask for that form directly.
      const at = asset.replace(/\/index\.html$/, '/').replace(/\.html$/, '');
      return env.ASSETS.fetch(new Request(new URL(at, url), { method: req.method === 'HEAD' ? 'HEAD' : 'GET', headers: req.headers }));
    }
    return res;
  };
}

module.exports = { durableApp, worker, serveR2, r2Files, doStore };
