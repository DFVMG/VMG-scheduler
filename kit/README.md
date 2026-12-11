# App Kit

Reusable pieces for building admin web apps like VMG Scheduler. Plain Node.js and plain browser
JavaScript: nothing to install besides Node.js 18+, and no build step.

| Piece | Folder | What it gives an app |
|---|---|---|
| **Core** (always needed) | `core/` | Web server, JSON data file, file storage at `/media/`, sign-in sessions and roles, page frame (logo bar, title bar, menu, Quick Links), buttons with the glass sheen, pop-up forms, messages |
| **Users** | `modules/users/` | Sign-in page, Log Out, User Accounts page; roles Contributor < Administrator < Super-Admin |
| **Appearance** | `modules/appearance/` | Logo (image or text), button / highlight / title colors, choice of 10 free fonts |
| **Media Library** | `modules/media-library/` | Upload images and videos, folders (Home always there), search, rename, drag onto a folder to move, select and delete, clip preview |
| **Notes** | `modules/notes/` | A Notes box per target: typed notes plus photos and videos, with a red dot on the Notes button when there are notes |
| **Updater** | `modules/updater/` | An Update App button (grey, red when a new version is out): installs the newest version from the app's GitHub repository and restarts the app, keeping all data |
| **Calendar** | `modules/calendar/` | Month calendar per target (sign, screen, room…), double-click a day to schedule clips for a run of days and times, click a clip to preview, edit or delete |

Needs: Media Library, Notes and Updater need Users. Calendar needs Users and Media Library.

## Start a new app

The quickest way: copy `examples/starter-app/` next to a copy of this `kit/` folder and change the
`require('../../kit/...')` lines to `require('./kit/...')` and so on. The starter is about 60 lines.

### Server (`server.js`)

```js
const kit = require('./kit/core/server');
const app = kit.createApp({ name: 'My App', version: '1', root: __dirname });

app.use(require('./kit/modules/users/server'), { admin: { name: 'Admin', email: 'me@example.com', password: 'changeme' } });
app.use(require('./kit/modules/appearance/server'), { defaults: { logoTop: 'MY', logoBottom: 'COMPANY' } });
app.use(require('./kit/modules/media-library/server'));
app.defaults({ rooms: [] });
app.use(require('./kit/modules/calendar/server'), { base: 'rooms', targets: () => app.db.rooms });

app.state(() => ({ rooms: app.db.rooms }));                        // sent to the pages in Kit.S.rooms
app.route('POST', '/api/rooms', async (req, res, c) => { ... }, { role: 'Administrator' });
app.listen();
```

Start it with `node kit/core/supervise.js server.js` so the Updater can restart it after an update.

What `app` offers: `db` (the data, saved with `app.save()`), `defaults({...})`, `route(method, path, handler, { auth: 'public', role })`
(paths like `/api/rooms/:id`; the handler gets `c.user`, `c.params`, `c.url`), `state(fn)`, `on(event, fn)` / `emit`,
`send`, `readJSON`, `readBody`, `serveFile`, `id()`, `now()`, `str(value, maxLength)`, `can(user, role)`, `filesDir`, `media(id)`.

Events: `media:added`, `media:deleted` (remove a deleted clip from anything of yours that uses it).

### Pages (`public/index.html` and `public/app.js`)

Load the styles and scripts in this order: core, then the modules, then your own:

```html
<link rel="stylesheet" href="/kit/core/style.css">
<link rel="stylesheet" href="/kit/modules/appearance/style.css">
<link rel="stylesheet" href="/kit/modules/media-library/style.css">
<link rel="stylesheet" href="/kit/modules/calendar/style.css">
<div id="app"></div><div id="toast" role="status" aria-live="polite"></div>
<script src="/kit/core/client.js"></script>
<script src="/kit/modules/users/client.js"></script>
<script src="/kit/modules/appearance/client.js"></script>
<script src="/kit/modules/media-library/client.js"></script>
<script src="/kit/modules/calendar/client.js"></script>
<script src="/app/app.js"></script>
```

In `app.js`:

```js
Kit.nav({ id: 'home', label: 'Home', href: '#/home', icon: Kit.I.home, order: 10, hideOn: ['home'] });
Kit.route('home', function () { Kit.app.innerHTML = Kit.page('Home', '', '<section class="card">Hello</section>'); });
Kit.calendar.config({ word: 'room', api: '/api/rooms/', targets: function () { return Kit.S.rooms; } });
Kit.start({ name: 'My App', version: '1', home: 'home', homeLabel: 'Home' });
```

`Kit` offers: `S` (everything from `/api/state`), `page(title, sub, body, side)`, `modal(html, onSubmit)`, `toast(msg, isError)`,
`api(method, url, body)`, `refresh()`, `nav({...})`, `route(name, fn)`, `onRouteChange(fn)`, `onLoad(fn)`, `esc`, `$`, `$$`,
`isAdmin()`, `can(role)`, `ago(date)`, icons in `Kit.I`, and from the modules `Kit.media(id)`, `Kit.mediaLib.*`,
`Kit.calendar.*`, `Kit.users.config`, `Kit.appearance.config`.

Menu and Quick Links: one `Kit.nav` list feeds both. `order` sets the position (Dashboard 10, Media Library 20,
Calendar 40, Appearance 80, User Accounts 90), `group` adds a heading in the menu, `admin: true` shows it to admins only,
`hideOn` / `showOn` list the pages where a Quick Link is hidden or shown, and `button: true` makes a button
(with that `id`) instead of a link.

## Updating a piece

Each app keeps its own copy of `kit/`. When a piece gets better in one app, copy that piece's folder into the others.
Keep each piece's code inside its own folder, and anything app-specific in the app's own `server.js` and `public/`,
so the pieces stay drop-in.
