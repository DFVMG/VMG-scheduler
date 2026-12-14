// Media Library module: upload images and videos, sort them into folders (Home is always there),
// rename, move and delete them. Files are served at /media/.
//
//   await app.use(require('./kit/modules/media-library/server'));
//   app.on('media:deleted', item => { ...remove it from anything of yours that uses it... });

'use strict';

const MEDIA_TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm' };

module.exports = {
  name: 'media-library',
  needs: ['users'],
  MEDIA_TYPES,
  async setup(app, o = {}) {
    const { send, readJSON, str, id, now } = app;
    const MAX_UPLOAD = o.maxUpload || 1024 * 1024 * 1024; // 1 GB per file
    app.defaults({ folders: () => [{ id: id(), name: 'Home' }], media: [] });
    // Fill in any missing file sizes from the files themselves
    let filled = false;
    for (const m of app.db.media) if (!m.size) { const s = await app.files.size(m.file); if (s) { m.size = s; filled = true; } }
    if (filled) app.save();
    app.media = mid => app.db.media.find(x => x.id === mid);

    app.state(() => ({ media: app.db.media, folders: app.db.folders }));

    // Upload: one request for files up to 90 MB, in 50 MB pieces above that (see app.uploads in kit/core/app.js).
    app.uploads('/api/media', {
      accept: type => MEDIA_TYPES[type] || null, max: MAX_UPLOAD,
      refuseText: 'Upload a JPG, PNG, GIF, WebP image or an MP4, MOV or WebM video.',
      done(c, f) {
        const q = c.url.searchParams;
        const folder = app.db.folders.some(x => x.id === q.get('folder')) ? q.get('folder') : (app.db.folders[0] && app.db.folders[0].id);
        const item = { id: id(), name: str(q.get('name'), 160) || 'Untitled', file: f.file, type: f.type, size: f.size, folder, width: Number(q.get('w')) || null, height: Number(q.get('h')) || null, duration: Math.round(Number(q.get('d')) * 10) / 10 || null, owner: c.user.name, created: now() };
        app.db.media.unshift(item); app.save();
        app.emit('media:added', item);
        return send(200, item);
      },
    });
    app.route('PATCH', '/api/media/:id', async (req, c) => {
      const item = app.media(c.params.id);
      if (!item) return send(404, { error: 'Media not found.' });
      const b = await readJSON(req);
      if ('name' in b) item.name = str(b.name, 160) || item.name;
      if ('folder' in b && app.db.folders.some(f => f.id === b.folder)) item.folder = b.folder;
      if ('duration' in b && Number(b.duration) > 0 && Number(b.duration) < 86400) item.duration = Math.round(Number(b.duration) * 10) / 10;
      app.save(); return send(200, item);
    });
    app.route('DELETE', '/api/media/:id', async (req, c) => {
      const item = app.media(c.params.id);
      if (!item) return send(404, { error: 'Media not found.' });
      app.db.media = app.db.media.filter(x => x !== item);
      app.emit('media:deleted', item); // other modules remove it from playlists, calendars and so on
      await app.files.remove(item.file);
      app.save(); return send(200, { ok: true });
    });

    app.route('POST', '/api/folders', async req => {
      const b = await readJSON(req);
      const f = { id: id(), name: str(b.name, 60) || 'New folder' };
      app.db.folders.push(f); app.save(); return send(200, f);
    });
    app.route('PATCH', '/api/folders/:id', async (req, c) => {
      const fo = app.db.folders.find(f => f.id === c.params.id);
      if (!fo) return send(404, { error: 'That folder no longer exists.' });
      if (fo.name.toLowerCase() === 'home') return send(400, { error: 'Home is the main folder and can’t be renamed.' });
      const name = str((await readJSON(req)).name, 60);
      if (!name) return send(400, { error: 'Type a name for the folder.' });
      if (name.toLowerCase() === 'home') return send(400, { error: 'Home is already the main folder. Choose another name.' });
      if (app.db.folders.some(f => f.id !== fo.id && f.name.toLowerCase() === name.toLowerCase())) return send(400, { error: 'There’s already a folder called "' + name + '".' });
      fo.name = name; app.save(); return send(200, fo);
    });
    app.route('DELETE', '/api/folders/:id', (req, c) => {
      const fid = c.params.id, fo = app.db.folders.find(f => f.id === fid);
      if (fo && fo.name.toLowerCase() === 'home') return send(400, { error: 'Home is the main folder and can’t be deleted.' });
      if (app.db.media.some(x => x.folder === fid)) return send(400, { error: 'Move or delete the media in this folder first.' });
      if (app.db.folders.length <= 1) return send(400, { error: 'Keep at least one folder.' });
      app.db.folders = app.db.folders.filter(f => f.id !== fid); app.save(); return send(200, { ok: true });
    });
  },
};
