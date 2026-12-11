# Notes module

A Notes box for any target (a sign, a screen, a room…): free-text notes that are saved with SAVE NOTES,
plus photos and videos that are saved as soon as they're added. Click a photo or video to see it larger,
✕ to remove it. The Notes button shows a red dot when there are notes.

Needs: users.

Server:
```js
const notes = require('./kit/modules/notes/server');
app.use(notes, { base: 'signs', targets: () => app.db.signs });   // routes under /api/signs/:id/notes
notes.removeFiles(app, target);                                    // when a target is deleted
```
Data: `target.notes = { text, updated, by, files: [{ id, file, type, size, name, width, height, by, created }] }`.
Photos and videos up to 500 MB each, kept in the files folder.

Pages: load `style.css` and `client.js`, then:
```js
Kit.notes.config({ word: 'sign', api: '/api/signs/', targets: function () { return Kit.S.signs; } });
html += Kit.notes.button(target);              // a square Notes button with id="notesBtn"
Kit.$('#notesBtn').onclick = function () { Kit.notes.open(target); };
```
