// App Kit core, browser side. Plain JavaScript, no build step.
// Load this first, then each module's client.js, then your app's own script, then call Kit.start().
//
//   Kit.nav({ id: 'reports', label: 'Reports', href: '#/reports', icon: Kit.I.list, group: 'CONTENT MANAGEMENT', order: 35 });
//   Kit.route('reports', function (parts) { Kit.app.innerHTML = Kit.page('Reports', '', '<section class="card">…</section>'); });
//   Kit.start({ version: '1', home: 'dashboard', name: 'My App' });
(function () {
'use strict';

var K = window.Kit = {};
var S = K.S = { me: null };                       // everything /api/state returned; modules read it
var RANK = K.RANK = { 'Contributor': 1, 'Administrator': 2, 'Super-Admin': 3 };
K.app = document.getElementById('app');
K.cfg = { name: 'App', version: '1', home: 'dashboard', logoTop: 'MY APP', logoBottom: '' };

// ---------- helpers ----------
var esc = K.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var $ = K.$ = function (sel, root) { return (root || document).querySelector(sel); };
var $$ = K.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
var isAdmin = K.isAdmin = function () { return S.me && RANK[S.me.role] >= 2; };
K.can = function (role) { return S.me && RANK[S.me.role] >= RANK[role || 'Contributor']; };
K.ago = function (iso) {
  var d = (Date.now() - Date.parse(iso)) / 1000;
  if (d < 60) return 'just now'; if (d < 3600) return Math.floor(d / 60) + ' min ago';
  if (d < 86400) return Math.floor(d / 3600) + ' hours ago'; if (d < 86400 * 60) return Math.floor(d / 86400) + ' days ago';
  return new Date(iso).toLocaleDateString();
};
K.initials = function (n) { return String(n || '?').split(/\s+/).map(function (w) { return w[0]; }).join('').slice(0, 2).toUpperCase(); };

var toastTimer;
var toast = K.toast = function (msg, err) {
  var t = $('#toast'); t.textContent = msg; t.className = err ? 'err' : ''; t.style.display = 'block';
  clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.style.display = 'none'; }, err ? 5000 : 2200);
};
var api = K.api = function (method, url, body, opts) {
  opts = opts || {};
  return fetch(url, {
    method: method, credentials: 'same-origin',
    headers: body !== undefined && !opts.raw ? { 'Content-Type': 'application/json' } : (opts.headers || {}),
    body: body === undefined ? undefined : (opts.raw ? body : JSON.stringify(body)),
  }).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (j) {
      if (r.status === 401 && url !== '/api/login') { S.me = null; K.renderLogin(); throw new Error('Please sign in.'); }
      if (!r.ok) throw new Error(j.error || 'Something went wrong.');
      return j;
    });
  });
};
var fail = K.fail = function (e) { toast(e.message || String(e), true); };

// ---------- data ----------
// load() refreshes K.S in place, so every module keeps the same object.
var load = K.load = function () {
  return api('GET', '/api/state').then(function (st) {
    Object.keys(S).forEach(function (k) { delete S[k]; });
    Object.assign(S, st);
    hooks.loaded.forEach(function (fn) { fn(S); });
  });
};
// K.upload(base, file, query, onProgress(0..1)) → Promise of the server's answer.
// Small files go in one request; big ones in 50 MB pieces (Cloudflare takes at most 100 MB per request).
// The server side is app.uploads(base, …) in kit/core/app.js.
K.upload = function (base, file, query, onProgress) {
  var type = file.type || 'application/octet-stream', SINGLE = 90 * 1024 * 1024;
  var q = Object.keys(query || {}).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(query[k]); }).join('&');
  var addr = function (path, more) { var all = [q, more].filter(Boolean).join('&'); return base + path + (all ? '?' + all : ''); };
  var tell = onProgress || function () {};
  function send(method, url, body, ctype, done0, share) {
    return new Promise(function (resolve, reject) {
      var x = new XMLHttpRequest();
      x.open(method, url); x.setRequestHeader('Content-Type', ctype);
      x.upload.onprogress = function (e) { if (e.lengthComputable) tell(done0 + (e.loaded / e.total) * share); };
      x.onload = function () {
        var j = null; try { j = JSON.parse(x.responseText); } catch (e) {}
        if (x.status >= 200 && x.status < 300) return resolve(j);
        reject(new Error((j && j.error) || (x.status === 413 ? 'That file is too big.' : 'Upload failed')));
      };
      x.onerror = function () { reject(new Error('Upload failed. Check the internet connection and try again.')); };
      x.send(body);
    });
  }
  if (file.size <= SINGLE) return send('POST', addr(''), file, type, 0, 1);
  return send('POST', addr('/start', 'type=' + encodeURIComponent(type) + '&size=' + file.size), '', 'text/plain', 0, 0).then(function (s) {
    var parts = [], count = Math.ceil(file.size / s.partSize), n = 0;
    var who = 'uploadId=' + encodeURIComponent(s.uploadId) + '&file=' + encodeURIComponent(s.file);
    function next() {
      if (n >= count) return send('POST', addr('/finish', who + '&type=' + encodeURIComponent(type)), JSON.stringify({ parts: parts }), 'application/json', 1, 0);
      var piece = file.slice(n * s.partSize, (n + 1) * s.partSize), num = n + 1;
      return send('PUT', base + '/part?' + who + '&n=' + num, piece, 'application/octet-stream', n / count, 1 / count)
        .then(function (r) { parts.push({ partNumber: r.partNumber, etag: r.etag }); n++; return next(); });
    }
    return next();
  });
};
K.refresh = function () { return load().then(render).catch(function (e) { if (S.me) fail(e); }); };

