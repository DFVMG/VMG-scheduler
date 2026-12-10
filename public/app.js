// VMG Scheduler admin app. Plain JavaScript, no build step.
(function () {
'use strict';

var S = { me: null, signs: [], media: [], folders: [], users: [], theme: {}, addresses: [] };
var RANK = { 'Contributor': 1, 'Administrator': 2, 'Super-Admin': 3 };
var app = document.getElementById('app');
var APP_VERSION = '2026-12-09.1';
// If new files were unzipped while the old app was still running, the server is out of date: say so plainly.
fetch('/api/version', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : {}; }).then(function (j) { if (j.version !== APP_VERSION) showRestart(); }).catch(function () {});
function showRestart() {
  if (document.getElementById('restartBar')) return;
  var d = document.createElement('div'); d.id = 'restartBar'; d.setAttribute('role', 'alert');
  d.innerHTML = '<b>Restart needed:</b> VMG Scheduler was updated while it was running. Close the Terminal window running it, then double-click <b>Start VMG Scheduler.command</b> again.';
  document.body.insertBefore(d, document.body.firstChild);
}

// ---------- helpers ----------
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function $(sel, root) { return (root || document).querySelector(sel); }
function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
function isAdmin() { return S.me && RANK[S.me.role] >= 2; }
function sign(id) { return S.signs.find(function (s) { return s.id === id; }); }
function media(id) { return S.media.find(function (m) { return m.id === id; }); }
function folderName(id) { var f = S.folders.find(function (x) { return x.id === id; }); return f ? f.name : ''; }
function ago(iso) {
  var d = (Date.now() - Date.parse(iso)) / 1000;
  if (d < 60) return 'just now'; if (d < 3600) return Math.floor(d / 60) + ' min ago';
  if (d < 86400) return Math.floor(d / 3600) + ' hours ago'; if (d < 86400 * 60) return Math.floor(d / 86400) + ' days ago';
  return new Date(iso).toLocaleDateString();
}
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
function initials(n) { return String(n || '?').split(/\s+/).map(function (w) { return w[0]; }).join('').slice(0, 2).toUpperCase(); }

var toastTimer;
function toast(msg, err) {
  var t = $('#toast'); t.textContent = msg; t.className = err ? 'err' : ''; t.style.display = 'block';
  clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.style.display = 'none'; }, err ? 5000 : 2200);
}

function api(method, url, body, opts) {
  opts = opts || {};
  return fetch(url, {
    method: method, credentials: 'same-origin',
    headers: body !== undefined && !opts.raw ? { 'Content-Type': 'application/json' } : (opts.headers || {}),
    body: body === undefined ? undefined : (opts.raw ? body : JSON.stringify(body)),
  }).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (j) {
      if (r.status === 401 && url !== '/api/login') { S.me = null; renderLogin(); throw new Error('Please sign in.'); }
      if (!r.ok) throw new Error(j.error || 'Something went wrong.');
      return j;
    });
  });
}
function fail(e) { toast(e.message || String(e), true); }

var FONTS = ['Nunito', 'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Poppins', 'Inter', 'Oswald', 'Raleway', 'Merriweather'];
var FONT_STACK = { Merriweather: "'Merriweather',Georgia,serif" };
function fontStack(f) { return FONT_STACK[f] || ("'" + f + "',system-ui,sans-serif"); }
var fontsLoaded = { Nunito: true };
function loadFont(name) {
  if (fontsLoaded[name] || FONTS.indexOf(name) < 0) return;
  fontsLoaded[name] = true;
  var l = document.createElement('link'); l.rel = 'stylesheet';
  l.href = 'https://fonts.googleapis.com/css2?family=' + name.replace(/ /g, '+') + ':wght@400;600;700;800&display=swap';
  document.head.appendChild(l);
}
function applyTheme(t) {
  var r = document.documentElement.style;
  r.setProperty('--btn', t.btn || '#1f2a44'); r.setProperty('--acc', t.acc || '#d32f2f');
  r.setProperty('--btnText', t.btnText || '#ffffff'); r.setProperty('--title', t.titleColor || '#d32f2f');
  var f = FONTS.indexOf(t.font) >= 0 ? t.font : 'Nunito';
  loadFont(f);
  r.setProperty('--font', fontStack(f));
}

function load() {
  return api('GET', '/api/state').then(function (st) { S = st; applyTheme(S.theme); });
}
function refresh() { return load().then(render).catch(function (e) { if (S.me) fail(e); }); }

