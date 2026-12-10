# Users module

Sign-in page, Log Out, and the User Accounts page (admins only).
Roles, lowest to highest: Contributor, Administrator, Super-Admin. Nobody can give a role higher than their own,
or delete their own account. Passwords are stored scrambled (scrypt), never as typed.

Server: `app.use(require('./kit/modules/users/server'), { admin: { name, email, password } })`
The first admin account is created only when the data file has no users yet.

Pages: load `client.js` after the core. Optional: `Kit.users.config({ note: 'What each role can do in this app.' })`

Data: `db.users`. Adds `me` and `users` (admins only) to `Kit.S`. Routes: `/api/login`, `/api/logout`, `/api/users[/:id]`.
