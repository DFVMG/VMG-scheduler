// Users module: sign in and out, and the people who can use the app.
// Roles: Contributor < Administrator < Super-Admin. Nobody can give a role higher than their own.
//
//   app.use(require('./kit/modules/users/server'), { admin: { name: 'Admin', email: 'admin@example.com', password: 'changeme' } });
//   app.use(require('./kit/modules/users/server'), { firstRun: true });   // no starting account: the first visitor creates the admin
//
// Passwords are kept scrambled (PBKDF2-SHA256 with a random salt), never as typed. Each password keeps its own
// settings, so the strength can be raised later; accounts from older versions (scrypt) keep working.

'use strict';

const enc = new TextEncoder();
const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
const unhex = h => new Uint8Array((h.match(/../g) || []).map(x => parseInt(x, 16)));

async function pbkdf2(pw, saltHex, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(String(pw)), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(saltHex), iterations }, key, 256));
}
async function hashPassword(pw, iterations = 310000) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return { algo: 'pbkdf2', iter: iterations, salt, hash: await pbkdf2(pw, salt, iterations) };
}
function same(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
async function checkPassword(pw, user) {
  if (!user || !user.salt || !user.hash) return false;
  if (user.algo === 'pbkdf2') return same(await pbkdf2(pw, user.salt, user.iter || 310000), user.hash);
  // Accounts made before this version.
  const { scryptSync } = require('crypto');
  return same(scryptSync(String(pw), user.salt, 64).toString('hex'), user.hash);
}

module.exports = {
  name: 'users',
  hashPassword, checkPassword,
  async setup(app, o = {}) {
    const { send, readJSON, str, id, now, ROLE_RANK } = app;
    const ITER = o.iterations || 310000;
    if (!o.firstRun) {
      const admin = o.admin || { name: 'Admin', email: 'admin@example.com', password: 'changeme' };
      if (app.db.users === undefined) { const pw = await hashPassword(admin.password, ITER); app.db.users = [{ id: id(), name: admin.name, email: admin.email, role: 'Super-Admin', ...pw, created: now() }]; app.save(); }
    } else app.defaults({ users: [] });
    const pub = app.publicUser;
    const strip = u => { delete u.salt; delete u.hash; delete u.algo; delete u.iter; return u; };

    app.state(user => ({ me: pub(user), users: app.can(user, 'Administrator') ? app.db.users.map(pub) : [] }));

    // First visit with no accounts yet (firstRun): the sign-in page asks for the first admin instead.
    app.route('GET', '/api/setup', () => send(200, { needed: !app.db.users.length }), { auth: 'public' });
    app.route('POST', '/api/setup', async req => {
      if (app.db.users.length) return send(403, { error: 'This app is already set up. Sign in instead.' });
      const b = await readJSON(req), email = str(b.email, 120).toLowerCase();
      if (!/^[^@\s]+@[^@\s]+$/.test(email)) return send(400, { error: 'Enter a valid email.' });
      if (String(b.password || '').length < 10) return send(400, { error: 'Use at least 10 characters for the password.' });
      const u = { id: id(), name: str(b.name, 80) || email, email, role: 'Super-Admin', ...(await hashPassword(b.password, ITER)), created: now() };
      app.db.users.push(u); app.save();
      return send(200, { user: pub(u) }, { 'Set-Cookie': await app.startSession(u) });
    }, { auth: 'public' });

    app.route('POST', '/api/login', async req => {
      const b = await readJSON(req);
      const u = app.db.users.find(x => x.email.toLowerCase() === str(b.email).toLowerCase());
      if (!u || !(await checkPassword(b.password || '', u))) return send(401, { error: 'Email or password is incorrect.' });
      return send(200, { user: pub(u) }, { 'Set-Cookie': await app.startSession(u) });
    }, { auth: 'public' });
    app.route('POST', '/api/logout', async req => send(200, { ok: true }, { 'Set-Cookie': await app.endSession(req) }), { auth: 'public' });

    app.route('POST', '/api/users', async (req, c) => {
      const user = c.user, b = await readJSON(req);
      const role = ROLE_RANK[b.role] ? b.role : 'Contributor';
      if (ROLE_RANK[role] > ROLE_RANK[user.role]) return send(403, { error: 'You can’t create a user with a higher role than yours.' });
      const email = str(b.email, 120).toLowerCase();
      if (!/^[^@\s]+@[^@\s]+$/.test(email)) return send(400, { error: 'Enter a valid email.' });
      if (app.db.users.some(u => u.email.toLowerCase() === email)) return send(400, { error: 'That email already has an account.' });
      if (String(b.password || '').length < 8) return send(400, { error: 'Passwords need at least 8 characters.' });
      const u = { id: id(), name: str(b.name, 80) || email, email, role, ...(await hashPassword(b.password, ITER)), created: now() };
      app.db.users.push(u); app.save(); return send(200, pub(u));
    }, { role: 'Administrator' });

    async function editUser(req, c) {
      const user = c.user, target = app.db.users.find(u => u.id === c.params.id);
      if (!target) return send(404, { error: 'User not found.' });
      const self = target.id === user.id;
      if (!self && (!app.can(user, 'Administrator') || ROLE_RANK[target.role] > ROLE_RANK[user.role])) return send(403, { error: 'Not allowed.' });
      if (c.method === 'PATCH') {
        const b = await readJSON(req);
        if ('name' in b) target.name = str(b.name, 80) || target.name;
        if ('email' in b) {
          const email = str(b.email, 120).toLowerCase();
          if (!/^[^@\s]+@[^@\s]+$/.test(email)) return send(400, { error: 'Enter a valid email.' });
          if (app.db.users.some(u => u !== target && u.email.toLowerCase() === email)) return send(400, { error: 'That email already has an account.' });
          target.email = email;
        }
        if ('role' in b && !self && ROLE_RANK[b.role] && ROLE_RANK[b.role] <= ROLE_RANK[user.role]) target.role = b.role;
        if (b.password) {
          if (String(b.password).length < 8) return send(400, { error: 'Passwords need at least 8 characters.' });
          Object.assign(strip(target), await hashPassword(b.password, ITER));
        }
        app.save(); return send(200, pub(target));
      }
      if (self) return send(400, { error: 'You can’t delete your own account.' });
      app.db.users = app.db.users.filter(u => u !== target);
      app.endSessionsFor(target.id);
      app.save(); return send(200, { ok: true });
    }
    app.route('PATCH', '/api/users/:id', editUser);
    app.route('DELETE', '/api/users/:id', editUser);
  },
};
