// VMG Scheduler: everything that's only VMG (signs, playlists, players), on top of the App Kit.
// Used both by server.js (a Mac or PC) and by cloudflare/worker.js (Cloudflare).
// It sits in kit/apps/ so the Update App button (which replaces server.js, public/ and kit/) always brings it along.

'use strict';
const calendar = require('../modules/calendar/server');
const notes = require('../modules/notes/server');
const { id: newId, now: stamp } = require('../core/app');

function newSign(name, more = {}) {
  return { id: newId(), name, token: newId(12), locationId: '', city: '', state: '', location: '', orientation: 'Landscape', width: 1920, height: 1080, playlist: [], schedules: [], lastSeen: null, created: stamp(), ...more };
}
// A brand-new data file starts with eight signs.
function seed(app) {
  app.db.syncVersion = 1;
  app.db.signs = [];
  for (let i = 1; i <= 8; i++) app.db.signs.push(newSign('SIGN 0' + i, {
    locationId: String(i + 1), city: 'Sarasota', state: 'FL', location: 'Frame 0' + i,
    orientation: i === 1 ? 'Vertical' : 'Landscape', width: i === 1 ? 384 : 1920, height: i === 1 ? 1044 : 1080,
  }));
}

// o: { updater (the updater module, Mac/PC only), firstRun (no starting admin; the first visitor creates one), iterations, playerPoll (seconds) }
async function setup(app, o = {}) {
  const { send, readJSON, str, id, now } = app;
  const bump = sign => { sign.rev = (sign.rev || 0) + 1; };

  // ---------- the kit's modules ----------
  await app.use(require('../modules/users/server'), o.firstRun ? { firstRun: true, iterations: o.iterations } : { admin: { name: 'Veteran Admin', email: 'admin@vmg.local', password: 'changeme' } });
  await app.use(require('../modules/appearance/server'), { defaults: { logoTop: 'VETERAN', logoBottom: 'MEDIA GROUP' } });
  await app.use(require('../modules/media-library/server'));
  await app.use(calendar, { base: 'signs', targets: () => app.db.signs, changed: bump });
  await app.use(notes, { base: 'signs', targets: () => app.db.signs });
  // The Update App button (Mac/PC only, passed in by server.js): new versions come from the app's GitHub repository.
  if (o.updater) await app.use(o.updater, { repo: 'DFVMG/VMG-scheduler', branch: 'main' });
  app.defaults({ signs: [], syncVersion: 1 });

  // A deleted clip comes off every playlist too.
  app.on('media:deleted', item => { for (const s of app.db.signs) { s.playlist = s.playlist.filter(i => i.mediaId !== item.id); bump(s); } });

  // ---------- what the admin pages get ----------
  const POLL = o.playerPoll || 10;
  app.state(() => {
    // Online = checked in within the last few check-ins (the check-in time is only recorded once a minute online).
    const onlineCutoff = Date.now() - (Math.max(90, POLL * 3) + 60) * 1000;
    return { playerPoll: POLL, signs: app.db.signs.map(s => {
      const seen = app.marks['seen:' + s.id] || s.lastSeen || null;
      return { ...s, lastSeen: seen, online: !!(seen && Date.parse(seen) > onlineCutoff) };
    }) };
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
  app.route('GET', /^\/player\/([a-f0-9]{24})$/, (req, c) => (byToken(c.match[1]) ? app.servePublic(req, 'player.html') : send(404, 'Unknown sign')), { auth: 'public' });
  app.route('GET', /^\/(player\.js|player-sw\.js)$/, (req, c) => app.servePublic(req, c.match[1]), { auth: 'public' });
  app.route('GET', /^\/api\/player\/([a-f0-9]{24})$/, async (req, c) => {
    const sign = byToken(c.match[1]);
    if (!sign) return send(404, { error: 'Unknown sign' });
    await app.mark('seen:' + sign.id, now(), 60 * 1000);   // kept apart from the main data; written at most once a minute online
    return send(200, { name: sign.name, orientation: sign.orientation, width: sign.width, height: sign.height, version: app.db.syncVersion + ':' + (sign.rev || 0), poll: POLL, items: activeItems(sign) });
  }, { auth: 'public' });

  // ---------- signs ----------
  const findSign = sid => app.db.signs.find(x => x.id === sid);
  const noSign = () => send(404, { error: 'Sign not found.' });
  app.route('POST', '/api/signs', async req => {
    const b = await readJSON(req);
    const sign = newSign(str(b.name, 24).toUpperCase() || 'NEW SIGN');
    app.db.signs.push(sign); app.save();
    return send(200, sign);
  }, { role: 'Administrator' });
  app.route('PATCH', '/api/signs/:id', async (req, c) => {
    const sign = findSign(c.params.id); if (!sign) return noSign();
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
    return send(200, sign);
  });
  app.route('DELETE', '/api/signs/:id', async (req, c) => {
    const sign = findSign(c.params.id); if (!sign) return noSign();
    app.db.signs = app.db.signs.filter(s => s !== sign);
    await notes.removeFiles(app, sign); // its notes' photos and videos go too
    app.save();
    return send(200, { ok: true });
  }, { role: 'Administrator' });
  app.route('PUT', '/api/signs/:id/playlist', async (req, c) => {
    const sign = findSign(c.params.id); if (!sign) return noSign();
    const b = await readJSON(req);
    sign.playlist = (Array.isArray(b.items) ? b.items : []).filter(i => app.media(i.mediaId)).slice(0, 500)
      .map(i => ({ id: i.id || id(), mediaId: i.mediaId, duration: Math.max(1, Math.min(3600, Number(i.duration) || 8)), paused: !!i.paused }));
    bump(sign); app.save();
    return send(200, sign);
  });
  // Synch now: every player reloads its content at its next check-in.
  app.route('POST', '/api/sync', () => { app.db.syncVersion++; app.save(); return send(200, { ok: true }); });
}

module.exports = { setup, seed, newSign };
