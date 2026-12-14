// VMG Scheduler on Cloudflare. The same app as server.js on a Mac, run by a Worker.
// Deployed from GitHub by Cloudflare Workers Builds, using wrangler.toml (which runs cloudflare/build.js first).

import { durableApp, worker } from '../kit/core/cloudflare.js';
import vmg from '../kit/apps/vmg-scheduler.js';
import { VERSION } from './version.js';   // written by cloudflare/build.js from server.js

export const KitApp = durableApp(env => ({
  name: 'VMG Scheduler',
  version: VERSION,
  cookie: 'vmg_session',
  seed: vmg.seed,
  setup: app => vmg.setup(app, {
    firstRun: true,                                              // no default password: the first visitor creates the main admin
    iterations: Number(env.PASSWORD_ITERATIONS) || 100000,
    playerPoll: Number(env.PLAYER_POLL) || 30,                   // seconds between sign check-ins
  }),
}));

export default { fetch: worker() };
