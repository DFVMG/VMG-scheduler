// VMG Scheduler — a self-contained sign scheduling server.
// Needs only Node.js 18 or newer. No other installs.
// Start:  node server.js      Then open http://localhost:8080

'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = Number(process.env.PORT) || 8080;
const ROOT = __dirname;
// The Mac app keeps its data in the user's Library folder (VMG_DATA); otherwise it sits next to this file.
const DATA_DIR = process.env.VMG_DATA ? path.resolve(process.env.VMG_DATA) : path.join(ROOT, 'data');
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(ROOT, 'public');
const APP_VERSION = '2026-12-09.1';
const MAX_UPLOAD = 1024 * 1024 * 1024; // 1 GB per file

fs.mkdirSync(MEDIA_DIR, { recursive: true });

// ---------- data ----------
const id = (n = 8) => crypto.randomBytes(n).toString('hex');
const now = () => new Date().toISOString();

function hashPassword(pw, salt = id(16)) {
  const hash = crypto.scryptSync(String(pw), salt, 64).toString('hex');
  return { salt, hash };
}
function checkPassword(pw, user) {
  if (!user || !user.salt) return false;
  const { hash } = hashPassword(pw, user.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(user.hash, 'hex'));
}

// The 10 fonts offered on Appearance. All are free web fonts, so every computer shows them the same.
const FONTS = ['Nunito', 'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Poppins', 'Inter', 'Oswald', 'Raleway', 'Merriweather'];
const DEFAULT_THEME = { btn: '#1f2a44', acc: '#d32f2f', btnText: '#ffffff', titleColor: '#d32f2f', font: 'Nunito', logoTop: 'VETERAN', logoBottom: 'MEDIA GROUP' };

function seed() {
  const signs = [];
  for (let i = 1; i <= 8; i++) {
    signs.push({
      id: id(), name: 'SIGN 0' + i, token: id(12),
      locationId: String(i + 1), city: 'Sarasota', state: 'FL',
      location: 'Frame 0' + i, orientation: i === 1 ? 'Vertical' : 'Landscape',
      width: i === 1 ? 384 : 1920, height: i === 1 ? 1044 : 1080,
      playlist: [], schedules: [], lastSeen: null, created: now(),
    });
  }
  const pw = hashPassword('changeme');
  return {
    version: 1,
    syncVersion: 1,
    signs,
    folders: [{ id: id(), name: 'Home' }],
    media: [],
    users: [{ id: id(), name: 'Veteran Admin', email: 'admin@vmg.local', role: 'Super-Admin', salt: pw.salt, hash: pw.hash, created: now() }],
    theme: { ...DEFAULT_THEME },
  };
}

let db;
let saveTimer = null;
try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
catch { db = seed(); save(); console.log('Created a new data file with 8 signs and one admin login.'); }
// Fill in any missing file sizes from the files themselves
for (const m of db.media || []) {
  if (!m.size) { try { m.size = fs.statSync(path.join(MEDIA_DIR, m.file)).size; } catch {} }
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, DB_FILE);
  }, 50);
}

// ---------- sessions ----------
const sessions = new Map(); // token -> { userId, expires }
const SESSION_MS = 1000 * 60 * 60 * 12;
function getUser(req) {
  const m = /(?:^|;\s*)vmg_session=([a-f0-9]+)/.exec(req.headers.cookie || '');
  if (!m) return null;
  const s = sessions.get(m[1]);
  if (!s || s.expires < Date.now()) { sessions.delete(m && m[1]); return null; }
  s.expires = Date.now() + SESSION_MS;
  return db.users.find(u => u.id === s.userId) || null;
}
const ROLE_RANK = { 'Contributor': 1, 'Administrator': 2, 'Super-Admin': 3 };
const can = (user, role) => user && ROLE_RANK[user.role] >= ROLE_RANK[role];

