// Calendar module: schedule media clips onto "targets" (signs, screens, rooms… whatever your app has)
// for a run of days, all day or between a start and finish time.
// Each target keeps its own list in target.schedules.
//
//   app.use(require('./kit/modules/calendar/server'), {
//     base: 'signs',                     // routes are /api/signs/:id/schedules
//     targets: () => app.db.signs,       // where the targets live
//     changed: target => { ... },        // optional: called after a schedule is added, changed or removed
//   });
//   calendar.activeNow(target)           // the schedules running right now (for players)

'use strict';

const okDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
const okTime = t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t || '');

// Schedules running at this moment, by the computer's local date and time.
function activeNow(target, d = new Date()) {
  const today = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const now = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  // A schedule with times runs only between its start and finish on each of its days.
  return (target.schedules || []).filter(s => s.start <= today && today <= s.end && (!s.startTime || (now >= s.startTime && now < s.endTime)));
}

module.exports = {
  name: 'calendar',
  needs: ['users', 'media-library'],
  activeNow,
  setup(app, o = {}) {
    const { send, readJSON, id } = app;
    const base = o.base || 'targets';
    const targets = o.targets || (() => app.db.targets || []);
    const changed = o.changed || (() => {});
    const find = tid => targets().find(t => t.id === tid);

    // A deleted clip comes off every calendar.
    app.on('media:deleted', item => { for (const t of targets()) { const before = (t.schedules || []).length; t.schedules = (t.schedules || []).filter(s => s.mediaId !== item.id); if (t.schedules.length !== before) changed(t); } });

    async function save(req, res, c) {
      const t = find(c.params.id);
      if (!t) return send(res, 404, { error: 'Not found.' });
      t.schedules = t.schedules || [];
      const b = await readJSON(req);
      if (!app.media(b.mediaId) || !okDate(b.start) || !okDate(b.end) || b.end < b.start) return send(res, 400, { error: 'Pick media and a valid start and end date.' });
      const from = okTime(b.startTime) ? b.startTime : null, to = okTime(b.endTime) ? b.endTime : null;
      if ((b.startTime || b.endTime) && (!from || !to)) return send(res, 400, { error: 'Enter both a start and a finish time, like 9:00 AM.' });
      if (from && to && to <= from) return send(res, 400, { error: 'The finish time needs to be after the start time.' });
      const fields = { mediaId: b.mediaId, start: b.start, end: b.end, startTime: from, endTime: to, duration: Math.max(1, Math.min(3600, Number(b.duration) || 8)) };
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
