# Media Library module

The Media Library page: upload images (PNG, JPG, GIF, WebP) and videos (MP4, MOV, WebM) up to 1 GB each,
choose or create a folder when uploading, Home folder always first, rename folders and clips in place,
drag clips onto a folder to move them, search all folders, select several to delete, type badge, TRT on videos,
resolution and file size on every card. Also the clip preview box that other pages use.

Needs: users.

Server: `app.use(require('./kit/modules/media-library/server'), { maxUpload: 1024 * 1024 * 1024 })`
Listen for `app.on('media:deleted', item => …)` to remove a deleted clip from anything of yours that uses it.
`app.media(id)` finds a clip.

Pages: load `style.css` and `client.js`. Helpers for your own pages: `Kit.media(id)`, `Kit.mediaLib.thumb(m)`,
`.previewClip([{ m, d }])`, `.homeId()`, `.orderedFolders()`, `.folderDrops(onDone)`, `.trt(seconds)`, `.fileSize(bytes)`,
`.learnDuration(m, videoElement, then)`, `.folderName(id)`.
Optional: `Kit.mediaLib.config({ usedIn: 'from every playlist and schedule' })` finishes the delete warning "It will also be removed …".

Data: `db.media`, `db.folders`; files in the data folder's `media/`. Routes: `/api/media[/:id]`, `/api/folders[/:id]`.