// ---------- helpers ----------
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
function sniffImage(b) {
  if (b.length > 8 && b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') return '.png';
  if (b.length > 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return '.jpg';
  if (b.length > 6 && b.toString('latin1', 0, 4) === 'GIF8') return '.gif';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return '.webp';
  return null;
}
async function readJSON(req) {
  const b = await readBody(req);
  if (!b.length) return {};
  try { return JSON.parse(b.toString('utf8')); } catch { return {}; }
}
const publicUser = u => ({ id: u.id, name: u.name, email: u.email, role: u.role, created: u.created });
const str = (v, max = 200) => String(v == null ? '' : v).slice(0, max).trim();
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
  '.m4v': 'video/mp4', '.ico': 'image/x-icon',
};
const MEDIA_TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm' };

function serveFile(req, res, file, cache = 'no-cache') {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found');
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const range = req.headers.range;
    if (range) { // needed for video seeking on players
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      let start = m && m[1] ? Number(m[1]) : 0;
      let end = m && m[2] ? Number(m[2]) : st.size - 1;
      if (start >= st.size || end >= st.size || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { 'Content-Type': type, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes', 'Cache-Control': cache });
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes', 'Cache-Control': cache });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

// What a sign should show right now: today's scheduled items, else its playlist.
function activeItems(sign) {
  const d = new Date();
  const today = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); // local date
  const now = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  // A schedule with times runs only between its start and finish on each of its days.
  const scheduled = (sign.schedules || []).filter(s => s.start <= today && today <= s.end && (!s.startTime || (now >= s.startTime && now < s.endTime)));
  const list = scheduled.length ? scheduled : (sign.playlist || []).filter(i => !i.paused);
  return list.map(i => {
    const m = db.media.find(x => x.id === i.mediaId);
    if (!m) return null;
    return { url: '/media/' + m.file, type: m.type.startsWith('video') ? 'video' : 'image', duration: Math.max(1, Number(i.duration) || 8), name: m.name };
  }).filter(Boolean);
}
function playerConfig(sign) {
  return { name: sign.name, orientation: sign.orientation, width: sign.width, height: sign.height, version: db.syncVersion + ':' + (sign.rev || 0), items: activeItems(sign) };
}

// ---------- routes ----------
async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = decodeURIComponent(url.pathname);
  const method = req.method;
  const user = getUser(req);

  // --- public: player pages and media ---
  let m;
  if ((m = /^\/player\/([a-f0-9]{24})$/.exec(p))) {
    if (!db.signs.some(s => s.token === m[1])) return send(res, 404, 'Unknown sign');
    return serveFile(req, res, path.join(PUBLIC_DIR, 'player.html'));
  }
  if ((m = /^\/api\/player\/([a-f0-9]{24})$/.exec(p))) {
    const sign = db.signs.find(s => s.token === m[1]);
    if (!sign) return send(res, 404, { error: 'Unknown sign' });
    sign.lastSeen = now(); save();
    return send(res, 200, playerConfig(sign));
  }
  if ((m = /^\/media\/([a-f0-9]+\.[a-z0-9]+)$/.exec(p))) {
    return serveFile(req, res, path.join(MEDIA_DIR, m[1]), 'public, max-age=31536000, immutable');
  }
  if (p === '/' ) { res.writeHead(302, { Location: '/app/' }); return res.end(); }
  if (p.startsWith('/app/') || p === '/player.js' || p === '/player-sw.js') {
    let rel = p === '/player.js' || p === '/player-sw.js' ? p : p.slice(4);
    if (rel === '/' || rel === '') rel = '/index.html';
    const file = path.join(PUBLIC_DIR, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
    if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, 'Forbidden');
    return serveFile(req, res, file);
  }

  // --- auth ---
  if (p === '/api/login' && method === 'POST') {
    const b = await readJSON(req);
    const u = db.users.find(x => x.email.toLowerCase() === str(b.email).toLowerCase());
    if (!u || !checkPassword(b.password || '', u)) return send(res, 401, { error: 'Email or password is incorrect.' });
    const tok = id(24);
    sessions.set(tok, { userId: u.id, expires: Date.now() + SESSION_MS });
    return send(res, 200, { user: publicUser(u) }, { 'Set-Cookie': `vmg_session=${tok}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}` });
  }
  if (p === '/api/logout' && method === 'POST') {
    const mm = /(?:^|;\s*)vmg_session=([a-f0-9]+)/.exec(req.headers.cookie || '');
    if (mm) sessions.delete(mm[1]);
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'vmg_session=; Path=/; Max-Age=0' });
  }
  if (p === '/api/version' && method === 'GET') return send(res, 200, { version: APP_VERSION });
  if (p === '/api/theme' && method === 'GET') return send(res, 200, db.theme);

  if (!p.startsWith('/api/')) return send(res, 404, 'Not found');
  if (!user) return send(res, 401, { error: 'Please sign in.' });

  // --- everything the admin pages need, in one call ---
  if (p === '/api/state' && method === 'GET') {
    const onlineCutoff = Date.now() - 90 * 1000;
    return send(res, 200, {
      me: publicUser(user),
      signs: db.signs.map(s => ({ ...s, online: !!(s.lastSeen && Date.parse(s.lastSeen) > onlineCutoff) })),
      media: db.media, folders: db.folders, theme: db.theme,
      users: can(user, 'Administrator') ? db.users.map(publicUser) : [],
      addresses: lanAddresses().map(a => `http://${a}:${PORT}`),
    });
  }

  // --- signs ---
  if (p === '/api/signs' && method === 'POST') {
    if (!can(user, 'Administrator')) return send(res, 403, { error: 'Administrators only.' });
    const b = await readJSON(req);
    const sign = { id: id(), name: str(b.name, 24).toUpperCase() || 'NEW SIGN', token: id(12), locationId: '', city: '', state: '', location: '', orientation: 'Landscape', width: 1920, height: 1080, playlist: [], schedules: [], lastSeen: null, created: now() };
    db.signs.push(sign); save();
    return send(res, 200, sign);
  }
  if ((m = /^\/api\/signs\/([a-f0-9]+)(\/[a-z]+)?(?:\/([a-f0-9]+))?$/.exec(p))) {
    const sign = db.signs.find(s => s.id === m[1]);
    if (!sign) return send(res, 404, { error: 'Sign not found.' });
    const sub = m[2] || '';
    if (!sub && method === 'PATCH') {
      const b = await readJSON(req);
      const adminFields = ['locationId', 'city', 'state'];
      for (const k of ['name', 'location', 'orientation', 'width', 'height', ...adminFields]) {
        if (!(k in b)) continue;
        if (adminFields.includes(k) && !can(user, 'Administrator')) continue;
        if (k === 'name') sign.name = str(b.name, 24).toUpperCase() || sign.name;
        else if (k === 'orientation') sign.orientation = b.orientation === 'Vertical' ? 'Vertical' : 'Landscape';
        else if (k === 'width' || k === 'height') sign[k] = Math.max(1, Math.min(10000, Number(b[k]) || sign[k]));
        else sign[k] = str(b[k], 120);
      }
      sign.rev = (sign.rev || 0) + 1; save();
      return send(res, 200, sign);
    }
    if (!sub && method === 'DELETE') {
      if (!can(user, 'Administrator')) return send(res, 403, { error: 'Administrators only.' });
      db.signs = db.signs.filter(s => s !== sign); save();
      return send(res, 200, { ok: true });
    }
    if (sub === '/playlist' && method === 'PUT') {
      const b = await readJSON(req);
      sign.playlist = (Array.isArray(b.items) ? b.items : []).filter(i => db.media.some(x => x.id === i.mediaId)).slice(0, 500)
        .map(i => ({ id: i.id || id(), mediaId: i.mediaId, duration: Math.max(1, Math.min(3600, Number(i.duration) || 8)), paused: !!i.paused }));
      sign.rev = (sign.rev || 0) + 1; save();
      return send(res, 200, sign);
    }
    if (sub === '/schedules' && (method === 'POST' || (method === 'PUT' && m[3]))) {
      const b = await readJSON(req);
      const okDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
      if (!db.media.some(x => x.id === b.mediaId) || !okDate(b.start) || !okDate(b.end) || b.end < b.start) return send(res, 400, { error: 'Pick media and a valid start and end date.' });
      const okTime = t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t || '');
      const from = okTime(b.startTime) ? b.startTime : null, to = okTime(b.endTime) ? b.endTime : null;
      if ((b.startTime || b.endTime) && (!from || !to)) return send(res, 400, { error: 'Enter both a start and a finish time, like 9:00 AM.' });
      if (from && to && to <= from) return send(res, 400, { error: 'The finish time needs to be after the start time.' });
      const fields = { mediaId: b.mediaId, start: b.start, end: b.end, startTime: from, endTime: to, duration: Math.max(1, Math.min(3600, Number(b.duration) || 8)) };
      if (method === 'PUT') {
        const old = sign.schedules.find(s => s.id === m[3]);
        if (!old) return send(res, 404, { error: 'That clip is no longer on the calendar.' });
        Object.assign(old, fields);
      } else sign.schedules.push({ id: id(), ...fields });
      sign.rev = (sign.rev || 0) + 1; save();
      return send(res, 200, sign);
    }
    if (sub === '/schedules' && method === 'DELETE' && m[3]) {
      sign.schedules = sign.schedules.filter(s => s.id !== m[3]);
      sign.rev = (sign.rev || 0) + 1; save();
      return send(res, 200, sign);
    }
  }

  // --- synch now: every player reloads its content within seconds ---
  if (p === '/api/sync' && method === 'POST') { db.syncVersion++; save(); return send(res, 200, { ok: true }); }

  // --- media ---
  if (p === '/api/media' && method === 'POST') {
    const type = (req.headers['content-type'] || '').split(';')[0].trim();
    const ext = MEDIA_TYPES[type];
    if (!ext) return send(res, 400, { error: 'Upload a JPG, PNG, GIF, WebP image or an MP4, MOV or WebM video.' });
    const name = str(url.searchParams.get('name'), 160) || 'Untitled';
    const folder = db.folders.some(f => f.id === url.searchParams.get('folder')) ? url.searchParams.get('folder') : (db.folders[0] && db.folders[0].id);
    const file = id(12) + ext;
    const dest = path.join(MEDIA_DIR, file);
    let size = 0;
    await new Promise((resolve, reject) => {
      const out = fs.createWriteStream(dest);
      req.on('data', c => { size += c.length; if (size > MAX_UPLOAD) { req.destroy(); out.destroy(); reject(new Error('too large')); } });
      req.pipe(out);
      out.on('finish', resolve); out.on('error', reject); req.on('error', reject);
    }).catch(e => { try { fs.unlinkSync(dest); } catch {} throw e; });
    const item = { id: id(), name, file, type, size, folder, width: Number(url.searchParams.get('w')) || null, height: Number(url.searchParams.get('h')) || null, duration: Math.round(Number(url.searchParams.get('d')) * 10) / 10 || null, owner: user.name, created: now() };
    db.media.unshift(item); save();
    return send(res, 200, item);
  }
  if ((m = /^\/api\/media\/([a-f0-9]+)$/.exec(p))) {
    const item = db.media.find(x => x.id === m[1]);
    if (!item) return send(res, 404, { error: 'Media not found.' });
    if (method === 'PATCH') {
      const b = await readJSON(req);
      if ('name' in b) item.name = str(b.name, 160) || item.name;
      if ('folder' in b && db.folders.some(f => f.id === b.folder)) item.folder = b.folder;
      if ('duration' in b && Number(b.duration) > 0 && Number(b.duration) < 86400) item.duration = Math.round(Number(b.duration) * 10) / 10;
      save(); return send(res, 200, item);
    }
    if (method === 'DELETE') {
      db.media = db.media.filter(x => x !== item);
      for (const s of db.signs) {
        s.playlist = s.playlist.filter(i => i.mediaId !== item.id);
        s.schedules = s.schedules.filter(i => i.mediaId !== item.id);
        s.rev = (s.rev || 0) + 1;
      }
      try { fs.unlinkSync(path.join(MEDIA_DIR, item.file)); } catch {}
      save(); return send(res, 200, { ok: true });
    }
  }
  if (p === '/api/folders' && method === 'POST') {
    const b = await readJSON(req);
    const f = { id: id(), name: str(b.name, 60) || 'New folder' };
    db.folders.push(f); save(); return send(res, 200, f);
  }
  if ((m = /^\/api\/folders\/([a-f0-9]+)$/.exec(p)) && method === 'PATCH') {
    const fo = db.folders.find(f => f.id === m[1]);
    if (!fo) return send(res, 404, { error: 'That folder no longer exists.' });
    if (fo.name.toLowerCase() === 'home') return send(res, 400, { error: 'Home is the main folder and can’t be renamed.' });
    const name = str((await readJSON(req)).name, 60);
    if (!name) return send(res, 400, { error: 'Type a name for the folder.' });
    if (name.toLowerCase() === 'home') return send(res, 400, { error: 'Home is already the main folder. Choose another name.' });
    if (db.folders.some(f => f.id !== fo.id && f.name.toLowerCase() === name.toLowerCase())) return send(res, 400, { error: 'There’s already a folder called "' + name + '".' });
    fo.name = name; save(); return send(res, 200, fo);
  }
  if ((m = /^\/api\/folders\/([a-f0-9]+)$/.exec(p)) && method === 'DELETE') {
    const fo = db.folders.find(f => f.id === m[1]);
    if (fo && fo.name.toLowerCase() === 'home') return send(res, 400, { error: 'Home is the main folder and can’t be deleted.' });
    if (db.media.some(x => x.folder === m[1])) return send(res, 400, { error: 'Move or delete the media in this folder first.' });
    if (db.folders.length <= 1) return send(res, 400, { error: 'Keep at least one folder.' });
    db.folders = db.folders.filter(f => f.id !== m[1]); save(); return send(res, 200, { ok: true });
  }

  // --- users ---
  if (p === '/api/users' && method === 'POST') {
    if (!can(user, 'Administrator')) return send(res, 403, { error: 'Administrators only.' });
    const b = await readJSON(req);
    const role = ROLE_RANK[b.role] ? b.role : 'Contributor';
    if (ROLE_RANK[role] > ROLE_RANK[user.role]) return send(res, 403, { error: 'You can’t create a user with a higher role than yours.' });
    const email = str(b.email, 120).toLowerCase();
    if (!/^[^@\s]+@[^@\s]+$/.test(email)) return send(res, 400, { error: 'Enter a valid email.' });
    if (db.users.some(u => u.email.toLowerCase() === email)) return send(res, 400, { error: 'That email already has an account.' });
    if (String(b.password || '').length < 8) return send(res, 400, { error: 'Passwords need at least 8 characters.' });
    const pw = hashPassword(b.password);
    const u = { id: id(), name: str(b.name, 80) || email, email, role, salt: pw.salt, hash: pw.hash, created: now() };
    db.users.push(u); save(); return send(res, 200, publicUser(u));
  }
  if ((m = /^\/api\/users\/([a-f0-9]+)$/.exec(p))) {
    const target = db.users.find(u => u.id === m[1]);
    if (!target) return send(res, 404, { error: 'User not found.' });
    const self = target.id === user.id;
    if (!self && (!can(user, 'Administrator') || ROLE_RANK[target.role] > ROLE_RANK[user.role])) return send(res, 403, { error: 'Not allowed.' });
    if (method === 'PATCH') {
      const b = await readJSON(req);
      if ('name' in b) target.name = str(b.name, 80) || target.name;
      if ('email' in b) {
        const email = str(b.email, 120).toLowerCase();
        if (!/^[^@\s]+@[^@\s]+$/.test(email)) return send(res, 400, { error: 'Enter a valid email.' });
        if (db.users.some(u => u !== target && u.email.toLowerCase() === email)) return send(res, 400, { error: 'That email already has an account.' });
        target.email = email;
      }
      if ('role' in b && !self && ROLE_RANK[b.role] && ROLE_RANK[b.role] <= ROLE_RANK[user.role]) target.role = b.role;
      if (b.password) {
        if (String(b.password).length < 8) return send(res, 400, { error: 'Passwords need at least 8 characters.' });
        Object.assign(target, hashPassword(b.password));
      }
      save(); return send(res, 200, publicUser(target));
    }
    if (method === 'DELETE') {
      if (self) return send(res, 400, { error: 'You can’t delete your own account.' });
      db.users = db.users.filter(u => u !== target);
      for (const [k, s] of sessions) if (s.userId === target.id) sessions.delete(k);
      save(); return send(res, 200, { ok: true });
    }
  }

  // --- appearance ---
  if (p === '/api/theme' && method === 'PUT') {
    if (!can(user, 'Administrator')) return send(res, 403, { error: 'Administrators only.' });
    const b = await readJSON(req);
    const hex = v => /^#[0-9a-fA-F]{6}$/.test(v || '') ? v : null;
    db.theme = {
      btn: hex(b.btn) || DEFAULT_THEME.btn, acc: hex(b.acc) || DEFAULT_THEME.acc, btnText: hex(b.btnText) || DEFAULT_THEME.btnText,
      titleColor: hex(b.titleColor) || DEFAULT_THEME.titleColor,
      font: FONTS.includes(b.font) ? b.font : 'Nunito',
      logoTop: str(b.logoTop, 30) || DEFAULT_THEME.logoTop, logoBottom: str(b.logoBottom, 40),
      logoFile: db.theme.logoFile || null,
    };
    save(); return send(res, 200, db.theme);
  }
  // --- logo image: upload replaces the text logo; delete goes back to it ---
  if (p === '/api/theme/logo' && method === 'POST') {
    if (!can(user, 'Administrator')) return send(res, 403, { error: 'Administrators only.' });
    let buf;
    try { buf = await readBody(req, 5 * 1024 * 1024); } catch { return send(res, 400, { error: 'The logo must be smaller than 5 MB.' }); }
    if (!buf.length) return send(res, 400, { error: 'That file is empty.' });
    // Go by what the file actually contains, not the label the browser gave it.
    const ext = sniffImage(buf);
    if (!ext) return send(res, 400, { error: 'That file isn’t a PNG, JPG, WebP or GIF image. If it came from a design program, export it again as PNG.' });
    const file = id(12) + ext;
    fs.writeFileSync(path.join(MEDIA_DIR, file), buf);
    const old = db.theme.logoFile;
    db.theme = { ...db.theme, logoFile: file };
    if (old) { try { fs.unlinkSync(path.join(MEDIA_DIR, old)); } catch {} }
    save(); return send(res, 200, db.theme);
  }
  if (p === '/api/theme/logo' && method === 'DELETE') {
    if (!can(user, 'Administrator')) return send(res, 403, { error: 'Administrators only.' });
    const old = db.theme.logoFile;
    db.theme = { ...db.theme, logoFile: null };
    if (old) { try { fs.unlinkSync(path.join(MEDIA_DIR, old)); } catch {} }
    save(); return send(res, 200, db.theme);
  }

  return send(res, 404, { error: 'Not found' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch(err => {
    console.error(err);
    if (!res.headersSent) send(res, err.message === 'too large' ? 413 : 500, { error: err.message === 'too large' ? 'That file is too large.' : 'Something went wrong.' });
  });
});

function lanAddresses() {
  const addrs = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) addrs.push(a.address);
  return addrs;
}

// Started by the Mac app: stop when the app stops, so no copy is left running in the background.
if (process.env.VMG_PARENT_PID) {
  const parent = Number(process.env.VMG_PARENT_PID);
  setInterval(() => { try { process.kill(parent, 0); } catch (e) { process.exit(0); } }, 3000).unref();
}

server.on('error', e => {
  if (e.code === 'EADDRINUSE') {
    console.log('\nVMG Scheduler is already running in another window (port ' + PORT + ').');
    console.log('Close that Terminal window first, then start this one again.\n');
    process.exit(1);
  }
  throw e;
});
server.listen(PORT, '0.0.0.0', () => {
  const addrs = lanAddresses();
  console.log('\nVMG Scheduler is running.');
  console.log(`  On this computer:   http://localhost:${PORT}`);
  for (const a of addrs) console.log(`  On your network:    http://${a}:${PORT}   (use this for BrightSign players)`);
  console.log('\nFirst sign-in:  admin@vmg.local  /  changeme   (change it on User Accounts)');
  console.log('Leave this window open while testing. Press Ctrl+C to stop.\n');
});
