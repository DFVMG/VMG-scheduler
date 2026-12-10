// Users module: sign in and out, and the people who can use the app.
// Roles: Contributor < Administrator < Super-Admin. Nobody can give a role higher than their own.
//
//   app.use(require('./kit/modules/users/server'), { admin: { name: 'Admin', email: 'admin@example.com', password: 'changeme' } });

'use strict';
const crypto = require('crypto');

function hashPassword(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(String(pw), salt, 64).toString('hex') };
}
function checkPassword(pw, user) {
  if (!user || !user.salt) return false;
  const { hash } = hashPassword(pw, user.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(user.hash, 'hex'));
}

module.exports = {
  name: 'users',
  hashPassword, checkPassword,
  setup(app, o = {}) {
    const { send, readJSON, str, id, now, ROLE_RANK } = app;
    const admin = o.admin || { name: 'Admin', email: 'admin@example.com', password: 'changeme' };
    app.defaults({ users: () => { const pw = hashPassword(admin.password); return [{ id: id(), name: admin.name, email: admin.email, role: 'Super-Admin', salt: pw.salt, hash: pw.hash, created: now() }]; } });
    const pub = app.publicUser;

    app.state(user => ({ me: pub(user), users: app.can(user, 'Administrator') ? app.db.users.map(pub) : [] }));

    app.route('POST', '/api/login', async (req, res) => {
      const b = await readJSON(req);
      const u = app.db.users.find(x => x.email.toLowerCase() === str(b.email).toLowerCase());
      if (!u || !checkPassword(b.password || '', u)) return send(res, 401, { error: 'Email or password is incorrect.' });
      return send(res, 200, { user: pub(u) }, { 'Set-Cookie': app.startSession(u) });
    }, { auth: 'public' });
    app.route('POST', '/api/logout', (req, res) => send(res, 200, { ok: true }, { 'Set-Cookie': app.endSession(req) }), { auth: 'public' });

    app.route('POST', '/api/users', async (req, res, c) => {
      const user = c.user, b = await readJSON(req);
      const role = ROLE_RANK[b.role] ? b.role : 'Contributor';
      if (ROLE_RANK[role] > ROLE_RANK[user.role]) return send(res, 403, { error: 'You can’t create a user with a higher role than yours.' });
      const email = str(b.email, 120).toLowerCase();
      if (!/^[^@\s]+@[^@\s]+$/.test(email)) return send(res, 400, { error: 'Enter a valid email.' });
      if (app.db.users.some(u => u.email.toLowerCase() === email)) return send(res, 400, { error: 'That email already has an account.' });
      if (String(b.password || '').length < 8) return send(res, 400, { error: 'Passwords need at least 8 characters.' });
      const pw = hashPassword(b.password);
      const u = { id: id(), name: str(b.name, 80) || email, email, role, salt: pw.salt, hash: pw.hash, created: now() };
      app.db.users.push(u); app.save(); return send(res, 200, pub(u));
    }, { role: 'Administrator' });

    async function editUser(req, res, c) {
      const user = c.user, target = app.db.users.find(u => u.id === c.params.id);
      if (!target) return send(res, 404, { error: 'User not found.' });
      const self = target.id === user.id;
      if (!self && (!app.can(user, 'Administrator') || ROLE_RANK[target.role] > ROLE_RANK[user.role])) return send(res, 403, { error: 'Not allowed.' });
      if (c.method === 'PATCH') {
        const b = await readJSON(req);
        if ('name' in b) target.name = str(b.name, 80) || target.name;
        if ('email' in b) {
          const email = str(b.email, 120).toLowerCase();
          if (!/^[^@\s]+@[^@\s]+$/.test(email)) return send(res, 400, { error: 'Enter a valid email.' });
          if (app.db.users.some(u => u !== target && u.email.toLowerCase() === email)) return send(res, 400, { error: 'That email already has an account.' });
          target.email = email;
        }
        if ('role' in b && !self && ROLE_RANK[b.role] && ROLE_RANK[b.role] <= ROLE_RANK[user.role]) target.role = b.role;
        if (b.password) {
          if (String(b.password).length < 8) return send(res, 400, { error: 'Passwords need at least 8 characters.' });
          Object.assign(target, hashPassword(b.password));
        }
        app.save(); return send(res, 200, pub(target));
      }
      if (self) return send(res, 400, { error: 'You can’t delete your own account.' });
      app.db.users = app.db.users.filter(u => u !== target);
      app.endSessionsFor(target.id);
      app.save(); return send(res, 200, { ok: true });
    }
    app.route('PATCH', '/api/users/:id', editUser);
    app.route('DELETE', '/api/users/:id', editUser);
  },
};
