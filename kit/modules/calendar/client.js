// Calendar module, browser side: the Calendar page for one target at a time (a sign, a screen, a room…),
// double-click a day to schedule clips, click a clip to preview, edit or delete it.
//   Kit.calendar.config({
//     word: 'sign',                         // what a target is called
//     api: '/api/signs/',                   // + id + '/schedules'
//     targets: function () { return Kit.S.signs; },
//     icon: Kit.I.screen,
//     live: function (t) { return t.playlist.length; },   // how many clips it plays when nothing is scheduled
//     liveHref: function (t) { return '#/sign/' + t.id; },
//     notes: ['…lines shown under the calendar…'],
//   })
(function () {
'use strict';
var K = window.Kit, S = K.S, I = K.I, esc = K.esc, $ = K.$, $$ = K.$$, api = K.api, toast = K.toast, fail = K.fail,
    modal = K.modal, page = K.page, app = K.app, refresh = K.refresh, load = K.load;
var cfg = {
  word: 'item', api: '/api/targets/', targets: function () { return S.targets || []; }, icon: '',
  live: null, liveHref: null,
  notes: ['Double-click a day on the calendar to schedule a clip.', 'Click a clip on the calendar to edit or delete it.'],
  heading: function (t) { return t.name + ' Schedule'; },
};
function sign(id) { return cfg.targets().find(function (s) { return s.id === id; }); }
var media = K.media, trt = K.mediaLib.trt, previewClip = K.mediaLib.previewClip;
Object.assign(I, {
  calq: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/></svg>',
});

var calOffset = 0;
var calPanel = null; // the Schedule a Clip panel on the Calendar
function parseTime(str) {
  var t = String(str || '').trim().toLowerCase().replace(/\s+/g, '').replace(/\./g, '');
  if (!t) return '';
  var m = t.match(/^(\d{1,2})(?::?(\d{2}))?(a|am|p|pm)?$/);
  if (!m) return null;
  var h = +m[1], min = m[2] ? +m[2] : 0, ap = m[3];
  if (min > 59) return null;
  if (ap) { if (h < 1 || h > 12) return null; if (ap[0] === 'p' && h !== 12) h += 12; if (ap[0] === 'a' && h === 12) h = 0; }
  else if (h > 23) return null;
  return String(h).padStart(2, '0') + ':' + String(min).padStart(2, '0');
}
function time12(hm) { if (!hm) return ''; var h = +hm.slice(0, 2), m = hm.slice(3); return ((h % 12) || 12) + ':' + m + ' ' + (h < 12 ? 'AM' : 'PM'); }
var TIMES15 = (function () { var a = []; for (var i = 0; i < 96; i++) a.push(time12(String(Math.floor(i / 4)).padStart(2, '0') + ':' + String((i % 4) * 15).padStart(2, '0'))); return a; })();
// Click a clip on the Calendar: a small box with Edit, Delete and OK
function evOptions(s, x, bar) {
  var m = media(x.mediaId), name = m ? m.name : 'Missing media', vid = m && m.type.indexOf('video') === 0;
  var fmt = function (d) { return new Date(d + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }); };
  var dates = x.start === x.end ? fmt(x.start) : fmt(x.start) + ' – ' + fmt(x.end);
  var times = x.startTime ? time12(x.startTime) + ' – ' + time12(x.endTime) : 'All day';
  var wrap = document.createElement('div'); wrap.className = 'modal evopt'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-label', 'Scheduled clip');
  function close() { wrap.remove(); document.removeEventListener('keydown', esc1); if (bar && document.body.contains(bar)) bar.focus(); }
  function esc1(e) { if (e.key === 'Escape') close(); }
  function main() {
    wrap.innerHTML = '<div class="box"><h2 class="red">' + esc(name) + '</h2>' +
      '<dl class="evinfo"><dt>' + esc(cfg.word.charAt(0).toUpperCase() + cfg.word.slice(1)) + '</dt><dd>' + esc(s.name) + '</dd><dt>Dates</dt><dd>' + esc(dates) + '</dd><dt>Times</dt><dd>' + esc(times) + '</dd><dt>Type</dt><dd>' + (m ? (vid ? 'Video' + (m.duration ? ' · TRT ' + esc(trt(m.duration)) : '') : 'Still image') : '—') + '</dd>' + (m && !vid ? '<dt>Shows for</dt><dd>' + x.duration + (x.duration == 1 ? ' second' : ' seconds') + '</dd>' : '') + '</dl>' +
      '<div class="evbtns">' + (m ? '<button type="button" class="b" id="eoPrev">' + I.play + 'PREVIEW</button>' : '') + '<button type="button" class="b" id="eoEdit">' + I.pencil + 'EDIT</button><button type="button" class="b danger" id="eoDel">' + I.trash + 'DELETE</button><button type="button" class="b plain" id="eoOk">OK</button></div></div>';
    $('#eoOk', wrap).onclick = close;
    if ($('#eoPrev', wrap)) $('#eoPrev', wrap).onclick = preview;
    $('#eoEdit', wrap).onclick = function () {
      close();
      calPanel = { sign: s.id, edit: x.id, a: x.start, b: x.end, items: [{ m: x.mediaId, d: x.duration || 8 }], st: x.startTime || '', et: x.endTime || '', view: x.start, pickingEnd: false };
      calendar(s.id); var f = $('#spMedia'); if (f) f.focus();
    };
    $('#eoDel', wrap).onclick = confirmDel;
    $('#eoOk', wrap).focus();
  }
  function preview() {
    var pic = vid ? '<video src="/media/' + m.file + '" controls autoplay playsinline aria-label="' + esc(name) + '"></video>' : '<img src="/media/' + m.file + '" alt="' + esc(name) + '">';
    wrap.innerHTML = '<div class="box wide"><h2 class="red">' + esc(name) + '</h2><div class="evprev">' + pic + '</div>' +
      '<p class="muted" style="margin:0;font-size:13px">' + esc(dates) + ' · ' + esc(times) + (vid && m.duration ? ' · TRT ' + esc(trt(m.duration)) : '') + (m.width ? ' · ' + m.width + ' × ' + m.height : '') + '</p>' +
      '<div class="evbtns"><button type="button" class="b plain" id="eoBack">' + I.left + 'BACK</button><button type="button" class="b plain" id="eoOk2">OK</button></div></div>';
    $('#eoBack', wrap).onclick = main;
    $('#eoOk2', wrap).onclick = close;
    $('#eoBack', wrap).focus();
  }
  function confirmDel() {
    wrap.innerHTML = '<div class="box"><h2 class="red">Delete this clip?</h2><p style="margin:0"><b>' + esc(name) + '</b> will come off ' + esc(s.name) + '\'s calendar' + (x.start === x.end ? ':' : ' for every day of this schedule:') + '<br>' + esc(dates) + ', ' + esc(times) + '.</p>' +
      '<div class="evbtns"><button type="button" class="b danger" id="eoYes">' + I.trash + 'YES, DELETE</button><button type="button" class="b plain" id="eoNo">CANCEL</button></div></div>';
    $('#eoNo', wrap).onclick = main;
    $('#eoYes', wrap).onclick = function () {
      api('DELETE', cfg.api + s.id + '/schedules/' + x.id).then(function () { wrap.remove(); document.removeEventListener('keydown', esc1); if (calPanel && calPanel.edit === x.id) calPanel = null; toast('Removed from the calendar'); return refresh(); }).catch(fail);
    };
    $('#eoNo', wrap).focus();
  }
  wrap.onclick = function (e) { if (e.target === wrap) close(); };
  document.addEventListener('keydown', esc1);
  document.body.appendChild(wrap); main();
}
function calendar(id) {
  var s = sign(id) || cfg.targets()[0];
  if (!s) { app.innerHTML = page('Calendar', '', '<section class="card">No ' + esc(cfg.word) + 's yet.</section>'); return; }
  var base = new Date(); base.setDate(1); base.setMonth(base.getMonth() + calOffset);
  var monthName = base.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  var start = new Date(base); start.setDate(1 - base.getDay());
  var todayIso = iso(new Date());
  function iso(d) { var z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 10); }
  if (calPanel && calPanel.sign !== s.id) calPanel = null;
  var panelOpen = !!calPanel;
  // Nothing in the sign's playlist: on days (or hours) with no scheduled clip, the sign shows nothing
  var hasStatus = !!cfg.live, liveCount = hasStatus ? cfg.live(s) : 0, noOut = !liveCount;
  var weeks = '';
  var d = new Date(start);
  for (var w = 0; w < 6; w++) {
    var cells = '';
    for (var k = 0; k < 7; k++) {
      var day = iso(d);
      var evs = s.schedules.filter(function (x) { return x.start <= day && day <= x.end; }).map(function (x) { var m = media(x.mediaId), tm = x.startTime ? time12(x.startTime) + '–' + time12(x.endTime) + ' ' : ''; return '<div class="ev" role="button" tabindex="0" data-sched="' + x.id + '" title="' + esc(tm + (m ? m.name : '')) + ' (click for options)">' + (tm ? '<b>' + esc(tm) + '</b>' : '') + esc(m ? m.name : 'Missing media') + '</div>'; }).join('');
      var picked = panelOpen && day >= calPanel.a && day <= calPanel.b;
      if (hasStatus && !s.schedules.some(function (x) { return x.start <= day && day <= x.end && !x.startTime; })) evs += noOut
        ? '<div class="noout" title="' + esc(s.name) + ': no playlist output"><b>' + esc(s.name) + '</b> No playlist output</div>'
        : '<div class="noout onair" title="' + esc(s.name) + ': active playlist"><b>' + esc(s.name) + '</b> Active playlist</div>';
      cells += '<div class="day' + (d.getMonth() !== base.getMonth() ? ' out' : '') + (day === todayIso ? ' today' : '') + (picked ? ' picked' : '') + '" data-date="' + day + '" title="Double-click to schedule a clip"><span class="n">' + d.getDate() + '</span>' + evs + '</div>';
      d.setDate(d.getDate() + 1);
    }
    weeks += '<div class="wk">' + cells + '</div>';
    if (d.getMonth() !== base.getMonth() && w >= 3) break;
  }
  var opts = cfg.targets().map(function (x) { return '<option value="' + x.id + '"' + (x.id === s.id ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('');
  var mopts = S.media.map(function (m) { return '<option value="' + m.id + '">' + esc(m.name) + '</option>'; }).join('');
  var list = s.schedules.slice().sort(function (a, b) { return a.start < b.start ? -1 : 1; }).map(function (x) {
    var m = media(x.mediaId);
    return '<tr><td>' + esc(m ? m.name : 'Missing') + '</td><td>' + x.start + '</td><td>' + x.end + '</td><td>' + (x.startTime ? time12(x.startTime) + ' – ' + time12(x.endTime) : 'All day') + '</td><td>' + x.duration + ' sec</td><td><button type="button" class="b sm danger" data-del="' + x.id + '">' + I.x + 'Delete</button></td></tr>';
  }).join('');
  var side = null;
  if (panelOpen) {
    var P = calPanel;
    var rows = P.items.map(function (it, i) {
      var im = media(it.m), ivid = im && im.type.indexOf('video') === 0;
      var o = S.media.map(function (m) { return '<option value="' + m.id + '"' + (m.id === it.m ? ' selected' : '') + '>' + esc(m.name) + '</option>'; }).join('');
      return '<div class="sprow"><span class="spnum" aria-hidden="true">' + (i + 1) + '</span><div class="spbody"><div class="row" style="flex-wrap:nowrap;gap:6px"><select class="spm" data-i="' + i + '"' + (i === 0 ? ' id="spMedia"' : '') + ' aria-label="Clip ' + (i + 1) + '">' + o + '</select>' +
        (P.items.length > 1 ? '<button type="button" class="spclose" data-ri="' + i + '" aria-label="Remove clip ' + (i + 1) + '" title="Remove">' + I.x + '</button>' : '') + '</div>' +
        (im && !ivid ? '<label class="spsec">Show for<input type="number" min="1" max="3600" step="1" data-di="' + i + '" value="' + it.d + '" aria-label="Seconds to show clip ' + (i + 1) + '">seconds</label>' : '<span class="spsec muted">' + (ivid ? 'Video · plays to the end' + (im.duration ? ' · TRT ' + esc(trt(im.duration)) : '') : '') + '</span>') + '</div></div>';
    }).join('');
    side = '<aside class="quick schedpanel" aria-label="Schedule a clip"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><h2>' + (P.edit ? 'EDIT CLIP' : 'SCHEDULE A CLIP') + '</h2><button type="button" class="spclose" id="spClose" aria-label="Close and show Quick Links" title="Close">' + I.x + '</button></div>' +
      (S.media.length ? '<div class="f"><span>Select media</span><div class="spclips">' + rows + '</div><button type="button" class="b plain sm" id="spMore">' + I.plus + 'ADD ANOTHER CLIP</button>' + (P.items.length > 1 ? '<span class="muted" style="font-size:12px;font-weight:400">The clips play in this order, then repeat.</span>' : '') + '</div>' +
      '<div class="f"><span>Dates</span><div class="spcal" id="spCal"></div><span class="muted" style="font-size:12px;font-weight:400" id="spDates"></span></div>' +
      '<datalist id="times15">' + TIMES15.map(function (t) { return '<option value="' + t + '">'; }).join('') + '</datalist>' +
      '<div class="sptimes"><label class="f">Start<input type="text" id="spStart" list="times15" placeholder="All day" value="' + esc(time12(P.st)) + '" autocomplete="off"></label><label class="f">Finish<input type="text" id="spEnd" list="times15" placeholder="All day" value="' + esc(time12(P.et)) + '" autocomplete="off"></label></div>' +
      '<p class="muted" style="margin:-4px 0 0;font-size:12px">Pick a time every 15 minutes, or type one like 9:20 AM. Leave both empty for all day.</p>' +
      '<p id="spErr" class="sperr" role="alert"></p><button type="button" class="b big" id="spPreview">' + I.play + 'PREVIEW</button><button type="button" class="b danger big" id="spAdd">' + (P.edit ? I.check + 'SAVE CHANGES' : I.plus + 'ADD TO CALENDAR') + '</button>' : '<p class="muted">Upload media first in the <a href="#/media">Media Library</a>.</p>') + '</aside>';
  }
  app.innerHTML = page('Calendar', '/ ' + esc(s.name),
    '<section class="card"><div class="row" style="margin-bottom:12px"><label class="signpick">' + cfg.icon + '<span>' + esc(cfg.word.toUpperCase()) + '</span><select id="pick" aria-label="Choose which ' + esc(cfg.word) + '\'s calendar to show">' + opts + '</select></label>' +
    (!hasStatus ? '' : noOut ? '<a class="nooutchip" href="' + esc(cfg.liveHref(s)) + '" title="Open ' + esc(s.name) + '\'s playlist to add clips">' + I.warn + '<span><b>' + esc(s.name) + ' · NO PLAYLIST OUTPUT</b><small>Its playlist is empty. Add clips</small></span></a>' :
      '<a class="nooutchip onair" href="' + esc(cfg.liveHref(s)) + '" title="Open ' + esc(s.name) + '\'s playlist">' + I.check + '<span><b>' + esc(s.name) + ' · ACTIVE PLAYLIST</b><small>' + liveCount + (liveCount === 1 ? ' clip' : ' clips') + ' playing. View playlist</small></span></a>') +
    '<span class="spacer"></span>' +
    '<h2 style="margin:0;font-size:24px;font-weight:700">' + esc(monthName) + '</h2><span class="spacer"></span>' +
    '<button type="button" class="b plain" id="today">today</button><button type="button" class="b sq" id="prev" aria-label="Previous month" style="width:40px;min-height:40px">' + I.left + '</button><button type="button" class="b sq" id="next" aria-label="Next month" style="width:40px;min-height:40px">' + I.right + '</button></div>' +
    '<div class="tbl"><div class="cal"><div class="dows">' + ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(function (x) { return '<div>' + x + '</div>'; }).join('') + '</div>' + weeks + '</div></div></section>' +
    '<section class="card"><h2 class="red">' + esc(cfg.heading(s)) + '</h2>' +

    '<ul class="schednote">' + cfg.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>' + '</section>', side);
  $$('.cal .day[data-date]').forEach(function (c) {
    c.ondblclick = function () {
      var day = c.dataset.date, keep = calPanel || {};
      calPanel = { sign: s.id, a: day, b: day, items: (!keep.edit && keep.items) || [{ m: S.media[0] && S.media[0].id, d: 8 }], st: keep.edit ? '' : keep.st || '', et: keep.edit ? '' : keep.et || '', view: day, pickingEnd: false };
      calendar(s.id); var first = $('#spMedia'); if (first) first.focus();
    };
  });
  if (panelOpen) (function () {
    var P = calPanel;
    function closePanel() { calPanel = null; calendar(s.id); }
    $('#spClose').onclick = closePanel;
    $('.schedpanel').onkeydown = function (e) { if (e.key === 'Escape' && !e.target.matches('input[list]')) closePanel(); };
    if (!$('#spMedia')) return;
    var fmt = function (d) { return new Date(d + 'T00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); };
    function drawMini() {
      var v = new Date(P.view + 'T00:00'), y = v.getFullYear(), mo = v.getMonth(), first = new Date(y, mo, 1), days = new Date(y, mo + 1, 0).getDate(), cells = '';
      for (var i = 0; i < first.getDay(); i++) cells += '<span></span>';
      for (var dd = 1; dd <= days; dd++) {
        var di = y + '-' + String(mo + 1).padStart(2, '0') + '-' + String(dd).padStart(2, '0');
        var inR = di >= P.a && di <= P.b, edge = di === P.a || di === P.b;
        cells += '<button type="button" class="rd' + (inR ? ' in' : '') + (edge ? ' edge' : '') + (di === todayIso ? ' today' : '') + '" data-sday="' + di + '" aria-pressed="' + inR + '">' + dd + '</button>';
      }
      $('#spCal').innerHTML = '<div class="row" style="justify-content:space-between;flex-wrap:nowrap"><button type="button" class="b sq sm" id="spPrev" aria-label="Previous month">' + I.left + '</button><b>' + first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) + '</b><button type="button" class="b sq sm" id="spNext" aria-label="Next month">' + I.right + '</button></div>' +
        '<div class="rdows"><span>S</span><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span></div><div class="rgrid">' + cells + '</div>';
      $('#spDates').innerHTML = '<b>' + (P.pickingEnd ? 'Starts ' + fmt(P.a) + ': now click the finish date' : (P.a === P.b ? fmt(P.a) + ' only' : fmt(P.a) + ' – ' + fmt(P.b))) + '</b><br>Double-click a day for that day only. Click once to start, then click the finish date.';
      $('#spPrev').onclick = function () { P.view = y + '-' + String(mo).padStart(2, '0') + '-01'; if (mo === 0) P.view = (y - 1) + '-12-01'; drawMini(); };
      $('#spNext').onclick = function () { P.view = mo === 11 ? (y + 1) + '-01-01' : y + '-' + String(mo + 2).padStart(2, '0') + '-01'; drawMini(); };
      // One click starts a run of days (then click the finish date). A double-click means that day only.
      var clickTimer = null;
      $$('[data-sday]').forEach(function (c) {
        c.onclick = function () {
          var v2 = c.dataset.sday;
          clearTimeout(clickTimer);
          clickTimer = setTimeout(function () {
            if (!P.pickingEnd) { P.a = v2; P.b = v2; P.pickingEnd = true; }
            else { if (v2 < P.a) { P.b = P.a; P.a = v2; } else P.b = v2; P.pickingEnd = false; }
            P.view = v2; calendar(s.id); var again = $('[data-sday="' + v2 + '"]'); if (again) again.focus();
          }, 260);
        };
        c.ondblclick = function () {
          clearTimeout(clickTimer);
          var v2 = c.dataset.sday; P.a = v2; P.b = v2; P.pickingEnd = false; P.view = v2;
          calendar(s.id); var again = $('[data-sday="' + v2 + '"]'); if (again) again.focus();
        };
      });
    }
    drawMini();
    function again(sel) { calendar(s.id); var el = $(sel); if (el) el.focus(); }
    $$('.spm').forEach(function (el) { el.onchange = function () { P.items[+el.dataset.i].m = el.value; again('.spm[data-i="' + el.dataset.i + '"]'); }; });
    $$('[data-di]').forEach(function (el) { el.oninput = function () { P.items[+el.dataset.di].d = el.value; $('#spErr').textContent = ''; }; });
    $$('[data-ri]').forEach(function (el) { el.onclick = function () { P.items.splice(+el.dataset.ri, 1); again('#spMore'); }; });
    $('#spMore').onclick = function () { var last = P.items[P.items.length - 1]; P.items.push({ m: last ? last.m : S.media[0].id, d: 8 }); again('.spm[data-i="' + (P.items.length - 1) + '"]'); };
    $('#spPreview').onclick = function () { previewClip(P.items.map(function (it) { return { m: media(it.m), d: Math.max(1, Math.round(+it.d) || 8) }; }), $('#spPreview')); };
    function timeBox(el, key) {
      el.onchange = el.onblur = function () { var v = parseTime(el.value); $('#spErr').textContent = ''; if (v === null) { $('#spErr').textContent = '"' + el.value + '" isn\'t a time. Try something like 9:30 AM.'; return; } P[key] = v; el.value = time12(v); };
      el.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); el.blur(); } };
    }
    timeBox($('#spStart'), 'st'); timeBox($('#spEnd'), 'et');
    $('#spAdd').onclick = function () {
      var err = $('#spErr'); err.textContent = '';
      var st = parseTime($('#spStart').value), et = parseTime($('#spEnd').value);
      if (st === null || et === null) { err.textContent = 'Check the start and finish times. Try something like 9:30 AM.'; return; }
      if (!!st !== !!et) { err.textContent = 'Enter both a start and a finish time, or leave both empty for all day.'; return; }
      if (st && et <= st) { err.textContent = 'The finish time needs to be after the start time.'; return; }
      for (var i = 0; i < P.items.length; i++) {
        var im = media(P.items[i].m);
        if (im && im.type.indexOf('video') !== 0) { var dv = +P.items[i].d; if (!(dv >= 1 && dv <= 3600) || Math.round(dv) !== dv) { err.textContent = 'Clip ' + (i + 1) + ': enter how many seconds to show the image (1 to 3600).'; var box = $('[data-di="' + i + '"]'); if (box) box.focus(); return; } }
      }
      var btn = this; btn.disabled = true;
      var jobs = P.items.slice(), k = 0;
      (function next() {
        if (k >= jobs.length) return Promise.resolve();
        var it = jobs[k], first = k === 0 && P.edit; k++;
        return api(first ? 'PUT' : 'POST', cfg.api + s.id + '/schedules' + (first ? '/' + P.edit : ''), { mediaId: it.m, start: P.a, end: P.b, startTime: st || undefined, endTime: et || undefined, duration: Math.round(+it.d) || 8 }).then(next);
      })()
        .then(function () { var m = media(jobs[0].m), what = jobs.length > 1 ? jobs.length + ' clips' : '"' + (m ? m.name : 'Clip') + '"'; toast(what + ' ' + (P.edit ? (jobs.length > 1 ? 'saved on' : 'updated on') : 'added to') + ' the calendar'); calPanel = null; return refresh(); })
        .catch(function (e) { btn.disabled = false; err.textContent = e.message; refresh(); });
    };
  })();
  $('#pick').onchange = function () { location.hash = '#/calendar/' + this.value; };
  $('#prev').onclick = function () { calOffset--; calendar(s.id); };
  $('#next').onclick = function () { calOffset++; calendar(s.id); };
  $('#today').onclick = function () { calOffset = 0; calendar(s.id); };
  $$('.ev[data-sched]').forEach(function (bar) {
    function ask(e) {
      e.stopPropagation();
      var x = s.schedules.find(function (y) { return y.id === bar.dataset.sched; }); if (!x) return;
      evOptions(s, x, bar);
    }
    bar.onclick = ask; bar.ondblclick = function (e) { e.stopPropagation(); };
    bar.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ' || e.key === 'Delete') { e.preventDefault(); ask(e); } };
  });
  $$('[data-del]').forEach(function (b) { b.onclick = function () { if (!confirm('Remove this from the schedule?')) return; api('DELETE', cfg.api + s.id + '/schedules/' + b.dataset.del).then(function () { toast('Removed'); return refresh(); }).catch(fail); }; });
}

K.calendar = { config: function (o) { Object.assign(cfg, o); }, parseTime: parseTime, time12: time12 };
K.nav({ id: 'calendar', label: 'Calendar', href: function () { var t = cfg.targets()[0]; return '#/calendar/' + (t ? t.id : ''); }, icon: I.calq, group: 'CONTENT MANAGEMENT', order: 40 });
K.route('calendar', function (parts) { calendar(parts[1]); });
K.onRouteChange(function (h) { if (h.indexOf('#/calendar') !== 0) calPanel = null; });
})();
