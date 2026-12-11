// VMG Scheduler: schedules content for BrightSign digital signs.
// Built on the App Kit (kit/ folder). Needs only Node.js 18 or newer. No other installs.
// Start:  node kit/core/supervise.js server.js   (or just node server.js)   Then open http://localhost:8080

'use strict';
const path = require('path');
const kit = require('./kit/core/server');
const calendar = require('./kit/modules/calendar/server');
const notes = require('./kit/modules/notes/server');

const app = kit.createApp({
  name: 'VMG Scheduler',
  version: '2026-12-11.3',
  root: __dirname,
  // The Mac app keeps its data in the user's Library folder (VMG_DATA); otherwise it sits next to this file.
  dataDir: process.env.VMG_DATA || path.join(__dirname, 'data'),
  cookie: 'vmg_session',
  seed(app) {
    app.db.syncVersion = 1;
    app.db.signs = [];
    for (let i = 1; i <= 8; i++) app.db.signs.push(newSign('SIGN 0' + i, {
      locationId: String(i + 1), city: 'Sarasota', state: 'FL', location: 'Frame 0' + i,
      orientation: i === 1 ? 'Vertical' : 'Landscape', width: i === 1 ? 384 : 1920, height: i === 1 ? 1044 : 1080,
    }));
    console.log('Created a new data file with 8 signs and one admin login.');
  },
});
const { send, readJSON, str, id, now } = app;

function newSign(name, more = {}) {
  return { id: kit.id(), name, token: kit.id(12), locationId: '', city: '', state: '', location: '', orientation: 'Landscape', width: 1920, height: 1080, playlist: [], schedules: [], lastSeen: null, created: kit.now(), ...more };
}
const bump = sign => { sign.rev = (sign.rev || 0) + 1; };

// ---------- the kit's modules ----------
app.use(require('./kit/modules/users/server'), { admin: { name: 'Veteran Admin', email: 'admin@vmg.local', password: 'changeme' } });
app.use(require('./kit/modules/appearance/server'), { defaults: { logoTop: 'VETERAN', logoBottom: 'MEDIA GROUP' } });
app.use(require('./kit/modules/media-library/server'));
app.use(calendar, { base: 'signs', targets: () => app.db.signs, changed: bump });
app.use(notes, { base: 'signs', targets: () => app.db.signs });
// The Update button: new versions come from the app's GitHub repository.
app.use(require('./kit/modules/updater/server'), { repo: 'DFVMG/VMG-scheduler', branch: 'main' });
app.defaults({ signs: [], syncVersion: 1 });

// A deleted clip comes off every playlist too.
app.on('media:deleted', item => { for (const s of app.db.signs) { s.playlist = s.playlist.filter(i => i.mediaId !== item.id); bump(s); } });

// ---------- what the admin pages get ----------
app.state(() => {
  const onlineCutoff = Date.now() - 90 * 1000;
  return { signs: app.db.signs.map(s => ({ ...s, online: !!(s.lastSeen && Date.parse(s.lastSeen) > onlineCutoff) })) };
});

// ---------- players ----------
// What a sign should show right now: its scheduled clips if any are running, else its playlist.
function activeItems(sign) {
  const scheduled = calendar.activeClips(sign);
  const list = scheduled.length ? scheduled : (sign.playlist || []).filter(i => !i.paused);
  return list.map(i => {
    const m = app.media(i.mediaId);
    if (!m) return null;
    return { url: '/media/' + m.file, type: m.type.startsWith('video') ? 'video' : 'image', duration: Math.max(1, Number(i.duration) || 8), name: m.name };
  }).filter(Boolean);
}
const byToken = tok => app.db.signs.find(s => s.token === tok);
app.route('GET', /^\/player\/([a-f0-9]{24})$/, (req, res, c) => {
  if (!byToken(c.match[1])) return send(res, 404, 'Unknown sign');
  return app.serveFile(req, res, path.join(app.publicDir, 'player.html'));
}, { auth: 'public' });
app.route('GET', /^\/(player\.js|player-sw\.js)$/, (req, res, c) => app.serveFile(req, res, path.join(app.publicDir, c.match[1])), { auth: 'public' });
app.route('GET', /^\/api\/player\/([a-f0-9]{24})$/, (req, res, c) => {
  const sign = byToken(c.match[1]);
  if (!sign) return send(res, 404, { error: 'Unknown sign' });
  sign.lastSeen = now(); app.save();
  return send(res, 200, { name: sign.name, orientation: sign.orientation, width: sign.width, height: sign.height, version: app.db.syncVersion + ':' + (sign.rev || 0), items: activeItems(sign) });
}, { auth: 'public' });

// ---------- signs ----------
const findSign = (res, sid) => { const s = app.db.signs.find(x => x.id === sid); if (!s) send(res, 404, { error: 'Sign not found.' }); return s; };
app.route('POST', '/api/signs', async (req, res) => {
  const b = await readJSON(req);
  const sign = newSign(str(b.name, 24).toUpperCase() || 'NEW SIGN');
  app.db.signs.push(sign); app.save();
  return send(res, 200, sign);
}, { role: 'Administrator' });
app.route('PATCH', '/api/signs/:id', async (req, res, c) => {
  const sign = findSign(res, c.params.id); if (!sign) return;
  const b = await readJSON(req);
  const adminFields = ['locationId', 'city', 'state'];
  for (const k of ['name', 'location', 'orientation', 'width', 'height', ...adminFields]) {
    if (!(k in b)) continue;
    if (adminFields.includes(k) && !app.can(c.user, 'Administrator')) continue;
    if (k === 'name') sign.name = str(b.name, 24).toUpperCase() || sign.name;
    else if (k === 'orientation') sign.orientation = b.orientation === 'Vertical' ? 'Vertical' : 'Landscape';
    else if (k === 'width' || k === 'height') sign[k] = Math.max(1, Math.min(10000, Number(b[k]) || sign[k]));
    else sign[k] = str(b[k], 120);
  }
  bump(sign); app.save();
  return send(res, 200, sign);
});
app.route('DELETE', '/api/signs/:id', (req, res, c) => {
  const sign = findSign(res, c.params.id); if (!sign) return;
  app.db.signs = app.db.signs.filter(s => s !== sign);
  notes.removeFiles(app, sign); // its notes' photos and videos go too
  app.save();
  return send(res, 200, { ok: true });
}, { role: 'Administrator' });
app.route('PUT', '/api/signs/:id/playlist', async (req, res, c) => {
  const sign = findSign(res, c.params.id); if (!sign) return;
  const b = await readJSON(req);
  sign.playlist = (Array.isArray(b.items) ? b.items : []).filter(i => app.media(i.mediaId)).slice(0, 500)
    .map(i => ({ id: i.id || id(), mediaId: i.mediaId, duration: Math.max(1, Math.min(3600, Number(i.duration) || 8)), paused: !!i.paused }));
  bump(sign); app.save();
  return send(res, 200, sign);
});
// Synch now: every player reloads its content within seconds.
app.route('POST', '/api/sync', (req, res) => { app.db.syncVersion++; app.save(); return send(res, 200, { ok: true }); });

app.listen(addrs => {
  console.log('\nVMG Scheduler is running.');
  console.log(`  On this computer:   http://localhost:${app.port}`);
  for (const a of addrs) console.log(`  On your network:    http://${a}:${app.port}   (use this for BrightSign players)`);
  console.log('\nFirst sign-in:  admin@vmg.local  /  changeme   (change it on User Accounts)');
  console.log('Leave this window open while testing. Press Ctrl+C to stop.\n');
});