// ---------- icons ----------
var I = {
  warn: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/></svg>',
  play: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"/></svg>',
  trash: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>',
  menu: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  pencil: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg>',
  cal: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16M9 15l2 2 4-4"/></svg>',
  screen: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
  x: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>',
  sync: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4"/></svg>',
  upload: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>',
  move: '<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 12V1.5M10.2 3.3L12 1.5l1.8 1.8M12 12v10.5M10.2 20.7l1.8 1.8 1.8-1.8M12 12H1.5M3.3 10.2L1.5 12l1.8 1.8M12 12h10.5M20.7 10.2l1.8 1.8-1.8 1.8"/><path d="M12 12l7.4-7.4M17 4.6h2.4V7M12 12L4.6 4.6M7 4.6H4.6V7M12 12l7.4 7.4M19.4 17v2.4H17M12 12l-7.4 7.4M4.6 17v2.4H7"/></svg>',
  up: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>',
  down: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  left: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  right: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/></svg>',
  media: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 6h12M4 12h12M4 18h8"/><path d="M18 14v6l4-3z"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  calq: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14.5c2.6.2 4.4 1.9 5 5"/></svg>',
  palette: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.7-.8 1.7-1.6 0-.5-.2-.8-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.6 1.7-1.6H16a5 5 0 0 0 5-5c0-4-4-7.4-9-7.4z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10.5" cy="7.5" r="1.2"/><circle cx="15" cy="7.5" r="1.2"/></svg>',
  folder: '<svg width="64" height="50" viewBox="0 0 64 50" aria-hidden="true"><path d="M4 6a3 3 0 0 1 3-3h17l6 6h27a3 3 0 0 1 3 3v32a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" fill="#d99a2b"/><rect x="8" y="12" width="48" height="10" rx="1.5" fill="#fff" opacity=".9"/><path d="M2 18a3 3 0 0 1 3-3h54a3 3 0 0 1 3 3l-2 26a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" fill="#f5c04e"/></svg>',
};

// ---------- layout ----------
function logo() {
  var t = S.theme || {};
  if (t.logoFile) return '<a class="logo" href="#/dashboard" aria-label="Dashboard"><img class="logoimg" src="/media/' + esc(t.logoFile) + '" alt="' + esc(((t.logoTop || '') + ' ' + (t.logoBottom || '')).trim() || 'Logo') + '"></a>';
  return '<a class="logo" href="#/dashboard" aria-label="Dashboard"><svg width="26" height="30" viewBox="0 0 26 30" aria-hidden="true"><path d="M2 3 L13 14 L24 3 M2 11 L13 22 L24 11 M5 22 L13 29 L21 22" fill="none" stroke="var(--acc)" stroke-width="3" stroke-linejoin="round"/></svg>' +
    '<span><span class="l1">' + esc(t.logoTop || 'VETERAN') + '</span><span class="l2">' + esc(t.logoBottom || '') + '</span></span></a>';
}
function hamburger() {
  var first = S.signs[0] ? S.signs[0].id : '';
  return '<details class="menu"><summary class="hb" aria-label="Open menu">' + I.menu + '</summary><div class="drop">' +
    '<a href="#/dashboard">Dashboard</a>' +
    '<div class="mh">CONTENT MANAGEMENT</div><a href="#/media">Media Library</a><a href="#/playlists">Playlists</a><a href="#/calendar/' + first + '">Calendar</a>' +
    (isAdmin() ? '<div class="mh">SETTINGS</div><a href="#/appearance">Appearance</a><a href="#/users">User Accounts</a>' : '') +
    '<div class="me"><span class="av">' + esc(initials(S.me.name)) + '</span><span>' + esc(S.me.name) + '<br><span class="muted" style="font-weight:400;font-size:12px">' + esc(S.me.role) + '</span></span></div>' +
    '<a href="#/logout">Log Out</a></div></details>';
}
function quickLinks() {
  var first = S.signs[0] ? S.signs[0].id : '';
  var q = [['#/dashboard', I.home, 'Dashboard'], ['#/media', I.media, 'Media Library'], ['#/playlists', I.list, 'Playlists'], ['#/calendar/' + first, I.calq, 'Calendar']];
  if (isAdmin()) q.push(['#/appearance', I.palette, 'Appearance'], ['#/users', I.users, 'User Accounts']);
  var here = (location.hash || '#/dashboard').split('/')[1] || 'dashboard';
  var section = { sign: 'playlists' }[here] || here;
  if (section === 'dashboard') q.shift();
  var newSign = section === 'dashboard' && isAdmin() ? '<button type="button" class="qb add" id="newSign">' + I.plus + '<span>New Sign</span></button>' : '';
  return '<aside class="quick" aria-label="Quick links"><h2>QUICK LINKS</h2>' + q.map(function (x) {
    var on = x[0].split('/')[1] === section;
    return (x[0] === '#/appearance' ? newSign : '') + '<a class="qb' + (on ? ' on' : '') + '" href="' + x[0] + '"' + (on ? ' aria-current="page"' : '') + '>' + x[1] + '<span>' + x[2] + '</span></a>';
  }).join('') + '</aside>';
}
function page(title, sub, body, side) {
  return '<header class="top"><div class="in">' + logo() + '</div></header>' +
    '<div class="titlebar"><div class="in">' + hamburger() + '<h1>' + esc(title) + '</h1>' + (sub ? '<span class="sub">' + sub + '</span>' : '') + '</div></div>' +
    '<main><div class="withq">' + (side || quickLinks()) + '<div class="pbody">' + body + '</div></div></main>';
}

