// Media Library module, browser side: the Media Library page (upload, folders, search, rename,
// move by dragging onto a folder, select and delete), plus helpers other pages use:
//   Kit.media(id), Kit.mediaLib.thumb(m), .previewClip(list), .homeId(), .orderedFolders(), .folderDrops(onDone),
//   .trt(seconds), .fileSize(bytes), .learnDuration(m, video, then), .folderName(id)
//   Kit.mediaLib.config({ usedIn: 'from every playlist and schedule' })  // finishes "It will also be removed …"
(function () {
'use strict';
var K = window.Kit, S = K.S, I = K.I, esc = K.esc, $ = K.$, $$ = K.$$, api = K.api, toast = K.toast, fail = K.fail,
    modal = K.modal, page = K.page, app = K.app, refresh = K.refresh, load = K.load;
var cfg = { usedIn: 'everywhere in the app' };
Object.assign(I, {
  media: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/></svg>',
  folder: '<svg width="64" height="50" viewBox="0 0 64 50" aria-hidden="true"><path d="M4 6a3 3 0 0 1 3-3h17l6 6h27a3 3 0 0 1 3 3v32a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" fill="#d99a2b"/><rect x="8" y="12" width="48" height="10" rx="1.5" fill="#fff" opacity=".9"/><path d="M2 18a3 3 0 0 1 3-3h54a3 3 0 0 1 3 3l-2 26a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" fill="#f5c04e"/></svg>',
});

function media(id) { return S.media.find(function (m) { return m.id === id; }); }
function folderName(id) { var f = S.folders.find(function (x) { return x.id === id; }); return f ? f.name : ''; }
function fileSize(b) {
  if (!b) return '–';
  var u = ['bytes', 'KB', 'MB', 'GB'], i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return (i === 0 ? b : b < 10 ? b.toFixed(1) : Math.round(b)) + ' ' + u[i];
}
function trt(sec) {
  sec = Math.round(sec); var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), x = sec % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0');
}
function learnDuration(m, video, then) {
  function got() {
    if (!(isFinite(video.duration) && video.duration > 0)) return;
    var d = Math.round(video.duration * 10) / 10;
    if (m.duration !== d) { m.duration = d; api('PATCH', '/api/media/' + m.id, { duration: d }).catch(function () {}); }
    if (then) then(d);
  }
  if (video.readyState >= 1) got(); else video.addEventListener('loadedmetadata', got, { once: true });
}
function folderDrops(onDone) {
  $$('.fd[data-folder]').forEach(function (b) {
    var fid = b.dataset.folder;
    if (!fid) { b.title = 'Drop clips on one of your folders'; b.classList.add('nodrop'); return; }
    b.ondragover = function (e) { if (e.dataTransfer.types.indexOf('application/x-vmg-media') < 0) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (!b.classList.contains('drop')) { $$('.fd.drop').forEach(function (x) { x.classList.remove('drop'); }); b.classList.add('drop'); } };
    b.ondragleave = function (e) { if (!b.contains(e.relatedTarget)) b.classList.remove('drop'); };
    b.ondrop = function (e) {
      b.classList.remove('drop');
      var raw = e.dataTransfer.getData('application/x-vmg-media'); if (!raw) return;
      e.preventDefault(); e.stopPropagation();
      var ids = raw.split(',').filter(function (k) { var m = media(k); return m && m.folder !== fid; });
      if (!ids.length) { toast('Already in ' + folderName(fid)); return; }
      var n = 0;
      (function next() {
        if (n >= ids.length) { toast((ids.length === 1 ? '"' + media(ids[0]).name + '"' : ids.length + ' clips') + ' moved to ' + folderName(fid)); onDone(); return; }
        api('PATCH', '/api/media/' + ids[n], { folder: fid }).then(function () { n++; next(); }).catch(fail);
      })();
    };
  });
}
function homeId() { var h = S.folders.find(function (f) { return f.name.toLowerCase() === 'home'; }) || S.folders[0]; return h ? h.id : ''; }
function orderedFolders() { var h = homeId(); return S.folders.filter(function (f) { return f.id === h; }).concat(S.folders.filter(function (f) { return f.id !== h; })); }

function thumb(m, cls) {
  if (!m) return '<div class="' + (cls || 'thumb') + '"></div>';
  if (m.type.indexOf('video') === 0) return '<video class="' + (cls || 'thumb') + '" src="/media/' + m.file + '#t=0.5" muted preload="metadata" aria-label="' + esc(m.name) + '"></video>';
  return '<img class="' + (cls || 'thumb') + '" src="/media/' + m.file + '" alt="' + esc(m.name) + '" loading="lazy">';
}

// A preview box: one clip, or several in order. A video plays to its end; a still shows for its seconds.
function previewClip(list, back) {
  if (!Array.isArray(list)) list = [{ m: list, d: 8 }];
  list = list.filter(function (x) { return x.m; }); if (!list.length) return;
  var at = 0, timer = null;
  var wrap = document.createElement('div'); wrap.className = 'modal evopt'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-label', 'Preview');
  function show() {
    clearTimeout(timer);
    var it = list[at], m = it.m, vid = m.type.indexOf('video') === 0, many = list.length > 1;
    var pic = vid ? '<video src="/media/' + m.file + '" controls autoplay playsinline aria-label="' + esc(m.name) + '"></video>' : '<img src="/media/' + m.file + '" alt="' + esc(m.name) + '">';
    wrap.innerHTML = '<div class="box wide"><h2 class="red">' + (many ? '<span class="pvn">Clip ' + (at + 1) + ' of ' + list.length + '</span>' : '') + esc(m.name) + '</h2><div class="evprev">' + pic + '</div>' +
      '<p class="muted" style="margin:0;font-size:13px">' + (vid ? 'Video' + (m.duration ? ' · TRT ' + esc(trt(m.duration)) : '') : 'Still image · shows for ' + it.d + (it.d == 1 ? ' second' : ' seconds')) + (m.width ? ' · ' + m.width + ' × ' + m.height : '') + '</p>' +
      '<div class="evbtns">' + (many ? '<button type="button" class="b plain" id="pvBack"' + (at === 0 ? ' disabled' : '') + '>' + I.left + 'PREVIOUS</button><button type="button" class="b plain" id="pvNext"' + (at === list.length - 1 ? ' disabled' : '') + '>NEXT' + I.right + '</button>' : '') + '<button type="button" class="b plain" id="pvOk">OK</button></div></div>';
    $('#pvOk', wrap).onclick = close;
    if (many) { $('#pvBack', wrap).onclick = function () { go(at - 1); }; $('#pvNext', wrap).onclick = function () { go(at + 1); }; }
    if (many && at < list.length - 1) { if (vid) $('video', wrap).onended = function () { go(at + 1); }; else timer = setTimeout(function () { go(at + 1); }, it.d * 1000); }
    $('#pvOk', wrap).focus();
  }
  function go(n) { if (n >= 0 && n < list.length) { at = n; show(); } }
  function close() { clearTimeout(timer); wrap.remove(); document.removeEventListener('keydown', esc1, true); if (back && document.body.contains(back)) back.focus(); }
  function esc1(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
  wrap.onclick = function (e) { if (e.target === wrap) close(); };
  document.addEventListener('keydown', esc1, true);
  document.body.appendChild(wrap); show();
}

var mediaFolder = null, mediaSearch = '', mediaSel = {}, mediaHomePicked = false;
var libScrollKeep = { key: null, top: 0 };
function mediaPage() {
  if (!mediaFolder || !S.folders.some(function (f) { return f.id === mediaFolder; })) mediaFolder = homeId();
  var oldBox = $('#libScroll'), viewKey = mediaFolder + '|' + mediaSearch;
  if (oldBox && libScrollKeep.key === viewKey) libScrollKeep.top = oldBox.scrollTop; else libScrollKeep = { key: viewKey, top: 0 };
  var q = mediaSearch.toLowerCase();
  var atHome = mediaFolder === homeId() && !(mediaHomePicked && S.media.some(function (m) { return m.folder === homeId(); }));
  var list = S.media.filter(function (m) { return (q ? true : (!atHome && m.folder === mediaFolder)) && (!q || (m.name + ' ' + m.type + ' ' + folderName(m.folder)).toLowerCase().indexOf(q) >= 0); });
  var folders = orderedFolders().map(function (f) {
    var home = f.id === homeId();
    return '<div class="fdw"><button type="button" class="fd' + (!q && mediaFolder === f.id ? ' sel' : '') + '" data-folder="' + f.id + '">' + I.folder + '<span class="fdn">' + esc(f.name) + '</span></button>' +
      (home ? '' : '<button type="button" class="fdren" data-ren="' + f.id + '" aria-label="Rename folder ' + esc(f.name) + '" title="Rename folder">' + I.pencil + '</button>') + '</div>';
  }).join('');
  var rows = list.map(function (m) {
    var isVid = m.type.indexOf('video') === 0;
    var pic = isVid ? '<video class="pic" src="/media/' + m.file + '#t=0.5" muted preload="metadata" aria-label="' + esc(m.name) + '"></video>' : '<img class="pic" src="/media/' + m.file + '" alt="' + esc(m.name) + '" loading="lazy">';
    var ty = m.type.split('/')[1].toUpperCase().replace('QUICKTIME', 'MOV');
    var picked = !!mediaSel[m.id];
    return '<div class="lcard' + (picked ? ' sel' : '') + '"><div class="pw">' + pic + '<label class="pick" title="Select for deleting"><input type="checkbox" data-pick="' + m.id + '"' + (picked ? ' checked' : '') + ' aria-label="Select ' + esc(m.name) + '"></label>' + '<span class="bd ty' + (isVid ? ' v' : '') + '">' + esc(ty) + (isVid ? ' VIDEO' : ' IMAGE') + '</span>' +
      (isVid ? '<span class="bd trt" data-trt aria-label="Running time">--:--</span>' : '') + '</div>' +
      '<div class="info"><label class="inbox" title="Click to rename"><input data-name="' + m.id + '" value="' + esc(m.name) + '" maxlength="160" aria-label="Clip name">' + I.pencil + '</label>' +
      '<span>Resolution: ' + (m.width ? m.width + ' × ' + m.height : '–') + '</span>' +
      '<span>File size: ' + fileSize(m.size) + '</span>' +
      '<div class="row" style="gap:8px;justify-content:space-between;flex-wrap:nowrap"><label class="row" style="gap:6px;color:#4b5563;flex-wrap:nowrap;flex:1;min-width:0" title="Folder"><svg width="18" height="14" viewBox="0 0 64 50" aria-hidden="true" style="flex:none"><path d="M4 6a3 3 0 0 1 3-3h17l6 6h27a3 3 0 0 1 3 3v32a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" fill="#d99a2b"/><path d="M2 18a3 3 0 0 1 3-3h54a3 3 0 0 1 3 3l-2 26a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" fill="#f5c04e"/></svg><select class="fsel" data-move="' + m.id + '" aria-label="Folder for ' + esc(m.name) + '">' + orderedFolders().map(function (f) { return '<option value="' + f.id + '"' + (f.id === m.folder ? ' selected' : '') + '>' + esc(f.name) + '</option>'; }).join('') + '</select></label><button type="button" class="b sm danger" data-del="' + m.id + '">' + I.x + 'Delete</button></div></div></div>';
  }).join('');
  app.innerHTML = page('Media Library', '',
    '<section class="card"><div class="row mtools" style="margin-bottom:16px"><label class="b" style="position:relative">' + I.upload + 'ADD A MEDIA FILE<input type="file" id="file" multiple accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/quicktime,video/webm" style="position:absolute;inset:0;opacity:0;cursor:pointer"></label>' +
    '<button type="button" class="b plain" id="nf">+ NEW FOLDER</button>' + (mediaFolder !== homeId() ? '<button type="button" class="b plain" id="df">DELETE THIS FOLDER</button>' : '') + '</div>' +
    '<div id="prog" style="display:none;margin-bottom:12px"><div class="muted" id="progText"></div><div class="progress"><div id="progBar"></div></div></div>' +
    '<div class="folders" style="padding-bottom:16px;border-bottom:2px dotted #9ca3af;margin-bottom:16px">' + folders + '</div>' +
    '<div class="searchrow"><input type="search" id="search" placeholder="Search all folders by name, type or folder" value="' + esc(mediaSearch) + '" aria-label="Search media">' +
    (rows ? '<div class="selbar"><label class="row" style="gap:6px;font-weight:700;flex-wrap:nowrap"><input type="checkbox" id="pickAll"> Select all shown</label><span class="muted" id="selCount"></span><button type="button" class="b plain sm" id="clrSel">CLEAR</button><button type="button" class="b danger sm" id="delSel">' + I.x + '<span id="delSelTxt">DELETE SELECTED</span></button></div>' : '') + '</div>' +
    (rows ? '<div class="libscroll" id="libScroll" tabindex="0" aria-label="Clips in this folder"><div class="lib">' + rows + '</div></div>' : (q ? '<p class="muted" style="padding:24px;text-align:center">No clips match your search.</p>' : atHome ? '<div class="homehint">' + I.folder + '<div><b>Choose a folder above to see its clips.</b><br><span class="muted">' + (S.folders.length > 1 ? 'Or search to find any clip in any folder.' : 'Press + NEW FOLDER to make your first folder, then ADD A MEDIA FILE.') + (function () { var n = S.media.filter(function (m) { return m.folder === homeId(); }).length; return n ? ' ' + n + (n === 1 ? ' clip is' : ' clips are') + ' kept in Home. Click the Home folder to see ' + (n === 1 ? 'it' : 'them') + '.' : ''; })() + '</span></div></div>' : '<p class="muted" style="padding:24px;text-align:center">No media in this folder yet. Press ADD A MEDIA FILE to upload images or videos.</p>')) +
    '<p class="muted" style="margin-bottom:0">' + (q ? list.length + ' of ' + S.media.length + ' files match, across all folders' : atHome ? S.media.length + (S.media.length === 1 ? ' file' : ' files') + ' in the whole library' : list.length + (list.length === 1 ? ' file' : ' files') + ' in ' + esc(folderName(mediaFolder)) + ' · ' + S.media.length + ' in the whole library') + '</p></section>');
  Object.keys(mediaSel).forEach(function (k) { if (!media(k)) delete mediaSel[k]; });
  function updateSel() {
    var ids = Object.keys(mediaSel), shown = list.map(function (m) { return m.id; });
    var shownPicked = shown.filter(function (k) { return mediaSel[k]; }).length;
    var all = $('#pickAll'); if (!all) return;
    all.checked = shown.length > 0 && shownPicked === shown.length; all.indeterminate = shownPicked > 0 && shownPicked < shown.length;
    $('#selCount').textContent = ids.length ? ids.length + ' selected' + (ids.length > shownPicked ? ' (' + (ids.length - shownPicked) + ' not shown)' : '') : 'None selected';
    $('#delSel').disabled = !ids.length; $('#clrSel').disabled = !ids.length;
    $('#delSelTxt').textContent = ids.length ? 'DELETE ' + ids.length + (ids.length === 1 ? ' CLIP' : ' CLIPS') : 'DELETE SELECTED';
    $$('[data-pick]').forEach(function (c) { c.checked = !!mediaSel[c.dataset.pick]; c.closest('.lcard').classList.toggle('sel', c.checked); });
  }
  $$('[data-pick]').forEach(function (c) { c.onchange = function () { if (c.checked) mediaSel[c.dataset.pick] = true; else delete mediaSel[c.dataset.pick]; updateSel(); }; });
  if ($('#pickAll')) {
    $('#pickAll').onchange = function () { var on = this.checked; list.forEach(function (m) { if (on) mediaSel[m.id] = true; else delete mediaSel[m.id]; }); updateSel(); };
    $('#clrSel').onclick = function () { mediaSel = {}; updateSel(); };
    $('#delSel').onclick = function () {
      var ids = Object.keys(mediaSel); if (!ids.length) return;
      var names = ids.slice(0, 8).map(function (k) { return '• ' + media(k).name; }).join('\n') + (ids.length > 8 ? '\n…and ' + (ids.length - 8) + ' more' : '');
      if (!confirm('Delete ' + ids.length + (ids.length === 1 ? ' clip' : ' clips') + '?\n\n' + names + '\n\nThey will also be removed ' + cfg.usedIn + '. This can’t be undone.')) return;
      var done = 0, failed = 0, btn = $('#delSel'); btn.disabled = true;
      (function next() {
        if (!ids.length) { mediaSel = {}; toast(done + (done === 1 ? ' clip' : ' clips') + ' deleted' + (failed ? ', ' + failed + ' could not be deleted' : ''), !!failed); refresh(); return; }
        var k = ids.shift(); $('#delSelTxt').textContent = 'DELETING… ' + (done + failed + 1);
        api('DELETE', '/api/media/' + k).then(function () { done++; }, function () { failed++; }).then(next);
      })();
    };
    updateSel();
  }
  $$('.lcard').forEach(function (c) {
    var v = $('video.pic', c), t = $('[data-trt]', c), nm = $('[data-name]', c), m = nm && media(nm.dataset.name);
    if (!v || !t || !m) return;
    if (m.duration) t.textContent = trt(m.duration);
    learnDuration(m, v, function (d) { t.textContent = trt(d); });
  });
  $$('[data-folder]').forEach(function (b) { b.onclick = function () { mediaFolder = b.dataset.folder || homeId(); mediaHomePicked = mediaFolder === homeId(); mediaSearch = ''; mediaPage(); }; });
  var lbox = $('#libScroll'); if (lbox) lbox.scrollTop = libScrollKeep.top;
  function renameFolder(fid) {
    var wrap = $('[data-ren="' + fid + '"]').closest('.fdw'), f = S.folders.find(function (x) { return x.id === fid; });
    wrap.innerHTML = '<form class="fdedit">' + I.folder + '<input type="text" maxlength="60" value="' + esc(f.name) + '" aria-label="New name for folder ' + esc(f.name) + '"><span class="muted" style="font-size:11px">Enter to save · Esc to cancel</span></form>';
    var form = $('form', wrap), inp = $('input', form), done = false;
    inp.focus(); inp.select();
    function finish(saveIt) {
      if (done) return; done = true;
      var v = inp.value.trim();
      if (!saveIt || !v || v === f.name) { mediaPage(); return; }
      api('PATCH', '/api/folders/' + fid, { name: v }).then(function () { toast('Folder renamed to "' + v + '"'); return refresh(); }).catch(function (e) { fail(e); mediaPage(); });
    }
    form.onsubmit = function (e) { e.preventDefault(); finish(true); };
    inp.onkeydown = function (e) { if (e.key === 'Escape') { e.preventDefault(); finish(false); } };
    inp.onblur = function () { finish(true); };
  }
  $$('[data-ren]').forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); renameFolder(b.dataset.ren); }; });
  $$('.fd[data-folder]').forEach(function (b) { if ($('[data-ren="' + b.dataset.folder + '"]')) b.ondblclick = function () { renameFolder(b.dataset.folder); }; });
  $$('.lcard .pw').forEach(function (pw) {
    var id = $('[data-pick]', pw).dataset.pick;
    pw.draggable = true; pw.title = 'Drag onto a folder to move it';
    pw.ondragstart = function (e) {
      var ids = mediaSel[id] ? Object.keys(mediaSel) : [id];
      e.dataTransfer.setData('application/x-vmg-media', ids.join(','));
      e.dataTransfer.effectAllowed = 'move';
      // a small picture under the pointer instead of the full-size thumbnail
      var chip = document.createElement('div'); chip.className = 'dragchip';
      var src = $('img.pic', pw), vid = $('video.pic', pw), mini;
      if (src) { mini = document.createElement('img'); mini.src = src.currentSrc || src.src; }
      else { mini = document.createElement('canvas'); mini.width = 64; mini.height = 40; try { mini.getContext('2d').drawImage(vid, 0, 0, 64, 40); } catch (err) {} }
      mini.className = 'mini'; chip.appendChild(mini);
      var label = document.createElement('span'); label.textContent = ids.length === 1 ? (media(id) ? media(id).name : '1 clip') : ids.length + ' clips'; chip.appendChild(label);
      document.body.appendChild(chip);
      try { e.dataTransfer.setDragImage(chip, 20, 20); } catch (err) {}
      setTimeout(function () { chip.remove(); }, 0);
      document.body.classList.add('dragging-media');
      $$('.lcard').forEach(function (c) { if (ids.indexOf($('[data-pick]', c).dataset.pick) >= 0) c.classList.add('moving'); });
    };
    pw.ondragend = function () { $$('.fd.drop').forEach(function (x) { x.classList.remove('drop'); }); document.body.classList.remove('dragging-media'); $$('.lcard.moving').forEach(function (c) { c.classList.remove('moving'); }); };
  });
  folderDrops(function () { mediaSel = {}; refresh(); });
  $('#search').oninput = function () { mediaSearch = this.value; var pos = this.selectionStart; mediaPage(); var s = $('#search'); s.focus(); s.setSelectionRange(pos, pos); };
  $('#nf').onclick = function () {
    modal('<h2>New folder</h2><label class="f">Folder name<input name="n" required maxlength="60"></label><div class="row"><button class="b" type="submit">CREATE</button><button class="b plain" data-close>CANCEL</button></div>',
      function (f, close) { return api('POST', '/api/folders', { name: f.n.value }).then(function (fo) { close(); mediaFolder = fo.id; toast('Folder created'); return refresh(); }); });
  };
  if ($('#df')) $('#df').onclick = function () { if (!confirm('Delete the folder "' + folderName(mediaFolder) + '"?')) return; api('DELETE', '/api/folders/' + mediaFolder).then(function () { mediaFolder = homeId(); toast('Folder deleted'); return refresh(); }).catch(fail); };
  $('#file').onchange = function () { var files = Array.prototype.slice.call(this.files); this.value = ''; if (files.length) chooseUploadFolder(files); };
  $$('[data-del]').forEach(function (b) {
    b.onclick = function () { var m = media(b.dataset.del); if (!confirm('Delete "' + m.name + '"? It will also be removed ' + cfg.usedIn + '. This can’t be undone.')) return; api('DELETE', '/api/media/' + m.id).then(function () { toast('Deleted'); return refresh(); }).catch(fail); };
  });
  $$('[data-name]').forEach(function (i) {
    var m = media(i.dataset.name);
    function done() {
      var v = i.value.trim();
      if (!v) { i.value = m.name; return; }
      if (v === m.name) return;
      api('PATCH', '/api/media/' + m.id, { name: v }).then(function () { m.name = v; toast('Renamed to "' + v + '"'); }).catch(function (e) { i.value = m.name; fail(e); });
    }
    i.onchange = done;
    i.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); i.blur(); } if (e.key === 'Escape') { i.value = m.name; i.blur(); } };
  });
  $$('[data-move]').forEach(function (sel) {
    sel.onchange = function () { api('PATCH', '/api/media/' + sel.dataset.move, { folder: sel.value }).then(function () { toast('Moved to ' + folderName(sel.value)); return refresh(); }).catch(fail); };
  });
}

