// Notes module: free-text notes plus photos and videos, kept on each "target" (a sign, a screen, a room…).
// Each target keeps them in target.notes = { text, updated, by, files: [...] }.
//
//   const notes = require('./kit/modules/notes/server');
//   await app.use(notes, { base: 'signs', targets: () => app.db.signs });
//   await notes.removeFiles(app, target)   // call when a target is deleted, to delete its files too

'use strict';

const TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm' };

async function removeFiles(app, target) {
  for (const f of (target.notes && target.notes.files) || []) await app.files.remove(f.file);
}

module.exports = {
  name: 'notes',
  needs: ['users'],
  removeFiles,
  setup(app, o = {}) {
    const { send, readJSON, str, id, now } = app;
    const base = o.base || 'targets';
    const targets = o.targets || (() => app.db.targets || []);
    const MAX = o.maxUpload || 500 * 1024 * 1024; // 500 MB per photo or video
    const find = tid => targets().find(t => t.id === tid);
    const notesOf = t => (t.notes = t.notes || { text: '', updated: null, by: null, files: [] });

    // The words: saved when the person presses SAVE.
    app.route('PUT', `/api/${base}/:id/notes`, async (req, c) => {
      const t = find(c.params.id); if (!t) return send(404, { error: 'Not found.' });
      const b = await readJSON(req), n = notesOf(t);
      n.text = String(b.text == null ? '' : b.text).slice(0, 20000);
      n.updated = now(); n.by = c.user.name;
      app.save(); return send(200, n);
    });
    // A photo or video: saved as soon as it's added (in 50 MB pieces when it's big).
    app.uploads(`/api/${base}/:id/notes/files`, {
      accept: type => TYPES[type] || null, max: MAX,
      refuseText: 'Add a JPG, PNG, GIF or WebP photo, or an MP4, MOV or WebM video.',
      check: c => (find(c.params.id) ? null : send(404, { error: 'Not found.' })),
      done(c, f) {
        const t = find(c.params.id), q = c.url.searchParams, n = notesOf(t);
        n.files.push({ id: id(), file: f.file, type: f.type, size: f.size, name: str(q.get('name'), 160) || 'Attachment', width: Number(q.get('w')) || null, height: Number(q.get('h')) || null, by: c.user.name, created: now() });
        app.save(); return send(200, n);
      },
    });
    app.route('DELETE', `/api/${base}/:id/notes/files/:fid`, async (req, c) => {
      const t = find(c.params.id); if (!t) return send(404, { error: 'Not found.' });
      const n = notesOf(t), f = n.files.find(x => x.id === c.params.fid);
      if (!f) return send(404, { error: 'That file is already gone.' });
      n.files = n.files.filter(x => x !== f);
      await app.files.remove(f.file);
      app.save(); return send(200, n);
    });
  },
};
