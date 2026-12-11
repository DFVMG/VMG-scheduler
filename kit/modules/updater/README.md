# Updater module

An **Update App** button at the bottom of Quick Links (admins only). It is grey, and turns red when a new version is out (the app checks when it starts, every 30 minutes, and whenever a page is opened or refreshed). It checks the app's GitHub repository for a newer
version, lists what changed, and with **UPDATE NOW** downloads it, installs it and restarts the app; the page reloads by
itself. Clips, settings, users and everything else in the data folder are kept.

Needs: users. It reads from GitHub's download link and public list of changes, which have no hourly limit, so it works for public repositories without a sign-in. Versions are read from the `version: '...'` line in the app's `server.js`; a higher one is newer.

Server:
```js
app.use(require('./kit/modules/updater/server'), { repo: 'owner/name', branch: 'main' });
```

Start the app with the supervisor, so it restarts by itself after an update:
```
node kit/core/supervise.js server.js
```
Without it, the update is installed and the app asks to be started again.

Safety: the files from before an update are kept in `data/update-backup`. If the new version stops with an error within
20 seconds of starting, the supervisor puts the previous version back, starts it, and the app says so once.

What's replaced: `server.js`, `public/`, `kit/`, and `examples/`, `README.md`, `.gitignore`, start scripts if the app has them.
Pages: load `style.css` and `client.js`.
