// Media Library module: upload images and videos, sort them into folders (Home is always there),
// rename, move and delete them. Files are kept in the app's data/media folder and served at /media/.
//
//   app.use(require('./kit/modules/media-library/server'));
//   app.on('media:deleted', item => { ...remove it from anything of yours that uses it... });

'use strict';
const fs = require('fs');
const path = require('path');

const MEDIA_TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm' };

module.exports = {
  name: 'media-library',
  needs: ['users'],
  MEDIA_TYPES,
  setup(app, o = {}) {
    const { send, readJSON, str, id, now } = app;
    const MAX_UPLOAD = o.maxUpload || 1024 * 1024 * 1024; // 1 GB per file
    app.defaults({ folders: () => [{ id: id(), name: 'Home' }], media: [] });
    // Fill in any missing file sizes from the files themselves
    let filled = false;
    for (const m of app.db.media) if (!m.size) { try { m.size = fs.statSync(path.join(app.filesDir, m.file)).size; filled = true; } catch {} }
    if (filled) app.save();
    app.media = mid => app.db.media.find(x => x.id === mid);

    app.state(() => ({ media: app.db.media, folders: app.db.folders }));

    app.route('POST', '/api/media', async (req, res, c) => {
      const url = c.url, type = (req.headers['content-type'] || '').split(';')[0].trim();
      const ext = MEDIA_TYPES[type];
      if (!ext) return send(res, 400, { error: 'Upload a JPG, PNG, GIF, WebP image or an MP4, MOV or WebM video.' });
      const name = str(url.searchParams.get('name'), 160) || 'Untitled';
      const folder = app.db.folders.some(f => f.id === url.searchParams.get('folder')) ? url.searchParams.get('folder') : (app.db.folders[0] && app.db.folders[0].id);
      const file = id(12) + ext;
      const dest = path.join(app.filesDir, file);
      let size = 0;
      await new Promise((resolve, reject) => {
        const out = fs.createWriteStream(dest);
        req.on('data', ch => { size += ch.length; if (size > MAX_UPLOAD) { req.destroy(); out.destroy(); reject(new Error('too large')); } });
        req.pipe(out);
        out.on('finish', resolve); out.on('error', reject); req.on('error', reject);
      }).catch(e => { try { fs.unlinkSync(dest); } catch {} throw e; });
      const item = { id: id(), name, file, type, size, folder, width: Number(url.searchParams.get('w')) || null, height: Number(url.searchParams.get('h')) || null, duration: Math.round(Number(url.searchParams.get('d')) * 10) / 10 || null, owner: c.user.name, created: now() };
      app.db.media.unshift(item); app.save();
      app.emit('media:added', item);
      return send(res, 200, item);
    });
    app.route('PATCH', '/api/media/:id', async (req, res, c) => {
      const item = app.media(c.params.id);
      if (!item) return send(res, 404, { error: 'Media not found.' });
      const b = await readJSON(req);
      if ('name' in b) item.name = str(b.name, 160) || item.name;
      if ('folder' in b && app.db.folders.some(f => f.id === b.folder)) item.folder = b.folder;
      if ('duration' in b && Number(b.duration) > 0 && Number(b.duration) < 86400) item.duration = Math.round(Number(b.duration) * 10) / 10;
      app.save(); return send(res, 200, item);
    });
    app.route('DELETE', '/api/media/:id', (req, res, c) => {
      const item = app.media(c.params.id);
      if (!item) return send(res, 404, { error: 'Media not found.' });
      app.db.media = app.db.media.filter(x => x !== item);
      app.emit('media:deleted', item); // other modules remove it from playlists, calendars and so on
      try { fs.unlinkSync(path.join(app.filesDir, item.file)); } catch {}
      app.save(); return send(res, 200, { ok: true });
    });

    app.route('POST', '/api/folders', async (req, res) => {
      const b = await readJSON(req);
      const f = { id: id(), name: str(b.name, 60) || 'New folder' };
      app.db.folders.push(f); app.save(); return send(res, 200, f);
    });
    app.route('PATCH', '/api/folders/:id', async (req, res, c) => {
      const fo = app.db.folders.find(f => f.id === c.params.id);
      if (!fo) return send(res, 404, { error: 'That folder no longer exists.' });
      if (fo.name.toLowerCase() === 'home') return send(res, 400, { error: 'Home is the main folder and can’t be renamed.' });
      const name = str((await readJSON(req)).name, 60);
      if (!name) return send(res, 400, { error: 'Type a name for the folder.' });
      if (name.toLowerCase() === 'home') return send(res, 400, { error: 'Home is already the main folder. Choose another name.' });
      if (app.db.folders.some(f => f.id !== fo.id && f.name.toLowerCase() === name.toLowerCase())) return send(res, 400, { error: 'There’s already a folder called "' + name + '".' });
      fo.name = name; app.save(); return send(res, 200, fo);
    });
    app.route('DELETE', '/api/folders/:id', (req, res, c) => {
      const fid = c.params.id, fo = app.db.folders.find(f => f.id === fid);
      if (fo && fo.name.toLowerCase() === 'home') return send(res, 400, { error: 'Home is the main folder and can’t be deleted.' });
      if (app.db.media.some(x => x.folder === fid)) return send(res, 400, { error: 'Move or delete the media in this folder first.' });
      if (app.db.folders.length <= 1) return send(res, 400, { error: 'Keep at least one folder.' });
      app.db.folders = app.db.folders.filter(f => f.id !== fid); app.save(); return send(res, 200, { ok: true });
    });
  },
};
