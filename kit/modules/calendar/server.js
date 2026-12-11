// Calendar module: schedule events onto "targets" (signs, screens, rooms… whatever your app has).
// An event is one or more clips, played in order, for a run of days, all day or between a start and finish time.
// Each target keeps its own list in target.schedules:
//   { id, start, end, startTime, endTime, items: [{ mediaId, duration }] }
//
//   app.use(require('./kit/modules/calendar/server'), {
//     base: 'signs',                     // routes are /api/signs/:id/schedules
//     targets: () => app.db.signs,       // where the targets live
//     changed: target => { ... },        // optional: called after a schedule is added, changed or removed
//   });
//   calendar.activeNow(target)           // the events running right now
//   calendar.activeClips(target)         // their clips, in order (for players)

'use strict';

const okDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
const okTime = t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t || '');

// Older data files kept one clip per entry: turn them into events. Entries saved one after another
// with the same days and times were added together, so they become one event (they play the same way).
function upgrade(t) {
  if (!(t.schedules || []).some(e => !Array.isArray(e.items))) return false;
  const out = [];
  for (const e of t.schedules) {
    if (Array.isArray(e.items)) { out.push(e); continue; }
    const item = { mediaId: e.mediaId, duration: e.duration || 8 }, last = out[out.length - 1];
    if (last && last.legacy && last.start === e.start && last.end === e.end && last.startTime === e.startTime && last.endTime === e.endTime) { last.items.push(item); continue; }
    out.push({ id: e.id, start: e.start, end: e.end, startTime: e.startTime || null, endTime: e.endTime || null, items: e.mediaId ? [item] : [], legacy: true });
  }
  out.forEach(e => { delete e.legacy; });
  t.schedules = out.filter(e => e.items.length);
  return true;
}
// Events running at this moment, by the computer's local date and time.
function activeNow(target, d = new Date()) {
  const today = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const now = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  // A schedule with times runs only between its start and finish on each of its days.
  return (target.schedules || []).filter(s => s.start <= today && today <= s.end && (!s.startTime || (now >= s.startTime && now < s.endTime)));
}
// The clips of the events running now, each event's clips in their order.
function activeClips(target, d) { return activeNow(target, d).reduce((all, e) => all.concat(e.items || []), []); }

module.exports = {
  name: 'calendar',
  needs: ['users', 'media-library'],
  activeNow, activeClips,
  setup(app, o = {}) {
    const { send, readJSON, id } = app;
    const base = o.base || 'targets';
    const targets = o.targets || (() => app.db.targets || []);
    const changed = o.changed || (() => {});
    const find = tid => targets().find(t => t.id === tid);
    if (targets().map(upgrade).some(Boolean)) app.save();

    // A deleted clip comes out of every event; an event left with no clips comes off the calendar.
    app.on('media:deleted', item => {
      for (const t of targets()) {
        let hit = false;
        for (const e of t.schedules || []) { const n = e.items.length; e.items = e.items.filter(i => i.mediaId !== item.id); if (e.items.length !== n) hit = true; }
        if (hit) { t.schedules = t.schedules.filter(e => e.items.length); changed(t); }
      }
    });

    async function save(req, res, c) {
      const t = find(c.params.id);
      if (!t) return send(res, 404, { error: 'Not found.' });
      t.schedules = t.schedules || [];
      const b = await readJSON(req);
      // One clip (mediaId) or several (items), played in order.
      const list = Array.isArray(b.items) ? b.items : [{ mediaId: b.mediaId, duration: b.duration }];
      const items = list.slice(0, 100).map(i => ({ mediaId: i && i.mediaId, duration: Math.max(1, Math.min(3600, Number(i && i.duration) || 8)) }));
      if (!items.length || items.some(i => !app.media(i.mediaId)) || !okDate(b.start) || !okDate(b.end) || b.end < b.start) return send(res, 400, { error: 'Pick media and a valid start and end date.' });
      const from = okTime(b.startTime) ? b.startTime : null, to = okTime(b.endTime) ? b.endTime : null;
      if ((b.startTime || b.endTime) && (!from || !to)) return send(res, 400, { error: 'Enter both a start and a finish time, like 9:00 AM.' });
      if (from && to && to <= from) return send(res, 400, { error: 'The finish time needs to be after the start time.' });
      const fields = { start: b.start, end: b.end, startTime: from, endTime: to, items };
      if (c.method === 'PUT') {
        const old = t.schedules.find(s => s.id === c.params.sid);
        if (!old) return send(res, 404, { error: 'That clip is no longer on the calendar.' });
        Object.assign(old, fields);
      } else t.schedules.push({ id: id(), ...fields });
      changed(t); app.save();
      return send(res, 200, t);
    }
    app.route('POST', `/api/${base}/:id/schedules`, save);
    app.route('PUT', `/api/${base}/:id/schedules/:sid`, save);
    app.route('DELETE', `/api/${base}/:id/schedules/:sid`, (req, res, c) => {
      const t = find(c.params.id);
      if (!t) return send(res, 404, { error: 'Not found.' });
      t.schedules = (t.schedules || []).filter(s => s.id !== c.params.sid);
      changed(t); app.save();
      return send(res, 200, t);
    });
  },
};
