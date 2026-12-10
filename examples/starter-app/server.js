// Starter app: the smallest app built from the App Kit. Copy this folder (and the kit/ folder)
// to begin a new app. It has sign-in, users, appearance, a media library and a calendar for "screens".
// Start:  node server.js   Then open http://localhost:8080   (sign in: admin@example.com / changeme)

'use strict';
const path = require('path');
const kit = require('../../kit/core/server');      // in your own app: './kit/core/server'

const app = kit.createApp({ name: 'Starter App', version: '1', root: __dirname });
app.use(require('../../kit/modules/users/server'), { admin: { name: 'Admin', email: 'admin@example.com', password: 'changeme' } });
app.use(require('../../kit/modules/appearance/server'), { defaults: { logoTop: 'STARTER', logoBottom: 'APP' } });
app.use(require('../../kit/modules/media-library/server'));
app.defaults({ screens: () => [{ id: app.id(), name: 'Lobby Screen', schedules: [] }] });
app.use(require('../../kit/modules/calendar/server'), { base: 'screens', targets: () => app.db.screens });

// This app's own data: a list of screens.
app.state(() => ({ screens: app.db.screens }));
app.route('POST', '/api/screens', async (req, res) => {
  const b = await app.readJSON(req);
  const s = { id: app.id(), name: app.str(b.name, 40) || 'New Screen', schedules: [] };
  app.db.screens.push(s); app.save(); app.send(res, 200, s);
}, { role: 'Administrator' });

app.listen(() => console.log('Starter App is running at http://localhost:' + app.port));