// ---------- icons (modules add their own with Object.assign(Kit.I, {...})) ----------
K.I = {
  warn: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/></svg>',
  play: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"/></svg>',
  trash: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>',
  menu: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  pencil: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg>',
  x: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>',
  upload: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>',
  up: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>',
  down: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  left: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  right: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 6h12M4 12h12M4 18h8"/><path d="M18 14v6l4-3z"/></svg>',
};
var I = K.I;

// ---------- navigation: one list feeds the menu and the Quick Links ----------
// item: { id, label, href (text or function), icon, group, order, admin, hideOn: [sections], showOn: [sections],
//         sections: [route names that count as this item's page], button: true (a button with id=item.id),
//         cls: function () { return 'add' } (a button's look), tip: function () { return '…' } (a button's tooltip) }
var navItems = [];
K.nav = function (item) { navItems = navItems.filter(function (x) { return x.id !== item.id; }).concat(item); navItems.sort(function (a, b) { return (a.order || 50) - (b.order || 50); }); };
function hrefOf(x) { return typeof x.href === 'function' ? x.href() : x.href; }
function sectionOf(x) { var h = hrefOf(x) || ''; return (h.split('/')[1] || x.id); }
function currentSection() {
  var here = (location.hash || '#/' + K.cfg.home).split('/')[1] || K.cfg.home;
  var owner = navItems.find(function (x) { return x.sections && x.sections.indexOf(here) >= 0; });
  return owner ? sectionOf(owner) : here;
}
function visible(x) { return !x.admin || isAdmin(); }