function measure(file) {
  return new Promise(function (resolve) {
    var url = URL.createObjectURL(file);
    var done = function (w, h, d) { URL.revokeObjectURL(url); resolve({ w: w || 0, h: h || 0, d: d || 0 }); };
    if (file.type.indexOf('video') === 0) { var v = document.createElement('video'); v.preload = 'metadata'; v.onloadedmetadata = function () { done(v.videoWidth, v.videoHeight, isFinite(v.duration) ? v.duration : 0); }; v.onerror = function () { done(); }; v.src = url; }
    else { var i = new Image(); i.onload = function () { done(i.naturalWidth, i.naturalHeight); }; i.onerror = function () { done(); }; i.src = url; }
  });
}
function chooseUploadFolder(files) {
  var choices = orderedFolders();
  var start = choices.some(function (f) { return f.id === mediaFolder; }) ? mediaFolder : homeId();
  var names = files.slice(0, 6).map(function (f) { return '<li>' + esc(f.name) + '</li>'; }).join('') + (files.length > 6 ? '<li class="muted">and ' + (files.length - 6) + ' more</li>' : '');
  var opts = choices.map(function (f) { return '<option value="' + f.id + '"' + (f.id === start ? ' selected' : '') + '>' + esc(f.name) + '</option>'; }).join('') + '<option value="__new"' + (start === '__new' ? ' selected' : '') + '>+ New folder…</option>';
  var mdl = modal('<h2>Upload ' + files.length + (files.length === 1 ? ' file' : ' files') + '</h2><ul class="upl">' + names + '</ul>' +
    '<label class="f">Put ' + (files.length === 1 ? 'it' : 'them') + ' in this folder<select name="fo">' + opts + '</select></label>' +
    '<label class="f" id="nfWrap" style="display:' + (start === '__new' ? '' : 'none') + '">New folder name<input type="text" name="nf" maxlength="60" placeholder="e.g. Holiday 2026"></label>' +
    '<p id="upErr" style="color:#991b1b;font-weight:700;margin:0"></p>' +
    '<div class="row"><button class="b" type="submit">' + I.upload + 'UPLOAD</button><button class="b plain" data-close>CANCEL</button></div>',
    function (f, close) {
      if (f.fo.value !== '__new') { close(); uploadFiles(files, f.fo.value); return; }
      var name = f.nf.value.trim();
      if (!name) { $('#upErr').textContent = 'Type a name for the new folder.'; f.nf.focus(); return; }
      return api('POST', '/api/folders', { name: name }).then(function (fo) { close(); S.folders.push(fo); mediaFolder = fo.id; uploadFiles(files, fo.id); });
    });
  var sel = mdl.form.fo, wrap = $('#nfWrap');
  sel.onchange = function () { var isNew = sel.value === '__new'; wrap.style.display = isNew ? '' : 'none'; $('#upErr').textContent = ''; if (isNew) mdl.form.nf.focus(); };
  mdl.form.nf.oninput = function () { $('#upErr').textContent = ''; };
}
function uploadFiles(files, folderId) {
  if (!files.length) return;
  var folder = folderId;
  var n = 0;
  $('#prog').style.display = 'block';
  function nextFile() {
    if (n >= files.length) { $('#prog').style.display = 'none'; mediaFolder = folder; mediaSearch = ''; if (folder === homeId()) mediaHomePicked = true; toast(files.length + (files.length === 1 ? ' file' : ' files') + ' uploaded to ' + folderName(folder)); refresh(); return; }
    var file = files[n];
    $('#progText').textContent = 'Uploading ' + (n + 1) + ' of ' + files.length + ': ' + file.name;
    measure(file).then(function (dim) {
      var xhr = new XMLHttpRequest();
      var name = file.name.replace(/\.[^.]+$/, '');
      xhr.open('POST', '/api/media?name=' + encodeURIComponent(name) + '&folder=' + encodeURIComponent(folder) + '&w=' + dim.w + '&h=' + dim.h + '&d=' + dim.d.toFixed(1));
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
      xhr.upload.onprogress = function (e) { if (e.lengthComputable) $('#progBar').style.width = Math.round(e.loaded / e.total * 100) + '%'; };
      xhr.onload = function () {
        if (xhr.status !== 200) { var msg = 'Upload failed'; try { msg = JSON.parse(xhr.responseText).error || msg; } catch (e) {} toast(file.name + ': ' + msg, true); }
        n++; $('#progBar').style.width = '0'; nextFile();
      };
      xhr.onerror = function () { toast(file.name + ': upload failed', true); n++; nextFile(); };
      xhr.send(file);
    });
  }
  nextFile();
}

K.media = media;
K.mediaLib = { config: function (o) { Object.assign(cfg, o); }, folderName: folderName, fileSize: fileSize, trt: trt, learnDuration: learnDuration, folderDrops: folderDrops,
  homeId: homeId, orderedFolders: orderedFolders, thumb: thumb, previewClip: previewClip };
K.nav({ id: 'media', label: 'Media Library', href: '#/media', icon: I.media, group: 'CONTENT MANAGEMENT', order: 20 });
K.route('media', function () { mediaPage(); });
})();
