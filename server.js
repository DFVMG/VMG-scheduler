// VMG Scheduler: schedules content for BrightSign digital signs.
// Built on the App Kit (kit/ folder). Needs only Node.js 18 or newer. No other installs.
// Start:  node kit/core/supervise.js server.js   (or just node server.js)   Then open http://localhost:8080
// The same app runs on Cloudflare: see cloudflare/ and wrangler.toml.

'use strict';
const path = require('path');
const kit = require('./kit/core/server');
const vmg = require('./kit/apps/vmg-scheduler');

const app = kit.createApp({
  name: 'VMG Scheduler',
  version: '2026-12-16.1',
  root: __dirname,
  // The Mac app keeps its data in the user's Library folder (VMG_DATA); otherwise it sits next to this file.
  dataDir: process.env.VMG_DATA || path.join(__dirname, 'data'),
  cookie: 'vmg_session',
  seed(app) { vmg.seed(app); console.log('Created a new data file with 8 signs and one admin login.'); },
  setup: app => vmg.setup(app, { updater: require('./kit/modules/updater/server') }),
});

app.listen(addrs => {
  console.log('\nVMG Scheduler is running.');
  console.log(`  On this computer:   http://localhost:${app.port}`);
  for (const a of addrs) console.log(`  On your network:    http://${a}:${app.port}   (use this for BrightSign players)`);
  console.log('\nFirst sign-in:  admin@vmg.local  /  changeme   (change it on User Accounts)');
  console.log('Leave this window open while testing. Press Ctrl+C to stop.\n');
});
