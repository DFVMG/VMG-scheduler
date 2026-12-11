// Notes module, browser side: a Notes box for one target, with free-text notes and photos and videos.
//   Kit.notes.config({ word: 'sign', api: '/api/signs/', targets: function () { return Kit.S.signs; } })
//   Kit.notes.button(target)   // HTML for a square Notes button (with a dot when there are notes)
//   Kit.notes.open(target)     // open the Notes box
(function () {
'use strict';
var K = window.Kit, S = K.S, I = K.I, esc = K.esc, $ = K.$, $$ = K.$$, api = K.api, toast = K.toast, fail = K.fail;
var cfg = { word: 'item', api: '/api/targets/', targets: function () { return S.targets || []; } };

Object.assign(I, {
  note: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 11h7M9 15h7M9 19h4"/></svg>',
  clip: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5 12.5 20a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L10.2 17.7a1.7 1.7 0 0 1-2.4-2.4L15.5 7.6"/></svg>',
});

function size(b) { var u = ['bytes', 'KB', 'MB', 'GB'], i = 0; while (b >= 1024 && i < 3) { b /= 1024; i++; } return (i === 0 ? b : b < 10 ? b.toFixed(1) : Math.round(b)) + ' ' + u[i]; }
function notesOf(t) { return t.notes || { text: '', files: [] }; }
function has(t) { var n = notesOf(t); return !!((n.text || '').trim() || (n.files || []).length); }
function find(tid) { return cfg.targets().find(function (t) { return t.id === tid; }); }

function button(t) {
  return '<button type="button" class="b sq nbtn" id="notesBtn" aria-label="Notes for ' + esc(t.name) + (has(t) ? ' (has notes)' : '') + '" title="Notes">' + I.note + (has(t) ? '<span class="ndot" aria-hidden="true"></span>' : '') + '</button>';
}

function open(t0, back) {
  var tid = t0.id, draft = null, viewing = null;
  var wrap = document.createElement('div'); wrap.className = 'modal notesbox'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-label', 'Notes for ' + t0.name);
  function t() { return find(tid) || t0; }
  function dirty() { return draft !== null && draft !== (notesOf(t()).text || ''); }
  function close() {
    if (dirty() && !confirm('Close without saving your notes?')) return;
    wrap.remove(); document.removeEventListener('keydown', key, true);
    var b = back || $('#notesBtn'); if (b && document.body.contains(b)) b.focus();
  }
  function key(e) { if (e.key === 'Escape') { e.stopPropagation(); if (viewing) { viewing = null; draw(); } else close(); } }
  function draw() {
    var n = notesOf(t()), files = n.files || [];
    if (viewing) {
      var f = files.find(function (x) { return x.id === viewing; }); if (!f) { viewing = null; return draw(); }
      var vid = f.type.indexOf('video') === 0;
      wrap.innerHTML = '<div class="box wide"><h2 class="nred">' + esc(f.name) + '</h2><div class="nview">' + (vid ? '<video src="/media/' + f.file + '" controls autoplay playsinline aria-label="' + esc(f.name) + '"></video>' : '<img src="/media/' + f.file + '" alt="' + esc(f.name) + '">') + '</div>' +
        '<p class="muted" style="margin:0;font-size:13px">' + (vid ? 'Video' : 'Photo') + ' · ' + size(f.size) + (f.width ? ' · ' + f.width + ' × ' + f.height : '') + ' · added by ' + esc(f.by) + ', ' + esc(K.ago(f.created)) + '</p>' +
        '<div class="nbtns"><button type="button" class="b plain" id="nBack">' + I.left + 'BACK TO NOTES</button></div></div>';
      $('#nBack', wrap).onclick = function () { viewing = null; draw(); };
      $('#nBack', wrap).focus();
      return;
    }
    var text = draft !== null ? draft : (n.text || '');
    var cards = files.map(function (f) {
      var vid = f.type.indexOf('video') === 0;
      return '<div class="nfile"><button type="button" class="npic" data-view="' + f.id + '" aria-label="Open ' + esc(f.name) + '">' +
        (vid ? '<video src="/media/' + f.file + '#t=0.5" muted preload="metadata" playsinline aria-hidden="true"></video><span class="nbd v">VIDEO</span>' : '<img src="/media/' + f.file + '" alt="" loading="lazy"><span class="nbd">PHOTO</span>') + '</button>' +
        '<div class="ninfo"><b title="' + esc(f.name) + '">' + esc(f.name) + '</b><span>' + size(f.size) + ' · ' + esc(f.by) + '</span></div>' +
        '<button type="button" class="nx" data-rm="' + f.id + '" aria-label="Remove ' + esc(f.name) + '" title="Remove">' + I.x + '</button></div>';
    }).join('');
    wrap.innerHTML = '<div class="box wide"><div class="nhead"><h2 class="nred">' + esc(t().name) + ' Notes</h2><button type="button" class="nx" id="nClose" aria-label="Close notes" title="Close">' + I.x + '</button></div>' +
      '<label class="f">Notes<textarea id="nText" rows="8" maxlength="20000" placeholder="Anything worth knowing about this ' + esc(cfg.word) + ': where it is, who to call, settings, repairs, what to watch for…">' + esc(text) + '</textarea></label>' +
      '<p class="muted nsaved" id="nSaved">' + (n.updated ? 'Last saved by ' + esc(n.by) + ', ' + esc(K.ago(n.updated)) : 'No notes saved yet.') + '</p>' +
      '<div class="nfiles-head"><h3>Photos and videos <span class="cnt">' + files.length + '</span></h3>' +
      '<label class="b plain sm" style="position:relative">' + I.clip + 'ADD PHOTO OR VIDEO<input type="file" id="nFile" multiple accept=".png,.jpg,.jpeg,.gif,.webp,.mp4,.mov,.webm,image/png,image/jpeg,image/gif,image/webp,video/mp4,video/quicktime,video/webm" style="position:absolute;inset:0;opacity:0;cursor:pointer" aria-label="Add photo or video"></label>' +
      '<span class="muted" id="nProg" role="status" aria-live="polite"></span></div>' +
      (cards ? '<div class="nfiles">' + cards + '</div>' : '<p class="muted" style="margin:0">None yet. Add a photo of the sign, its wiring or its settings, or a short video.</p>') +
      '<div class="nbtns"><button type="button" class="b danger" id="nSave">' + I.check + 'SAVE NOTES</button><button type="button" class="b plain" id="nDone">CLOSE</button></div></div>';
    var ta = $('#nText', wrap);
    ta.oninput = function () { draft = ta.value; };
    $('#nClose', wrap).onclick = close; $('#nDone', wrap).onclick = close;
    $('#nSave', wrap).onclick = function () {
      var btn = this; btn.disabled = true;
      api('PUT', cfg.api + tid + '/notes', { text: ta.value }).then(function () { draft = null; toast('Notes saved'); return K.load(); }).then(function () { draw(); K.render(); }).catch(function (e) { btn.disabled = false; fail(e); });
    };
    $$('[data-view]', wrap).forEach(function (b) { b.onclick = function () { draft = ta.value; viewing = b.dataset.view; draw(); }; });
    $$('[data-rm]', wrap).forEach(function (b) { b.onclick = function () {
      var f = files.find(function (x) { return x.id === b.dataset.rm; });
      if (!confirm('Remove "' + f.name + '" from these notes? This can’t be undone.')) return;
      draft = ta.value;
      api('DELETE', cfg.api + tid + '/notes/files/' + f.id).then(function () { toast('Removed'); return K.load(); }).then(function () { draw(); K.render(); }).catch(fail);
    }; });
    $('#nFile', wrap).onchange = function () {
      var list = Array.prototype.slice.call(this.files); this.value = ''; if (!list.length) return;
      draft = ta.value; var done = 0, prog = $('#nProg', wrap);
      function measure(f) {
        return new Promise(function (resolve) {
          var url = URL.createObjectURL(f), vid = f.type.indexOf('video') === 0, el = document.createElement(vid ? 'video' : 'img');
          var fin = function (w, h) { URL.revokeObjectURL(url); resolve({ w: w || 0, h: h || 0 }); };
          if (vid) { el.preload = 'metadata'; el.onloadedmetadata = function () { fin(el.videoWidth, el.videoHeight); }; } else el.onload = function () { fin(el.naturalWidth, el.naturalHeight); };
          el.onerror = function () { fin(0, 0); }; el.src = url;
        });
      }
      (function next() {
        if (done >= list.length) { prog.textContent = ''; toast(list.length === 1 ? 'Added to the notes' : list.length + ' files added to the notes'); return K.load().then(function () { draw(); K.render(); }); }
        var f = list[done]; prog.textContent = 'Adding ' + (done + 1) + ' of ' + list.length + '…';
        return measure(f).then(function (d) {
          return fetch(cfg.api + tid + '/notes/files?name=' + encodeURIComponent(f.name.replace(/\.[^.]+$/, '')) + '&w=' + d.w + '&h=' + d.h, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': f.type || 'application/octet-stream' }, body: f });
        }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(f.name + ': ' + (j.error || 'could not be added')); }); })
          .then(function () { done++; return next(); });
      })().catch(function (e) { prog.textContent = ''; fail(e); K.load().then(function () { draw(); K.render(); }); });
    };
  }
  wrap.onclick = function (e) { if (e.target === wrap) close(); };
  document.addEventListener('keydown', key, true);
  document.body.appendChild(wrap); draw();
  var ta = $('#nText', wrap); if (ta) ta.focus();
}

K.notes = { config: function (o) { Object.assign(cfg, o); }, button: button, open: open, has: has };
})();
