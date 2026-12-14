// VMG Scheduler, browser side: signs, the dashboard, playlists and each sign's playlist page.
// Everything else (sign-in, users, appearance, media library, calendar) comes from the kit/ modules.
(function () {
'use strict';
var K = window.Kit, S = K.S, I = K.I, esc = K.esc, $ = K.$, $$ = K.$$, api = K.api, toast = K.toast, fail = K.fail,
    modal = K.modal, page = K.page, app = K.app, refresh = K.refresh, load = K.load;
var isAdmin = K.isAdmin, ago = K.ago, media = K.media, ML = K.mediaLib;
var trt = ML.trt, learnDuration = ML.learnDuration, folderDrops = ML.folderDrops, homeId = ML.homeId, orderedFolders = ML.orderedFolders, thumb = ML.thumb;
Object.assign(I, {
  cal: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16M9 15l2 2 4-4"/></svg>',
  screen: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
  sync: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4"/></svg>',
  move: '<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 12V1.5M10.2 3.3L12 1.5l1.8 1.8M12 12v10.5M10.2 20.7l1.8 1.8 1.8-1.8M12 12H1.5M3.3 10.2L1.5 12l1.8 1.8M12 12h10.5M20.7 10.2l1.8 1.8-1.8 1.8"/><path d="M12 12l7.4-7.4M17 4.6h2.4V7M12 12L4.6 4.6M7 4.6H4.6V7M12 12l7.4 7.4M19.4 17v2.4H17M12 12l-7.4 7.4M4.6 17v2.4H7"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
});
function sign(id) { return S.signs.find(function (s) { return s.id === id; }); }

// ---------- pages ----------
var editing = null; // sign id being renamed on the dashboard

function dashboard() {
  var tiles = S.signs.map(function (s) {
    var ed = editing === s.id;
    return '<div class="tilewrap"><a class="tile" href="#/sign/' + s.id + '">' + I.screen.replace('width="18" height="18"', 'width="30" height="30"') +
      '<span class="nm">' + esc(s.name) + '</span><span class="sz">' + s.width + ' × ' + s.height + '</span>' +
      '<span class="or">' + (s.orientation === 'Vertical' ? '<i style="width:10px;height:16px"></i>VERTICAL' : '<i style="width:16px;height:10px"></i>LANDSCAPE') + '</span>' +
      '<span class="st"><span class="dot' + (s.online ? ' on' : '') + '"></span>' + (s.online ? 'Online' : 'Offline') + '</span><span class="op">OPEN ›</span></a>' +
      '<button type="button" class="rn" data-rename="' + s.id + '" aria-label="Rename ' + esc(s.name) + '" title="Rename sign">' + I.pencil + '</button>' +
      (ed ? '<form class="ed" data-save="' + s.id + '"><label>SIGN NAME<input name="n" maxlength="24" value="' + esc(s.name) + '"></label><div class="row"><button type="submit" style="background:var(--acc);color:#fff">SAVE</button><button type="button" data-cancel style="background:#fff;color:var(--btn)">CANCEL</button></div></form>' : '') +
      '</div>';
  }).join('');

  app.innerHTML = page('Dashboard', '', '<div class="dash"><div class="tiles">' + (tiles || '<p class="muted">No signs yet. Press New Sign to add one.</p>') + '</div></div>');
  if ($('#newSign')) $('#newSign').onclick = function () {
    var n = S.signs.length + 1, suggest = 'SIGN ' + String(n).padStart(2, '0');
    while (S.signs.some(function (x) { return x.name === suggest; })) { n++; suggest = 'SIGN ' + String(n).padStart(2, '0'); }
    var m = modal('<h2>New sign</h2><label class="f">Sign name<input type="text" name="n" maxlength="24" required value="' + suggest + '" style="text-transform:uppercase"></label>' +
      '<label class="f">Orientation<select name="o"><option>Landscape</option><option>Vertical</option></select></label>' +
      '<p class="muted" style="margin:0">It starts at 1920 × 1080 (or 1080 × 1920 vertical). You can change the size on its playlist page.</p>' +
      '<div class="row"><button class="b" type="submit">' + I.plus + 'CREATE SIGN</button><button class="b plain" data-close>CANCEL</button></div>',
      function (f, close) {
        var v = f.o.value === 'Vertical';
        return api('POST', '/api/signs', { name: f.n.value }).then(function (sg) {
          return api('PATCH', '/api/signs/' + sg.id, { orientation: f.o.value, width: v ? 1080 : 1920, height: v ? 1920 : 1080 }).then(function () { close(); toast(sg.name + ' created'); return refresh(); });
        });
      });
    m.form.n.select();
  };
  $$('[data-rename]').forEach(function (b) { b.onclick = function () { editing = b.dataset.rename; dashboard(); var i = $('.ed input'); if (i) { i.focus(); i.select(); } }; });
  $$('[data-cancel]').forEach(function (b) { b.onclick = function () { editing = null; dashboard(); }; });
  $$('[data-save]').forEach(function (f) {
    f.onsubmit = function (e) {
      e.preventDefault();
      api('PATCH', '/api/signs/' + f.dataset.save, { name: f.n.value }).then(function () { editing = null; toast('Sign renamed'); return refresh(); }).catch(fail);
    };
  });
}

function playlists() {
  var rows = S.signs.map(function (s) {
    var v = s.orientation === 'Vertical';
    return '<tr><td class="c"><a class="b sq" href="#/sign/' + s.id + '" aria-label="Edit ' + esc(s.name) + '" title="Edit playlist">' + I.pencil + '</a></td>' +
      '<td class="c"><a class="b sq" href="#/calendar/' + s.id + '" aria-label="Schedule ' + esc(s.name) + '" title="Open calendar">' + I.cal + '</a></td>' +
      '<td><b>' + esc(s.name) + '</b><br><span class="muted" style="font-size:12px"><span class="dot' + (s.online ? ' on' : '') + '"></span> ' + (s.online ? 'Online' : 'Offline') + '</span></td>' +
      '<td><a class="b sq" href="/player/' + s.token + '" target="_blank" rel="noopener" aria-label="Preview ' + esc(s.name) + '" title="Preview sign">' + I.screen + '</a></td>' +
      '<td><div class="row" style="flex-wrap:nowrap"><span class="ortext">' + (v ? 'Vertical' : 'Landscape') + '</span><span class="scr ' + (v ? 'v' : 'h') + '" role="img" aria-label="' + (v ? 'Vertical' : 'Landscape') + ' screen"></span></div></td>' +
      '<td>' + esc(ago(s.created)) + '</td></tr>';
  }).join('');
  app.innerHTML = page('Playlists', '', '<section class="card"><div class="row" style="margin-bottom:14px"><button type="button" class="b big" id="sync">' + I.sync + 'SYNCH NOW</button><span class="muted">Tells every sign to load its latest content right away.</span></div>' +
    '<div class="tbl"><table><thead><tr><th class="c" style="width:64px">Edit</th><th class="c" style="width:76px">Schedule</th><th>Name</th><th>Preview</th><th style="width:210px">Orientation</th><th>Created</th></tr></thead><tbody>' + rows + '</tbody></table></div></section>');
  $('#sync').onclick = function () { api('POST', '/api/sync').then(function () { toast('Synch sent: signs update within ' + (S.playerPoll || 10) + ' seconds'); }).catch(fail); };
}

var explorerFolder = null;
var boxScroll = { id: null, q: 0, m: 0, page: 0 };
var explorerSel = {}, explorerSelSign = null, scrollQueueTo = null, explorerHomePicked = false;
function editor(id) {
  var s = sign(id);
  var oq = $('#queue'), om = $('#mscroll');
  if (oq && om && boxScroll.id === id) { boxScroll.q = oq.scrollTop; boxScroll.m = om.scrollTop; boxScroll.page = window.scrollY; }
  else if (boxScroll.id !== id) { boxScroll = { id: id, q: 0, m: 0, page: 0 }; }
  if (!s) { location.hash = '#/playlists'; return; }
  var items = s.playlist.map(function (i) { return Object.assign({}, i, { paused: false }); });
  function clipSecs(i) { var m = media(i.mediaId); if (!m) return 0; return m.type.indexOf('video') === 0 ? (m.duration || null) : i.duration; }
  function totalText() {
    var t = 0, unknown = false;
    items.forEach(function (i) { var x = clipSecs(i); if (x === null) unknown = true; else t += x; });
    t = Math.round(t);
    return String(Math.floor(t / 3600)).padStart(2, '0') + ':' + String(Math.floor(t % 3600 / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0') + (unknown ? '…' : '');
  }
  var runtime = totalText();
  var q = items.map(function (it, n) {
    var m = media(it.mediaId);
    var isVid = m && m.type.indexOf('video') === 0;
    return '<div class="qitem"><div class="qposw"><span class="qlbl">QUEUE<br>POSITION</span><span class="qpos" title="Position ' + (n + 1) + ' of ' + items.length + '" aria-label="Queue position ' + (n + 1) + ' of ' + items.length + '">' + (n + 1) + '</span></div>' + '<span class="qpw">' + thumb(m, 'qthumb') + '<span class="qtrt" data-qtrt="' + n + '" title="Running time">' + (isVid ? (m.duration ? trt(m.duration) : '--:--') : trt(it.duration)) + '</span></span>' + '<span class="nm" title="' + esc(m ? m.name : '') + '">' + esc(m ? m.name : 'Missing') + '</span>' +
      '<div class="qposw"><span class="qlbl">MOVE<br>CLIP</span><button type="button" class="qdrag" data-q="' + n + '" aria-label="Move ' + esc(m ? m.name : 'clip') + ', queue position ' + (n + 1) + '. Drag it, or use the arrow keys." title="Drag to move. Arrow keys also work.">' + I.move + '</button></div>' +
      '<div class="qstack">' + (isVid ? '<span class="muted" style="font-size:11px;font-weight:700;line-height:1.15;text-align:center">plays<br>to end</span>' : '<label class="row" style="gap:4px;font-size:11px;flex-wrap:nowrap"><input type="number" min="1" max="3600" value="' + it.duration + '" data-dur="' + n + '" aria-label="Seconds on screen">sec</label>') +
      '<button type="button" class="b sm danger" data-remove="' + n + '">' + I.x + 'Remove</button></div></div>';
  }).join('');
  if (explorerSelSign !== id) { explorerSel = {}; explorerSelSign = id; }
  Object.keys(explorerSel).forEach(function (k) { if (!media(k)) delete explorerSel[k]; });
  if (!explorerFolder || !S.folders.some(function (f) { return f.id === explorerFolder; })) explorerFolder = homeId();
  var atHome = explorerFolder === homeId() && !(explorerHomePicked && S.media.some(function (m) { return m.folder === homeId(); }));
  var lib = atHome ? [] : S.media.filter(function (m) { return m.folder === explorerFolder; });
  var folders = orderedFolders().map(function (f) { return '<button type="button" class="fd' + (explorerFolder === f.id ? ' sel' : '') + '" data-folder="' + f.id + '">' + I.folder + esc(f.name) + '</button>'; }).join('');
  var cards = lib.map(function (m) {
    var on = !!explorerSel[m.id];
    return '<div class="mcard' + (on ? ' sel' : '') + '" draggable="true" data-drag="' + m.id + '"><div class="mpw">' + (m.type.indexOf('video') === 0 ? '<video class="vid" src="/media/' + m.file + '#t=0.5" muted preload="metadata"></video>' : '<img src="/media/' + m.file + '" alt="" loading="lazy">') +
      '<label class="pick" title="Select to add several at once"><input type="checkbox" data-xpick="' + m.id + '"' + (on ? ' checked' : '') + ' aria-label="Select ' + esc(m.name) + '"></label></div>' +
      '<div class="meta"><span title="' + esc(m.name) + '">' + esc(m.name) + '</span><button type="button" class="b sm" data-add="' + m.id + '">+ Add</button></div></div>';
  }).join('');
  var addr = (S.addresses && S.addresses[0] ? S.addresses[0] : location.origin) + '/player/' + s.token;
  app.innerHTML = page(s.name + ' Playlist', '<span class="badge" title="Total running time of the queue">TRT <b id="trtTop">' + runtime + '</b></span>',
    '<section class="card"><div class="row" style="align-items:flex-start;gap:16px;margin-bottom:18px;padding-bottom:18px;border-bottom:2px solid var(--btn)"><div><h2 style="font-size:24px;font-weight:800;color:var(--title)">Playlist Dimensions</h2>' +
    '<div class="row" style="align-items:flex-end;gap:16px">' +
    '<label class="f">Width (px)<input type="number" min="1" id="w" value="' + s.width + '" style="width:110px"></label>' +
    '<label class="f">Height (px)<input type="number" min="1" id="h" value="' + s.height + '" style="width:110px"></label>' +
    '<button type="button" class="b" id="dims">SAVE SIZE</button>' +
    '<div class="f" style="margin-left:12px">Orientation<div class="row" role="group" aria-label="Sign orientation" style="gap:10px">' +
    '<button type="button" class="b tg' + (s.orientation === 'Vertical' ? ' plain' : '') + '" data-or="Landscape" aria-pressed="' + !(s.orientation === 'Vertical') + '"><i style="width:24px;height:15px"></i>LANDSCAPE</button>' +
    '<button type="button" class="b tg' + (s.orientation === 'Vertical' ? '' : ' plain') + '" data-or="Vertical" aria-pressed="' + (s.orientation === 'Vertical') + '"><i style="width:15px;height:24px"></i>VERTICAL</button>' +
    '</div></div></div></div><span class="spacer"></span>' +
    '<div class="row" style="gap:12px">' + K.notes.button(s) + '<a class="b sq" href="#/calendar/' + s.id + '" aria-label="Open calendar" title="Open calendar">' + I.cal + '</a>' +
    '<a class="b sq" href="/player/' + s.token + '" target="_blank" rel="noopener" aria-label="Preview sign" title="Preview sign">' + I.screen + '</a></div></div>' +
    '<h2 class="red">Queued Media <span class="cnt">' + items.length + (items.length === 1 ? ' clip' : ' clips') + ' · TRT <span id="trtHead">' + runtime + '</span></span></h2><div class="queue" id="queue">' + (q || '<p class="muted" style="margin:18px;text-align:center">Drag media here, or press + Add below.</p>') + '</div></section>' +
    '<section class="card"><h2 class="red">Media Explorer <span class="cnt">' + lib.length + (lib.length === 1 ? ' clip' : ' clips') + '</span></h2><div class="folders sm" style="margin-bottom:12px">' + folders + '</div>' +
    (cards ? '<div class="selbar xsel"><label class="row" style="gap:6px;font-weight:700;flex-wrap:nowrap"><input type="checkbox" id="xAll"> Select all shown</label><span class="muted" id="xCount"></span><button type="button" class="b plain sm" id="xClr">CLEAR</button><button type="button" class="b sm" id="xAdd">' + I.plus + '<span id="xAddTxt">ADD TO QUEUE</span></button></div>' +
      '<div class="mscroll" id="mscroll" tabindex="0" aria-label="Media library clips"><div class="mgrid">' + cards + '</div></div>' : (atHome ? '<p class="muted">Choose a folder above to see its clips.</p>' : '<p class="muted">No media in this folder yet. <a href="#/media">Upload some in the Media Library.</a></p>')) + '</section>' +
    '<section class="card"><h2>Player address for this sign</h2><p class="muted" style="margin-top:0">Set the BrightSign to show this web address full-screen.</p><div class="urlbox"><code id="addr">' + esc(addr) + '</code><button type="button" class="b" id="copy">COPY</button></div></section>' +
    (isAdmin() ? '<section class="card danger-zone"><h2>Delete this sign</h2><p class="muted" style="margin-top:0">Removes ' + esc(s.name) + ', its playlist, its schedule and its notes. Its BrightSign player will stop showing content.</p><button type="button" class="b danger" id="delSign">' + I.x + 'DELETE ' + esc(s.name) + '</button></section>' : ''));


  function save(next) {
    api('PUT', '/api/signs/' + s.id + '/playlist', { items: next }).then(function () { return refresh(); }).then(function () { toast('Playlist saved'); }).catch(fail);
  }
  function addMedia(mid) { addMany([mid]); }
  function addMany(ids, at) {
    ids = ids.filter(function (k) { return media(k); }); if (!ids.length) return;
    var add = ids.map(function (k) { return { mediaId: k, duration: 8, paused: false }; }), next = items.slice();
    if (at === undefined || at > next.length) at = next.length;
    Array.prototype.splice.apply(next, [at, 0].concat(add));
    ids.forEach(function (k) { delete explorerSel[k]; });
    scrollQueueTo = at >= items.length ? 'end' : at; save(next);
    if (ids.length > 1) toast(ids.length + ' clips added to the queue');
  }
  function dragIds(e) { return (e.dataTransfer.getData('text/plain') || '').split(',').filter(function (k) { return media(k); }); }
  function xUpdate() {
    var shown = lib.map(function (m) { return m.id; }), ids = Object.keys(explorerSel), n = shown.filter(function (k) { return explorerSel[k]; }).length;
    var all = $('#xAll'); if (!all) return;
    all.checked = shown.length > 0 && n === shown.length; all.indeterminate = n > 0 && n < shown.length;
    $('#xCount').textContent = ids.length ? ids.length + ' selected' + (ids.length > n ? ' (' + (ids.length - n) + ' in other folders)' : '') : 'None selected';
    $('#xAdd').disabled = !ids.length; $('#xClr').disabled = !ids.length;
    $('#xAddTxt').textContent = ids.length ? 'ADD ' + ids.length + (ids.length === 1 ? ' CLIP' : ' CLIPS') + ' TO QUEUE' : 'ADD TO QUEUE';
    $$('[data-xpick]').forEach(function (c) { c.checked = !!explorerSel[c.dataset.xpick]; c.closest('.mcard').classList.toggle('sel', c.checked); });
  }
  $$('[data-xpick]').forEach(function (c) {
    c.onclick = function (e) { e.stopPropagation(); };
    c.onchange = function () { if (c.checked) explorerSel[c.dataset.xpick] = true; else delete explorerSel[c.dataset.xpick]; xUpdate(); };
  });
  if ($('#xAll')) {
    $('#xAll').onchange = function () { var on = this.checked; lib.forEach(function (m) { if (on) explorerSel[m.id] = true; else delete explorerSel[m.id]; }); xUpdate(); };
    $('#xClr').onclick = function () { explorerSel = {}; xUpdate(); };
    // add in the order the clips appear: this folder first, then any picked in other folders
    $('#xAdd').onclick = function () {
      var order = S.media.map(function (m) { return m.id; });
      var ids = Object.keys(explorerSel).sort(function (a, b) { var ia = lib.findIndex(function (m) { return m.id === a; }), ib = lib.findIndex(function (m) { return m.id === b; }); ia = ia < 0 ? 1e6 + order.indexOf(a) : ia; ib = ib < 0 ? 1e6 + order.indexOf(b) : ib; return ia - ib; });
      addMany(ids);
    };
    xUpdate();
  }
  $$('[data-add]').forEach(function (b) { b.onclick = function () { addMedia(b.dataset.add); }; });
  $$('[data-drag]').forEach(function (c) { c.ondragstart = function (e) {
    var ids = explorerSel[c.dataset.drag] ? lib.map(function (m) { return m.id; }).filter(function (k) { return explorerSel[k]; }).concat(Object.keys(explorerSel).filter(function (k) { return !lib.some(function (m) { return m.id === k; }); })) : [c.dataset.drag];
    e.dataTransfer.setData('text/plain', ids.join(',')); e.dataTransfer.setData('application/x-vmg-media', ids.join(',')); e.dataTransfer.effectAllowed = 'copyMove';
  }; });
  folderDrops(function () { refresh(); });
  var qz = $('#queue');
  $$('.qitem').forEach(function (row, n) {
    var it = items[n], m = it && media(it.mediaId), v = $('video.qthumb', row);
    if (!m || !v || m.duration) return;
    learnDuration(m, v, function (d) {
      $$('[data-qtrt]').forEach(function (b) { var i2 = items[+b.dataset.qtrt]; if (i2 && i2.mediaId === m.id) b.textContent = trt(d); });
      var t = totalText(); var a = $('#trtTop'), h = $('#trtHead'); if (a) a.textContent = t; if (h) h.textContent = t;
    });
  });
  qz.scrollTop = boxScroll.q;
  if (scrollQueueTo !== null) {
    var target = scrollQueueTo === 'end' ? qz.lastElementChild : $$('.qitem', qz)[scrollQueueTo];
    if (target) { var qr = qz.getBoundingClientRect(), tr = target.getBoundingClientRect(); if (tr.bottom > qr.bottom || tr.top < qr.top) qz.scrollTop += tr.top - qr.top - (qr.height - tr.height) / 2; target.classList.add('justadded'); }
    scrollQueueTo = null;
  }
  var ms = $('#mscroll'); if (ms) ms.scrollTop = boxScroll.m;
  if (boxScroll.page) window.scrollTo(0, boxScroll.page);
  function edgeScroll(box, e) { var r = box.getBoundingClientRect(), zone = 48; if (e.clientY < r.top + zone) box.scrollTop -= 14; else if (e.clientY > r.bottom - zone) box.scrollTop += 14; }
  qz.ondragover = function (e) { e.preventDefault(); qz.classList.add('over'); edgeScroll(qz, e); };
  if (ms) ms.ondragover = function (e) { edgeScroll(ms, e); };
  qz.ondragleave = function () { qz.classList.remove('over'); };
  qz.ondrop = function (e) { e.preventDefault(); qz.classList.remove('over'); var from = e.dataTransfer.getData('application/x-vmg-q'); if (from !== '') { moveTo(+from, items.length - 1); return; } addMany(dragIds(e)); };
  $$('[data-dur]').forEach(function (i) { i.onchange = function () { var next = items.slice(); next[+i.dataset.dur] = Object.assign({}, next[+i.dataset.dur], { duration: Math.max(1, +i.value || 8) }); save(next); }; });
  function moveTo(from, to) {
    to = Math.max(0, Math.min(items.length - 1, to));
    if (from === to) return;
    var next = items.slice(); var it = next.splice(from, 1)[0]; next.splice(to, 0, it);
    pendingFocus = to; save(next);
  }
  var cols = function () { return getComputedStyle(qz).gridTemplateColumns.split(' ').length || 1; };
  $$('.qdrag').forEach(function (h) {
    var n = +h.dataset.q, item = h.closest('.qitem');
    h.onmousedown = function () { item.draggable = true; };
    h.ontouchstart = function () { item.draggable = true; };
    item.ondragstart = function (e) { if (!item.draggable) return; e.dataTransfer.setData('application/x-vmg-q', String(n)); e.dataTransfer.effectAllowed = 'move'; item.classList.add('dragging'); };
    item.ondragend = function () { item.draggable = false; item.classList.remove('dragging'); $$('.qitem.target').forEach(function (x) { x.classList.remove('target'); }); };
    item.ondragover = function (e) { e.preventDefault(); $$('.qitem.target').forEach(function (x) { if (x !== item) x.classList.remove('target'); }); item.classList.add('target'); };
    item.ondrop = function (e) {
      e.preventDefault(); e.stopPropagation(); qz.classList.remove('over'); item.classList.remove('target');
      var from = e.dataTransfer.getData('application/x-vmg-q');
      if (from !== '') { moveTo(+from, n); return; }
      addMany(dragIds(e), n);
    };
    h.onkeydown = function (e) {
      var k = e.key, c = cols();
      var d = k === 'ArrowLeft' ? -1 : k === 'ArrowRight' ? 1 : k === 'ArrowUp' ? -c : k === 'ArrowDown' ? c : k === 'Home' ? -n : k === 'End' ? items.length : 0;
      if (!d) return; e.preventDefault(); moveTo(n, n + d);
    };
  });
  if (pendingFocus !== null) { var f = $('.qdrag[data-q="' + pendingFocus + '"]'); if (f) f.focus(); pendingFocus = null; }
    $$('[data-remove]').forEach(function (b) { b.onclick = function () { var next = items.slice(); next.splice(+b.dataset.remove, 1); save(next); }; });
  $$('[data-folder]').forEach(function (b) { b.onclick = function () { explorerFolder = b.dataset.folder || homeId(); explorerHomePicked = explorerFolder === homeId(); editor(id); }; });
  if ($('#delSign')) $('#delSign').onclick = function () {
    if (!confirm('Delete ' + s.name + '?\n\nIts playlist and schedule are removed too, and its BrightSign player will stop showing content. Your media files are not deleted.\n\nThis can’t be undone.')) return;
    api('DELETE', '/api/signs/' + s.id).then(function () { return load(); }).then(function () { toast(s.name + ' deleted'); location.hash = '#/dashboard'; }).catch(fail);
  };
  $('#notesBtn').onclick = function () { K.notes.open(s); };
  $('#copy').onclick = function () { var t = $('#addr').textContent; (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast('Address copied'); }, function () { toast('Select the address and copy it'); }); };
  $$('.tg[data-or]').forEach(function (b) {
    b.onclick = function () {
      var o = b.dataset.or; if (o === s.orientation) return;
      var big = Math.max(s.width, s.height), small = Math.min(s.width, s.height);
      var body = o === 'Vertical' ? { orientation: o, width: small, height: big } : { orientation: o, width: big, height: small };
      api('PATCH', '/api/signs/' + s.id, body).then(function () { toast(s.name + ' set to ' + o.toLowerCase()); return refresh(); }).catch(fail);
    };
  });
  $('#dims').onclick = function () { api('PATCH', '/api/signs/' + s.id, { width: +$('#w').value, height: +$('#h').value }).then(function () { toast('Size saved'); return refresh(); }).catch(fail); };
}

var pendingFocus = null;

// ---------- plug the pages into the kit ----------
K.nav({ id: 'dashboard', label: 'Dashboard', href: '#/dashboard', icon: I.home, order: 10, hideOn: ['dashboard'] });
K.nav({ id: 'playlists', label: 'Playlists', href: '#/playlists', icon: I.list, group: 'CONTENT MANAGEMENT', order: 30, sections: ['sign'] });
K.nav({ id: 'newSign', label: 'New Sign', icon: I.plus, button: true, admin: true, showOn: ['dashboard'], order: 70 });
K.route('dashboard', function () { dashboard(); });
K.route('playlists', function () { playlists(); });
K.route('sign', function (parts) { editor(parts[1]); });
K.route('locations', '#/dashboard'); K.route('location', '#/dashboard');
K.onRouteChange(function () { editing = null; });

K.calendar.config({
  word: 'sign', api: '/api/signs/', icon: I.screen,
  targets: function () { return S.signs; },
  live: function (s) { return (s.playlist || []).filter(function (i) { return !i.paused && media(i.mediaId); }).length; },
  liveHref: function (s) { return '#/sign/' + s.id; },
  heading: function (s) { return s.name + ' Schedule Interruption'; },
  notes: ['Double-click a day on the calendar to schedule a clip.', 'Scheduling a clip interrupts the sign\'s regular playback during its days and times.', 'Click an event on the calendar to preview, edit or delete it.'],
});
K.notes.config({ word: 'sign', api: '/api/signs/', targets: function () { return S.signs; } });
K.mediaLib.config({ usedIn: 'from every playlist and schedule' });
K.users.config({ note: 'Contributors manage media, playlists and schedules. Administrators can also add and delete signs, and manage users and Appearance.' });
K.appearance.config({
  resetText: 'Go back to the standard VMG colors and font?',
  previewHtml: '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px"><span class="tile" style="pointer-events:none"><span class="nm">SIGN 01</span><span class="op">OPEN ›</span></span><span class="tile" style="pointer-events:none"><span class="nm">SIGN 02</span><span class="op">OPEN ›</span></span></div>' +
    '<div style="margin-top:16px"><span class="b">' + I.sync + 'SYNCH NOW</span></div>',
});

// Keep sign online/offline status fresh on the dashboard and playlists.
setInterval(function () { var h = location.hash; if (S.me && (h === '' || h === '#/dashboard' || h === '#/playlists') && !document.querySelector('.ed, .modal, input:focus, select:focus')) refresh(); }, 30000);

K.start({
  name: 'VMG Scheduler', version: '2026-12-14.1', home: 'dashboard', homeLabel: 'Dashboard', logoTop: 'VETERAN', logoBottom: 'MEDIA GROUP',
  restartHtml: '<b>Restart needed:</b> VMG Scheduler was updated while it was running. Close the Terminal window running it, then double-click <b>Start VMG Scheduler.command</b> again.',
});
})();
