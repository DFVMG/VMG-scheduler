// VMG Scheduler on Cloudflare Pages: every request that isn't a plain page file comes here
// (dist/_routes.json, made by cloudflare/build.js, says which ones).

import { pagesApp } from '../kit/core/pages.js';
import vmg from '../kit/apps/vmg-scheduler.js';
import { VERSION } from '../cloudflare/version.js';   // written by cloudflare/build.js from server.js

export const onRequest = pagesApp(env => ({
  name: 'VMG Scheduler',
  version: VERSION,
  cookie: 'vmg_session',
  seed: vmg.seed,
  setup: app => vmg.setup(app, {
    firstRun: true,                                             // no default password: the first visitor creates the main admin
    iterations: Number(env.PASSWORD_ITERATIONS) || 20000,
    playerPoll: Number(env.PLAYER_POLL) || 30,                  // seconds between sign check-ins
  }),
}));
