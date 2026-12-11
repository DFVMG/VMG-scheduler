# Calendar module

A month calendar for one target at a time. Your app decides what a target is: a sign, a screen, a room.
Double-click a day to open Schedule a Clip: one or more clips (stills get a "show for" seconds box), a run of days
(click a start then a finish, or double-click for one day), all day or between two times in 15-minute steps or typed,
Preview, then ADD TO CALENDAR. Click a clip on the calendar to Preview, Edit, Delete or close.

Needs: users, media-library.

Server:
```js
const calendar = require('./kit/modules/calendar/server');
app.use(calendar, { base: 'signs', targets: () => app.db.signs, changed: target => { … } });
calendar.activeNow(target)   // the events running right now
calendar.activeClips(target) // their clips in order, for players
```
Each target keeps its own `schedules` list of events: `{ id, start, end, startTime, endTime, items: [{ mediaId, duration }] }`.
One ADD TO CALENDAR makes one event, however many clips it has. Older one-clip entries are turned into events automatically.
Send `items` (or a single `mediaId` and `duration`). Routes: `POST /api/<base>/:id/schedules`, `PUT` and `DELETE /api/<base>/:id/schedules/:sid`.

Pages: load `style.css` and `client.js`, then:
```js
Kit.calendar.config({
  word: 'sign', api: '/api/signs/', icon: Kit.I.screen,
  targets: function () { return Kit.S.signs; },
  // optional: the green ACTIVE PLAYLIST / red NO PLAYLIST OUTPUT bar and day tags
  live: function (t) { return t.playlist.length; }, liveHref: function (t) { return '#/sign/' + t.id; },
  heading: function (t) { return t.name + ' Schedule'; },
  notes: ['Lines shown under the calendar.'],
});
```
