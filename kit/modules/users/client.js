// Users module, browser side: the sign-in page, Log Out, and the User Accounts page (admins only).
//   Kit.users.config({ note: 'What each role can do in this app.' })
(function () {
'use strict';
var K = window.Kit, S = K.S, I = K.I, RANK = K.RANK, esc = K.esc, $ = K.$, $$ = K.$$, api = K.api, toast = K.toast, fail = K.fail;
var cfg = { note: 'Contributors manage the content. Administrators can also manage users and Appearance.' };
K.users = { config: function (o) { Object.assign(cfg, o); } };

Object.assign(I, { users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14.5c2.6.2 4.4 1.9 5 5"/></svg>' });
K.nav({ id: 'users', label: 'User Accounts', href: '#/users', icon: I.users, group: 'SETTINGS', admin: true, order: 90 });

K.route('users', function () {
  if (!K.isAdmin()) { location.hash = '#/' + K.cfg.home; return; }
  var roles = Object.keys(RANK).filter(function (r) { return RANK[r] <= RANK[S.me.role]; });
  var rows = S.users.map(function (u) {
    var mine = u.id === S.me.id, higher = RANK[u.role] > RANK[S.me.role];
    return '<tr><td style="white-space:nowrap">' + (higher ? '' : '<button type="button" class="b sm" data-edit="' + u.id + '">' + I.pencil + 'Edit</button> ') + (mine || higher ? '' : '<button type="button" class="b sm danger" data-del="' + u.id + '">' + I.x + 'Delete</button>') + '</td>' +
      '<td>' + esc(u.name) + (mine ? ' <span class="badge">You</span>' : '') + '</td><td>' + esc(u.role) + '</td><td>' + esc(u.email) + '</td><td>' + esc(K.ago(u.created)) + '</td></tr>';
  }).join('');
  K.app.innerHTML = K.page('User Accounts', '', '<section class="card"><div style="margin-bottom:14px"><button type="button" class="b big" id="addU">+ ADD A USER</button></div>' +
    '<div class="tbl"><table><thead><tr><th style="width:190px">Actions</th><th>Name</th><th>Role</th><th>Email</th><th>Member Since</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
    '<p class="muted" style="margin-bottom:0">' + esc(cfg.note) + '</p></section>');
  function form(u) {
    var roleSel = '<label class="f">Role<select name="r"' + (u && u.id === S.me.id ? ' disabled' : '') + '>' + roles.map(function (r) { return '<option' + ((u ? u.role : 'Contributor') === r ? ' selected' : '') + '>' + r + '</option>'; }).join('') + '</select></label>';
    return '<h2>' + (u ? 'Edit user' : 'Add a user') + '</h2>' + roleSel + '<label class="f">Name<input name="n" required value="' + esc(u ? u.name : '') + '"></label><label class="f">Email<input type="email" name="e" required value="' + esc(u ? u.email : '') + '"></label>' +
      '<label class="f">' + (u ? 'New password (leave blank to keep)' : 'Password (8+ characters)') + '<input type="password" name="p" minlength="8"' + (u ? '' : ' required') + ' autocomplete="new-password"></label>' +
      '<div class="row"><button class="b" type="submit">' + (u ? 'SAVE' : 'ADD A USER') + '</button><button class="b plain" data-close>CANCEL</button></div>';
  }
  $('#addU').onclick = function () { K.modal(form(null), function (f, close) { return api('POST', '/api/users', { role: f.r.value, name: f.n.value, email: f.e.value, password: f.p.value }).then(function () { close(); toast('User added'); return K.refresh(); }); }); };
  $$('[data-edit]').forEach(function (b) { b.onclick = function () { var u = S.users.find(function (x) { return x.id === b.dataset.edit; }); K.modal(form(u), function (f, close) { var body = { name: f.n.value, email: f.e.value }; if (!f.r.disabled) body.role = f.r.value; if (f.p.value) body.password = f.p.value; return api('PATCH', '/api/users/' + u.id, body).then(function () { close(); toast('Saved'); return K.refresh(); }); }); }; });
  $$('[data-del]').forEach(function (b) { b.onclick = function () { var u = S.users.find(function (x) { return x.id === b.dataset.del; }); if (!confirm('Delete the account for ' + u.name + '?')) return; api('DELETE', '/api/users/' + u.id).then(function () { toast('User deleted'); return K.refresh(); }).catch(fail); }; });
});

K.route('logout', function () { return api('POST', '/api/logout').then(function () { S.me = null; location.hash = ''; K.renderLogin(); }); });

// ---------- sign-in page ----------
function bareLogo() { return K.logo().replace(/^<a[^>]*>/, '').replace(/<\/a>$/, ''); }
K.renderLogin = function (msg) {
  if (K.appearance) api('GET', '/api/theme').then(function (t) {
    S.theme = t; K.appearance.apply(t);
    var box = $('.login .logo'); if (!box) return;
    box.className = 'logo' + (t.logoFile ? ' big' : ''); box.style.transform = t.logoFile ? '' : 'scale(1.6)';
    box.innerHTML = bareLogo();
  }).catch(function () {});
  K.app.innerHTML = '<div class="login"><div class="logo' + (S.theme && S.theme.logoFile ? ' big' : '') + '" style="' + (S.theme && S.theme.logoFile ? '' : 'transform:scale(1.6)') + '">' + bareLogo() + '</div>' +
    '<form id="login"><label class="f">Email<input type="email" name="e" required autocomplete="username"></label><label class="f">Password<input type="password" name="p" required autocomplete="current-password"></label>' +
    '<p id="lerr" style="color:#991b1b;margin:0;font-weight:700">' + esc(msg || '') + '</p><button class="b big" type="submit">LOG IN</button></form></div>';
  $('#login').onsubmit = function (e) {
    e.preventDefault(); var f = e.target;
    api('POST', '/api/login', { email: f.e.value, password: f.p.value }).then(function () { return K.load(); }).then(function () { if (location.hash === '#/logout' || !location.hash) location.hash = '#/' + K.cfg.home; K.render(); })
      .catch(function (err) { $('#lerr').textContent = err.message; });
  };
  // A brand-new copy with no accounts yet (on Cloudflare): the first visitor creates the main admin.
  api('GET', '/api/setup').then(function (r) { if (r && r.needed && $('#login')) renderSetup(); }).catch(function () {});
};
function renderSetup() {
  var form = $('#login'); form.id = 'setup';
  form.innerHTML = '<h2 style="margin:0">Welcome! Create the main admin account</h2>' +
    '<p class="muted" style="margin:0">This is a new copy of ' + esc(K.cfg.name) + '. The account you create here can add everyone else.</p>' +
    '<label class="f">Your name<input type="text" name="n" required autocomplete="name"></label>' +
    '<label class="f">Email<input type="email" name="e" required autocomplete="username"></label>' +
    '<label class="f">Password (at least 10 characters)<input type="password" name="p" required minlength="10" autocomplete="new-password"></label>' +
    '<label class="f">Password again<input type="password" name="p2" required minlength="10" autocomplete="new-password"></label>' +
    '<p id="lerr" style="color:#991b1b;margin:0;font-weight:700"></p><button class="b big" type="submit">CREATE ACCOUNT</button>';
  form.onsubmit = function (e) {
    e.preventDefault(); var f = e.target;
    if (f.p.value !== f.p2.value) { $('#lerr').textContent = 'The two passwords don’t match.'; return; }
    api('POST', '/api/setup', { name: f.n.value, email: f.e.value, password: f.p.value }).then(function () { return K.load(); })
      .then(function () { location.hash = '#/' + K.cfg.home; K.render(); })
      .catch(function (err) { $('#lerr').textContent = err.message; });
  };
}
})();