// ---------- modal ----------
function modal(html, onSubmit) {
  var wrap = document.createElement('div');
  wrap.className = 'modal';
  wrap.innerHTML = '<form class="box">' + html + '</form>';
  document.body.appendChild(wrap);
  var form = $('form', wrap);
  function close() { wrap.remove(); }
  $$('[data-close]', wrap).forEach(function (b) { b.onclick = function (e) { e.preventDefault(); close(); }; });
  wrap.addEventListener('click', function (e) { if (e.target === wrap) close(); });
  form.onsubmit = function (e) { e.preventDefault(); Promise.resolve(onSubmit(form, close)).catch(fail); };
  var first = $('input,select', form); if (first) first.focus();
  return { close: close, form: form };
}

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
  $('#sync').onclick = function () { api('POST', '/api/sync').then(function () { toast('Synch sent: signs update within 10 seconds'); }).catch(fail); };
}

function thumb(m, cls) {
  if (!m) return '<div class="' + (cls || 'thumb') + '"></div>';
  if (m.type.indexOf('video') === 0) return '<video class="' + (cls || 'thumb') + '" src="/media/' + m.file + '#t=0.5" muted preload="metadata" aria-label="' + esc(m.name) + '"></video>';
  return '<img class="' + (cls || 'thumb') + '" src="/media/' + m.file + '" alt="' + esc(m.name) + '" loading="lazy">';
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
    '<div class="row" style="gap:12px"><a class="b sq" href="#/calendar/' + s.id + '" aria-label="Open calendar" title="Open calendar">' + I.cal + '</a>' +
    '<a class="b sq" href="/player/' + s.token + '" target="_blank" rel="noopener" aria-label="Preview sign" title="Preview sign">' + I.screen + '</a></div></div>' +
    '<h2 class="red">Queued Media <span class="cnt">' + items.length + (items.length === 1 ? ' clip' : ' clips') + ' · TRT <span id="trtHead">' + runtime + '</span></span></h2><div class="queue" id="queue">' + (q || '<p class="muted" style="margin:18px;text-align:center">Drag media here, or press + Add below.</p>') + '</div></section>' +
    '<section class="card"><h2 class="red">Media Explorer <span class="cnt">' + lib.length + (lib.length === 1 ? ' clip' : ' clips') + '</span></h2><div class="folders sm" style="margin-bottom:12px">' + folders + '</div>' +
    (cards ? '<div class="selbar xsel"><label class="row" style="gap:6px;font-weight:700;flex-wrap:nowrap"><input type="checkbox" id="xAll"> Select all shown</label><span class="muted" id="xCount"></span><button type="button" class="b plain sm" id="xClr">CLEAR</button><button type="button" class="b sm" id="xAdd">' + I.plus + '<span id="xAddTxt">ADD TO QUEUE</span></button></div>' +
      '<div class="mscroll" id="mscroll" tabindex="0" aria-label="Media library clips"><div class="mgrid">' + cards + '</div></div>' : (atHome ? '<p class="muted">Choose a folder above to see its clips.</p>' : '<p class="muted">No media in this folder yet. <a href="#/media">Upload some in the Media Library.</a></p>')) + '</section>' +
    '<section class="card"><h2>Player address for this sign</h2><p class="muted" style="margin-top:0">Set the BrightSign to show this web address full-screen.</p><div class="urlbox"><code id="addr">' + esc(addr) + '</code><button type="button" class="b" id="copy">COPY</button></div></section>' +
    (isAdmin() ? '<section class="card danger-zone"><h2>Delete this sign</h2><p class="muted" style="margin-top:0">Removes ' + esc(s.name) + ', its playlist and its schedule. Its BrightSign player will stop showing content.</p><button type="button" class="b danger" id="delSign">' + I.x + 'DELETE ' + esc(s.name) + '</button></section>' : ''));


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
var lastRoute = null;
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
      '<dl class="evinfo"><dt>Sign</dt><dd>' + esc(s.name) + '</dd><dt>Dates</dt><dd>' + esc(dates) + '</dd><dt>Times</dt><dd>' + esc(times) + '</dd><dt>Type</dt><dd>' + (m ? (vid ? 'Video' + (m.duration ? ' · TRT ' + esc(trt(m.duration)) : '') : 'Still image') : '—') + '</dd>' + (m && !vid ? '<dt>Shows for</dt><dd>' + x.duration + (x.duration == 1 ? ' second' : ' seconds') + '</dd>' : '') + '</dl>' +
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
      api('DELETE', '/api/signs/' + s.id + '/schedules/' + x.id).then(function () { wrap.remove(); document.removeEventListener('keydown', esc1); if (calPanel && calPanel.edit === x.id) calPanel = null; toast('Removed from the calendar'); return refresh(); }).catch(fail);
    };
    $('#eoNo', wrap).focus();
  }
  wrap.onclick = function (e) { if (e.target === wrap) close(); };
  document.addEventListener('keydown', esc1);
  document.body.appendChild(wrap); main();
}
function calendar(id) {
  var s = sign(id) || S.signs[0];
  if (!s) { app.innerHTML = page('Calendar', '', '<section class="card">No signs yet.</section>'); return; }
  var base = new Date(); base.setDate(1); base.setMonth(base.getMonth() + calOffset);
  var monthName = base.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  var start = new Date(base); start.setDate(1 - base.getDay());
  var todayIso = iso(new Date());
  function iso(d) { var z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 10); }
  if (calPanel && calPanel.sign !== s.id) calPanel = null;
  var panelOpen = !!calPanel;
  // Nothing in the sign's playlist: on days (or hours) with no scheduled clip, the sign shows nothing
  var liveCount = (s.playlist || []).filter(function (i) { return !i.paused && media(i.mediaId); }).length, noOut = !liveCount;
  var weeks = '';
  var d = new Date(start);
  for (var w = 0; w < 6; w++) {
    var cells = '';
    for (var k = 0; k < 7; k++) {
      var day = iso(d);
      var evs = s.schedules.filter(function (x) { return x.start <= day && day <= x.end; }).map(function (x) { var m = media(x.mediaId), tm = x.startTime ? time12(x.startTime) + '–' + time12(x.endTime) + ' ' : ''; return '<div class="ev" role="button" tabindex="0" data-sched="' + x.id + '" title="' + esc(tm + (m ? m.name : '')) + ' (click for options)">' + (tm ? '<b>' + esc(tm) + '</b>' : '') + esc(m ? m.name : 'Missing media') + '</div>'; }).join('');
      var picked = panelOpen && day >= calPanel.a && day <= calPanel.b;
      if (!s.schedules.some(function (x) { return x.start <= day && day <= x.end && !x.startTime; })) evs += noOut
        ? '<div class="noout" title="' + esc(s.name) + ': no playlist output"><b>' + esc(s.name) + '</b> No playlist output</div>'
        : '<div class="noout onair" title="' + esc(s.name) + ': active playlist"><b>' + esc(s.name) + '</b> Active playlist</div>';
      cells += '<div class="day' + (d.getMonth() !== base.getMonth() ? ' out' : '') + (day === todayIso ? ' today' : '') + (picked ? ' picked' : '') + '" data-date="' + day + '" title="Double-click to schedule a clip"><span class="n">' + d.getDate() + '</span>' + evs + '</div>';
      d.setDate(d.getDate() + 1);
    }
    weeks += '<div class="wk">' + cells + '</div>';
    if (d.getMonth() !== base.getMonth() && w >= 3) break;
  }
  var opts = S.signs.map(function (x) { return '<option value="' + x.id + '"' + (x.id === s.id ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('');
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
    '<section class="card"><div class="row" style="margin-bottom:12px"><label class="signpick">' + I.screen + '<span>SIGN</span><select id="pick" aria-label="Choose which sign\'s calendar to show">' + opts + '</select></label>' +
    (noOut ? '<a class="nooutchip" href="#/sign/' + s.id + '" title="Open ' + esc(s.name) + '\'s playlist to add clips">' + I.warn + '<span><b>' + esc(s.name) + ' · NO PLAYLIST OUTPUT</b><small>Its playlist is empty. Add clips</small></span></a>' :
      '<a class="nooutchip onair" href="#/sign/' + s.id + '" title="Open ' + esc(s.name) + '\'s playlist">' + I.check + '<span><b>' + esc(s.name) + ' · ACTIVE PLAYLIST</b><small>' + liveCount + (liveCount === 1 ? ' clip' : ' clips') + ' playing. View playlist</small></span></a>') +
    '<span class="spacer"></span>' +
    '<h2 style="margin:0;font-size:24px;font-weight:700">' + esc(monthName) + '</h2><span class="spacer"></span>' +
    '<button type="button" class="b plain" id="today">today</button><button type="button" class="b sq" id="prev" aria-label="Previous month" style="width:40px;min-height:40px">' + I.left + '</button><button type="button" class="b sq" id="next" aria-label="Next month" style="width:40px;min-height:40px">' + I.right + '</button></div>' +
    '<div class="tbl"><div class="cal"><div class="dows">' + ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(function (x) { return '<div>' + x + '</div>'; }).join('') + '</div>' + weeks + '</div></div></section>' +
    '<section class="card"><h2 class="red">' + esc(s.name) + ' Schedule Interruption</h2>' +

    '<ul class="schednote"><li>Double-click a day on the calendar to schedule a clip.</li><li>Scheduling a clip interrupts the sign\'s regular playback during its days and times.</li><li>Click a clip on the calendar to edit or delete it.</li></ul>' + '</section>', side);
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
        return api(first ? 'PUT' : 'POST', '/api/signs/' + s.id + '/schedules' + (first ? '/' + P.edit : ''), { mediaId: it.m, start: P.a, end: P.b, startTime: st || undefined, endTime: et || undefined, duration: Math.round(+it.d) || 8 }).then(next);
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
  $$('[data-del]').forEach(function (b) { b.onclick = function () { if (!confirm('Remove this from the schedule?')) return; api('DELETE', '/api/signs/' + s.id + '/schedules/' + b.dataset.del).then(function () { toast('Removed'); return refresh(); }).catch(fail); }; });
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
      if (!confirm('Delete ' + ids.length + (ids.length === 1 ? ' clip' : ' clips') + '?\n\n' + names + '\n\nThey will also be removed from every playlist and schedule. This can’t be undone.')) return;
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
    b.onclick = function () { var m = media(b.dataset.del); if (!confirm('Delete "' + m.name + '"? It will also be removed from every playlist and schedule. This can’t be undone.')) return; api('DELETE', '/api/media/' + m.id).then(function () { toast('Deleted'); return refresh(); }).catch(fail); };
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

function users() {
  if (!isAdmin()) { location.hash = '#/dashboard'; return; }
  var roles = Object.keys(RANK).filter(function (r) { return RANK[r] <= RANK[S.me.role]; });
  var rows = S.users.map(function (u) {
    var mine = u.id === S.me.id, higher = RANK[u.role] > RANK[S.me.role];
    return '<tr><td style="white-space:nowrap">' + (higher ? '' : '<button type="button" class="b sm" data-edit="' + u.id + '">' + I.pencil + 'Edit</button> ') + (mine || higher ? '' : '<button type="button" class="b sm danger" data-del="' + u.id + '">' + I.x + 'Delete</button>') + '</td>' +
      '<td>' + esc(u.name) + (mine ? ' <span class="badge">You</span>' : '') + '</td><td>' + esc(u.role) + '</td><td>' + esc(u.email) + '</td><td>' + esc(ago(u.created)) + '</td></tr>';
  }).join('');
  app.innerHTML = page('User Accounts', '', '<section class="card"><div style="margin-bottom:14px"><button type="button" class="b big" id="addU">+ ADD A USER</button></div>' +
    '<div class="tbl"><table><thead><tr><th style="width:190px">Actions</th><th>Name</th><th>Role</th><th>Email</th><th>Member Since</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
    '<p class="muted" style="margin-bottom:0">Contributors manage media, playlists and schedules. Administrators can also add and delete signs, and manage users and Appearance.</p></section>');
  function form(u) {
    var roleSel = '<label class="f">Role<select name="r"' + (u && u.id === S.me.id ? ' disabled' : '') + '>' + roles.map(function (r) { return '<option' + ((u ? u.role : 'Contributor') === r ? ' selected' : '') + '>' + r + '</option>'; }).join('') + '</select></label>';
    return '<h2>' + (u ? 'Edit user' : 'Add a user') + '</h2>' + roleSel + '<label class="f">Name<input name="n" required value="' + esc(u ? u.name : '') + '"></label><label class="f">Email<input type="email" name="e" required value="' + esc(u ? u.email : '') + '"></label>' +
      '<label class="f">' + (u ? 'New password (leave blank to keep)' : 'Password (8+ characters)') + '<input type="password" name="p" minlength="8"' + (u ? '' : ' required') + ' autocomplete="new-password"></label>' +
      '<div class="row"><button class="b" type="submit">' + (u ? 'SAVE' : 'ADD A USER') + '</button><button class="b plain" data-close>CANCEL</button></div>';
  }
  $('#addU').onclick = function () { modal(form(null), function (f, close) { return api('POST', '/api/users', { role: f.r.value, name: f.n.value, email: f.e.value, password: f.p.value }).then(function () { close(); toast('User added'); return refresh(); }); }); };
  $$('[data-edit]').forEach(function (b) { b.onclick = function () { var u = S.users.find(function (x) { return x.id === b.dataset.edit; }); modal(form(u), function (f, close) { var body = { name: f.n.value, email: f.e.value }; if (!f.r.disabled) body.role = f.r.value; if (f.p.value) body.password = f.p.value; return api('PATCH', '/api/users/' + u.id, body).then(function () { close(); toast('Saved'); return refresh(); }); }); }; });
  $$('[data-del]').forEach(function (b) { b.onclick = function () { var u = S.users.find(function (x) { return x.id === b.dataset.del; }); if (!confirm('Delete the account for ' + u.name + '?')) return; api('DELETE', '/api/users/' + u.id).then(function () { toast('User deleted'); return refresh(); }).catch(fail); }; });
}

function appearance() {
  if (!isAdmin()) { location.hash = '#/dashboard'; return; }
  var t = Object.assign({}, S.theme);
  function field(label, key) { return '<label class="row" style="justify-content:space-between;font-weight:700">' + label + '<input type="color" data-k="' + key + '" value="' + esc(t[key]) + '" style="width:56px;height:40px;padding:2px"></label>'; }
  app.innerHTML = page('Appearance', '', '<div class="row" style="align-items:flex-start;gap:24px">' +
    '<div style="flex:1 1 420px;min-width:0"><section class="card"><h2>Logo</h2>' +
    '<div class="logoslot" title="How the logo fits the space at the top of every page">' + (t.logoFile ? '<img class="logoimg" src="/media/' + esc(t.logoFile) + '" alt="Current logo">' : '<span class="muted">Using the text logo</span>') + '</div>' +
    '<div class="row" style="margin:12px 0 4px"><label class="b" style="position:relative">' + I.upload + 'CHOOSE LOGO IMAGE<input type="file" id="logoFile" accept=".png,.jpg,.jpeg,.webp,.gif,image/png,image/jpeg,image/webp,image/gif" style="position:absolute;inset:0;opacity:0;cursor:pointer" aria-label="Choose logo image"></label>' +
    (t.logoFile ? '<button type="button" class="b plain" id="logoText">USE TEXT LOGO</button>' : '') + '</div>' +
    '<p class="muted" style="margin:4px 0 14px;font-size:13px">PNG, JPG, WebP or GIF, up to 5 MB. It\'s sized automatically to fit the top of the page. A wide logo with a see-through background (PNG) looks best.</p>' +
    '<div class="grid"><label class="f">Text logo: top line<input type="text" maxlength="30" data-k="logoTop" value="' + esc(t.logoTop) + '"></label><label class="f">Text logo: bottom line<input type="text" maxlength="40" data-k="logoBottom" value="' + esc(t.logoBottom) + '"></label></div>' +
    '<p class="muted" style="margin:8px 0 0;font-size:13px">The text logo shows when no image is chosen. The words are also read aloud for the image by screen readers.</p></section>' +
    '<section class="card"><h2>Buttons</h2><div style="display:flex;flex-direction:column;gap:12px">' + field('Button color', 'btn') + field('Highlight (stripe) color', 'acc') + field('Button text color', 'btnText') + '</div></section>' +
    '<section class="card"><h2>Text</h2><div style="display:flex;flex-direction:column;gap:12px">' + field('Page title color', 'titleColor') +
    '<div class="row" style="justify-content:space-between;font-weight:700"><span id="fontLbl">Font</span><input type="hidden" data-k="font" id="fontVal" value="' + esc(t.font) + '">' +
    '<div class="fdd"><button type="button" class="fddbtn" id="fontBtn" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="fontLbl fontBtn" style="font-family:' + fontStack(t.font).replace(/"/g, '&quot;') + '"><span id="fontCur">' + esc(t.font) + '</span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>' +
    '<ul class="fddlist" id="fontList" role="listbox" aria-labelledby="fontLbl" tabindex="-1" hidden>' + FONTS.map(function (x) { return '<li role="option" data-font="' + x + '" aria-selected="' + (t.font === x) + '" style="font-family:' + fontStack(x).replace(/"/g, '&quot;') + '">' + x + '</li>'; }).join('') + '</ul></div></div></div></section>' +
    '<div class="row" style="margin-top:16px"><button type="button" class="b big" id="save">SAVE</button><button type="button" class="b plain" id="reset">RESET TO DEFAULTS</button></div></div>' +
    '<section class="card" style="flex:1 1 320px"><h2>Preview</h2><p class="muted" style="margin-top:0">The whole page updates as you change settings. Press SAVE to keep them for everyone.</p>' +
    '<div class="row" style="margin:12px 0"><span class="hb">' + I.menu + '</span><span style="font-size:30px;font-weight:800;color:var(--title)">Dashboard</span></div>' +
    '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px"><span class="tile" style="pointer-events:none"><span class="nm">SIGN 01</span><span class="op">OPEN ›</span></span><span class="tile" style="pointer-events:none"><span class="nm">SIGN 02</span><span class="op">OPEN ›</span></span></div>' +
    '<div style="margin-top:16px"><span class="b">' + I.sync + 'SYNCH NOW</span></div></section></div>');
  function live() { $$('[data-k]').forEach(function (i) { t[i.dataset.k] = i.value; }); applyTheme(t); if ($('.l1')) { $('.l1').textContent = t.logoTop; $('.l2').textContent = t.logoBottom; } }
  $('#logoFile').onchange = function () {
    var f = this.files[0]; this.value = ''; if (!f) return;
    if (f.size > 5 * 1024 * 1024) { toast('The logo must be smaller than 5 MB.', true); return; }
    fetch('/api/theme/logo', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream' }, body: f })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Upload failed'); return j; }); })
      .then(function () { toast('Logo updated'); return refresh(); }).catch(fail);
  };
  FONTS.forEach(loadFont);
  (function () {
    var btn = $('#fontBtn'), list = $('#fontList'), opts = $$('[role=option]', list), idx = Math.max(0, FONTS.indexOf($('#fontVal').value));
    function mark() { opts.forEach(function (o, i) { o.classList.toggle('act', i === idx); }); opts[idx].scrollIntoView({ block: 'nearest' }); list.setAttribute('aria-activedescendant', 'fo' + idx); }
    opts.forEach(function (o, i) { o.id = 'fo' + i; o.onmousemove = function () { idx = i; mark(); }; o.onclick = function () { pick(i); }; });
    function open() { list.hidden = false; btn.setAttribute('aria-expanded', 'true'); idx = Math.max(0, FONTS.indexOf($('#fontVal').value)); mark(); list.focus(); }
    function close(back) { list.hidden = true; btn.setAttribute('aria-expanded', 'false'); if (back) btn.focus(); }
    function pick(i) {
      var f = FONTS[i]; $('#fontVal').value = f; $('#fontCur').textContent = f; btn.style.fontFamily = fontStack(f);
      opts.forEach(function (o, k) { o.setAttribute('aria-selected', k === i); }); close(true); live();
    }
    btn.onclick = function () { list.hidden ? open() : close(true); };
    btn.onkeydown = function (e) { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(); } };
    list.onkeydown = function (e) {
      if (e.key === 'ArrowDown') { idx = Math.min(opts.length - 1, idx + 1); mark(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { idx = Math.max(0, idx - 1); mark(); e.preventDefault(); }
      else if (e.key === 'Home') { idx = 0; mark(); e.preventDefault(); }
      else if (e.key === 'End') { idx = opts.length - 1; mark(); e.preventDefault(); }
      else if (e.key === 'Enter' || e.key === ' ') { pick(idx); e.preventDefault(); }
      else if (e.key === 'Escape' || e.key === 'Tab') { close(e.key === 'Escape'); }
    };
    document.addEventListener('mousedown', function (e) { if (!list.hidden && !e.target.closest('.fdd')) close(false); });
  })();
  if ($('#logoText')) $('#logoText').onclick = function () { if (!confirm('Remove the logo image and go back to the text logo?')) return; api('DELETE', '/api/theme/logo').then(function () { toast('Back to the text logo'); return refresh(); }).catch(fail); };
  $$('[data-k]').forEach(function (i) { i.oninput = live; i.onchange = live; });
  $('#save').onclick = function () { api('PUT', '/api/theme', t).then(function () { toast('Appearance saved'); return refresh(); }).catch(fail); };
  $('#reset').onclick = function () { if (!confirm('Go back to the standard VMG colors and font?')) return; api('PUT', '/api/theme', {}).then(function () { toast('Back to defaults'); return refresh(); }).catch(fail); };
}

// ---------- login ----------
function renderLogin(msg) {
  api('GET', '/api/theme').then(function (t) {
    S.theme = t; applyTheme(t);
    var box = $('.login .logo'); if (!box) return;
    box.className = 'logo' + (t.logoFile ? ' big' : ''); box.style.transform = t.logoFile ? '' : 'scale(1.6)';
    box.innerHTML = logo().replace(/^<a[^>]*>/, '').replace(/<\/a>$/, '');
  }).catch(function () {});
  app.innerHTML = '<div class="login"><div class="logo' + (S.theme && S.theme.logoFile ? ' big' : '') + '" style="' + (S.theme && S.theme.logoFile ? '' : 'transform:scale(1.6)') + '">' + logo().replace(/^<a[^>]*>/, '').replace(/<\/a>$/, '') + '</div>' +
    '<form id="login"><label class="f">Email<input type="email" name="e" required autocomplete="username"></label><label class="f">Password<input type="password" name="p" required autocomplete="current-password"></label>' +
    '<p id="lerr" style="color:#991b1b;margin:0;font-weight:700">' + esc(msg || '') + '</p><button class="b big" type="submit">LOG IN</button></form></div>';
  $('#login').onsubmit = function (e) {
    e.preventDefault(); var f = e.target;
    api('POST', '/api/login', { email: f.e.value, password: f.p.value }).then(function () { return load(); }).then(function () { if (location.hash === '#/logout' || !location.hash) location.hash = '#/dashboard'; render(); })
      .catch(function (err) { $('#lerr').textContent = err.message; });
  };
}

// ---------- router ----------
function render() {
  if (!S.me) return renderLogin();
  var parts = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('/');
  if (location.hash !== lastRoute) { window.scrollTo(0, 0); lastRoute = location.hash; }
  switch (parts[0]) {
    case 'playlists': return playlists();
    case 'sign': return editor(parts[1]);
    case 'calendar': return calendar(parts[1]);
    case 'media': return mediaPage();
    case 'locations': case 'location': location.hash = '#/dashboard'; return;
    case 'users': return users();
    case 'appearance': return appearance();
    case 'logout': return api('POST', '/api/logout').then(function () { S.me = null; location.hash = ''; renderLogin(); });
    default: return dashboard();
  }
}
window.addEventListener('hashchange', function () { if (S.me) { editing = null; if (location.hash.indexOf('#/calendar') !== 0) calPanel = null; render(); } });
// Keep sign online/offline status fresh on the dashboard and playlists.
setInterval(function () { var h = location.hash; if (S.me && (h === '' || h === '#/dashboard' || h === '#/playlists') && !document.querySelector('.ed, .modal, input:focus, select:focus')) refresh(); }, 30000);

load().then(render).catch(function () { renderLogin(); });
})();
