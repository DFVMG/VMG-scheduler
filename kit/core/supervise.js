// Starts an App Kit app and keeps it running through updates.
//   node kit/core/supervise.js server.js
// When the app installs an update it exits with code 75; this starts it again with the new files.
// If the new version stops with an error within 20 seconds of starting, the previous version
// (kept by the updater) is put back and started instead.

'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const RESTART = 75;
const root = process.cwd();
const script = process.argv[2] || 'server.js';
let child = null, stopping = false, afterUpdate = false, started = 0;

function dataDir() { return path.resolve(process.env.VMG_DATA || process.env.KIT_DATA || path.join(root, 'data')); }
function backupDir() { return path.join(dataDir(), 'update-backup'); }

// Put the files from before the last update back in place.
function rollBack() {
  const b = backupDir();
  if (!fs.existsSync(path.join(b, 'server.js'))) return false;
  for (const name of fs.readdirSync(b)) {
    const from = path.join(b, name), to = path.join(root, name);
    fs.rmSync(to, { recursive: true, force: true });
    fs.cpSync(from, to, { recursive: true, preserveTimestamps: true });
  }
  fs.rmSync(b, { recursive: true, force: true });
  // The record of what's installed goes back too.
  try { const f = path.join(dataDir(), 'update.json'), st = JSON.parse(fs.readFileSync(f, 'utf8')); fs.writeFileSync(f, JSON.stringify(st.previous || {}, null, 2)); } catch {}
  try { fs.writeFileSync(path.join(dataDir(), 'update-rolled-back.json'), JSON.stringify({ when: new Date().toISOString() })); } catch {}
  return true;
}

function start() {
  started = Date.now();
  child = spawn(process.execPath, [script], { cwd: root, stdio: 'inherit', env: { ...process.env, KIT_SUPERVISED: '1' } });
  child.on('exit', (code, signal) => {
    child = null;
    if (stopping) return process.exit(0);
    if (code === RESTART) { afterUpdate = true; console.log('\nRestarting with the update…\n'); return setTimeout(start, 400); }
    if (afterUpdate && code !== 0 && Date.now() - started < 20000 && rollBack()) {
      console.log('\nThe update didn’t start, so the previous version was put back.\n');
      afterUpdate = false; return setTimeout(start, 400);
    }
    process.exit(code == null ? 1 : code);
  });
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { stopping = true; if (child) child.kill(sig); else process.exit(0); });
start();