// ---------- layout ----------
var logo = K.logo = function () {
  var t = S.theme || {};
  var top = t.logoTop || K.cfg.logoTop, bottom = t.logoTop ? (t.logoBottom || '') : K.cfg.logoBottom;
  if (t.logoFile) return '<a class="logo" href="#/' + K.cfg.home + '" aria-label="' + esc(K.cfg.homeLabel || 'Home') + '"><img class="logoimg" src="/media/' + esc(t.logoFile) + '" alt="' + esc(((top || '') + ' ' + (bottom || '')).trim() || 'Logo') + '"></a>';
  return '<a class="logo" href="#/' + K.cfg.home + '" aria-label="' + esc(K.cfg.homeLabel || 'Home') + '"><svg width="26" height="30" viewBox="0 0 26 30" aria-hidden="true"><path d="M2 3 L13 14 L24 3 M2 11 L13 22 L24 11 M5 22 L13 29 L21 22" fill="none" stroke="var(--acc)" stroke-width="3" stroke-linejoin="round"/></svg>' +
    '<span><span class="l1">' + esc(top) + '</span><span class="l2">' + esc(bottom) + '</span></span></a>';
};
function hamburger() {
  var html = '', group = null;
  navItems.filter(function (x) { return visible(x) && !x.button && !x.menuHidden; }).forEach(function (x) {
    if ((x.group || null) !== group) { group = x.group || null; if (group) html += '<div class="mh">' + esc(group) + '</div>'; }
    html += '<a href="' + esc(hrefOf(x)) + '">' + esc(x.label) + '</a>';
  });
  return '<details class="menu"><summary class="hb" aria-label="Open menu">' + I.menu + '</summary><div class="drop">' + html +
    '<div class="me"><span class="av">' + esc(K.initials(S.me.name)) + '</span><span>' + esc(S.me.name) + '<br><span class="muted" style="font-weight:400;font-size:12px">' + esc(S.me.role) + '</span></span></div>' +
    '<a href="#/logout">Log Out</a></div></details>';
}
function quickLinks() {
  var section = currentSection();
  return '<aside class="quick" aria-label="Quick links"><h2>QUICK LINKS</h2>' + navItems.filter(function (x) {
    return visible(x) && !(x.hideOn && x.hideOn.indexOf(section) >= 0) && !(x.showOn && x.showOn.indexOf(section) < 0);
  }).map(function (x) {
    if (x.button) { var cls = x.cls ? x.cls() : 'add', tip = x.tip ? x.tip() : ''; return '<button type="button" class="qb ' + esc(cls) + '" id="' + esc(x.id) + '"' + (tip ? ' title="' + esc(tip) + '" aria-label="' + esc(x.label + ': ' + tip) + '"' : '') + '>' + (x.icon || '') + '<span>' + esc(x.label) + '</span></button>'; }
    var on = sectionOf(x) === section;
    return '<a class="qb' + (on ? ' on' : '') + '" href="' + esc(hrefOf(x)) + '"' + (on ? ' aria-current="page"' : '') + '>' + (x.icon || '') + '<span>' + esc(x.label) + '</span></a>';
  }).join('') + '</aside>';
}
// page(title, small text after the title (HTML), body HTML, side panel HTML in place of Quick Links)
K.page = function (title, sub, body, side) {
  return '<header class="top"><div class="in">' + logo() + '</div></header>' +
    '<div class="titlebar"><div class="in">' + hamburger() + '<h1>' + esc(title) + '</h1>' + (sub ? '<span class="sub">' + sub + '</span>' : '') + '</div></div>' +
    '<main><div class="withq">' + (side || quickLinks()) + '<div class="pbody">' + body + '</div></div></main>';
};

// ---------- pop-up form ----------
K.modal = function (html, onSubmit) {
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
};

// ---------- hooks ----------
var hooks = { loaded: [], leave: [] };
K.onLoad = function (fn) { hooks.loaded.push(fn); };          // after every /api/state load
K.onRouteChange = function (fn) { hooks.leave.push(fn); };    // fn(newHash) when the page address changes

// ---------- router ----------
var routes = {};
K.route = function (name, fn) { routes[name] = fn; };
K.renderLogin = function () { K.app.innerHTML = '<p style="padding:40px">Add the users module to sign in.</p>'; };
var lastRoute = null;
var render = K.render = function () {
  if (!S.me) return K.renderLogin();
  var parts = (location.hash.replace(/^#\/?/, '') || K.cfg.home).split('/');
  if (location.hash !== lastRoute) { window.scrollTo(0, 0); lastRoute = location.hash; }
  var fn = routes[parts[0]];
  if (typeof fn === 'string') { location.hash = fn; return; }   // a redirect
  return (fn || routes[K.cfg.home])(parts);
};
window.addEventListener('hashchange', function () { if (S.me) { hooks.leave.forEach(function (fn) { fn(location.hash); }); render(); } });

// ---------- start ----------
K.start = function (cfg) {
  Object.assign(K.cfg, cfg || {});
  // If new files were unzipped while the old app was still running, the server is out of date: say so plainly.
  fetch('/api/version', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : {}; }).then(function (j) { if (j.version !== K.cfg.version) showRestart(j.platform); }).catch(function () {});
  load().then(render).catch(function () { K.renderLogin(); });
};
function showRestart(platform) {
  if (document.getElementById('restartBar')) return;
  var d = document.createElement('div'); d.id = 'restartBar'; d.setAttribute('role', 'alert');
  // Online (Cloudflare) a new version is live for everyone at once: refreshing the page is enough.
  if (platform === 'cloudflare') d.innerHTML = '<b>A new version is ready.</b> Refresh this page to use it.';
  else d.innerHTML = K.cfg.restartHtml || '<b>Restart needed:</b> ' + esc(K.cfg.name) + ' was updated while it was running. Close the window running it, then start it again.';
  document.body.insertBefore(d, document.body.firstChild);
}
})();
