// Updater module, browser side: an Update button at the bottom of Quick Links (admins only).
// It checks for a newer version, lists what changed, installs it and reloads the page when the app is back.
(function () {
'use strict';
var K = window.Kit, S = K.S, I = K.I, esc = K.esc, $ = K.$, api = K.api, toast = K.toast;

Object.assign(I, {
  update: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v5h-5"/><path d="M12 8v5l3 2"/></svg>',
});
function ready() { return !!(S.update && S.update.available); }
K.nav({ id: 'kitUpdate', label: 'Update App', icon: I.update, button: true, admin: true, order: 100, menuHidden: true,
  cls: function () { return ready() ? 'add' : 'idle'; },
  tip: function () { return ready() ? 'A new version is ready' : 'No new version right now'; } });
// Keep the button's color current on an open page: ask the app what it last found, every 5 minutes.
function paint() {
  var b = document.getElementById('kitUpdate'); if (!b) return;
  b.className = 'qb ' + (ready() ? 'add' : 'idle');
  var tip = ready() ? 'A new version is ready' : 'No new version right now';
  b.title = tip; b.setAttribute('aria-label', 'Update App: ' + tip);
}
// Opening or refreshing a page checks GitHub right away.
var firstLook = true;
K.onLoad(function () { if (!firstLook || !K.isAdmin()) return; firstLook = false; api('GET', '/api/update/status?fresh=1').then(function (u) { S.update = u; paint(); }).catch(function () {}); });
setInterval(function () { if (K.isAdmin()) api('GET', '/api/update/status').then(function (u) { S.update = u; paint(); }).catch(function () {}); }, 5 * 60 * 1000);

function box(html) {
  var w = $('#updBox');
  if (!w) {
    w = document.createElement('div'); w.id = 'updBox'; w.className = 'modal updbox'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true'); w.setAttribute('aria-label', 'Update');
    document.body.appendChild(w);
    w.addEventListener('click', function (e) { if (e.target === w && !w.dataset.busy) close(); });
    document.addEventListener('keydown', function k(e) { if (e.key === 'Escape' && !w.dataset.busy) { close(); document.removeEventListener('keydown', k); } });
  }
  w.innerHTML = '<div class="box">' + html + '</div>';
  var b = w.querySelector('.b:not([disabled])'); if (b) b.focus();
  return w;
}
function close() { var w = $('#updBox'); if (w) w.remove(); var b = $('#kitUpdate'); if (b) b.focus(); }
function fmt(d) { return d ? new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : ''; }
var head = function (t) { return '<h2 class="red">' + esc(t) + '</h2>'; };
var okBtn = '<div class="evbtns"><button type="button" class="b plain" data-x>OK</button></div>';
function wire(w) { var x = w.querySelector('[data-x]'); if (x) x.onclick = close; }

function check() {
  var w = box(head('Update App') + '<p class="upd-step"><span class="spin" aria-hidden="true"></span>Checking for a newer version…</p>');
  api('GET', '/api/update').then(function (r) {
    S.update = { available: !!r.available, latest: r.latest }; paint();
    if (!r.available) { wire(box(head('You’re up to date') + '<p>This is the newest version of ' + esc(K.cfg.name) + ' <span class="muted">(' + esc(r.current) + ')</span>.</p>' + okBtn)); return; }
    var list = (r.changes || []).map(function (c) { return '<li><b>' + esc(c.title) + '</b>' + (c.date ? ' <span class="muted">' + esc(fmt(c.date)) + '</span>' : '') + '</li>'; }).join('');
    w = box(head('A new version is ready') +
      '<p style="margin:0">Version <b>' + esc(r.latest) + '</b> <span class="muted">(you have ' + esc(r.current) + ')</span></p>' +
      (list ? '<div class="upd-what"><span>What’s new</span><ul>' + list + '</ul></div>' : '') +
      '<p class="muted" style="margin:0;font-size:13px">Your clips, signs, schedules, notes, users and settings are kept. ' + (r.supervised ? 'The app restarts by itself and this page reloads in a few seconds.' : 'After it’s installed, close the window running the app and start it again.') + '</p>' +
      '<div class="evbtns"><button type="button" class="b danger" id="updGo">' + I.update + 'UPDATE NOW</button><button type="button" class="b plain" data-x>LATER</button></div>');
    wire(w);
    $('#updGo').onclick = function () { install(r); };
  }).catch(function (e) { wire(box(head('Couldn’t check for updates') + '<p>' + esc(e.message) + '</p>' + okBtn)); });
}

function install(r) {
  var w = box(head('Updating…') + '<p class="upd-step"><span class="spin" aria-hidden="true"></span>Downloading and installing version ' + esc(r.latest) + '. Please don’t close this page.</p>');
  w.dataset.busy = '1';
  api('POST', '/api/update').then(function (res) {
    if (!res.installed) { delete w.dataset.busy; wire(box(head('You’re up to date') + '<p>Nothing to install.</p>' + okBtn)); return; }
    if (!res.restarting) { delete w.dataset.busy; wire(box(head('Installed: one more step') + '<p>Version ' + esc(res.version) + ' is installed. Close the window running ' + esc(K.cfg.name) + ' and start it again to finish.</p>' + okBtn)); return; }
    box(head('Restarting…') + '<p class="upd-step"><span class="spin" aria-hidden="true"></span>Version ' + esc(res.version) + ' is installed. The app is restarting; this page reloads by itself.</p>');
    var tries = 0, wentDown = false;
    (function wait() {
      tries++;
      fetch('/api/version', { cache: 'no-store' }).then(function (x) { return x.json(); }).then(function (j) {
        // Back on the new version: done. Back on the old one after a restart: the update was undone (the page says so).
        if (j.version === res.version || (wentDown && j.version === r.current)) { location.reload(); return; }
        throw new Error('not yet');
      }, function (e) { wentDown = true; throw e; }).catch(function () {
        if (tries < 60) setTimeout(wait, 1000);
        else { delete w.dataset.busy; wire(box(head('Still restarting') + '<p>The app is taking longer than usual. Wait a moment, then reload this page.</p>' + okBtn)); }
      });
    })();
  }).catch(function (e) { delete w.dataset.busy; wire(box(head('The update wasn’t installed') + '<p>' + esc(e.message) + '</p><p class="muted" style="font-size:13px">Nothing was changed. You can keep using the app.</p>' + okBtn)); });
}

// The Quick Links button, on every page
document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('#kitUpdate'); if (b) check(); });
// If a bad update was undone, say so once.
K.onLoad(function (st) {
  if (!st.updateRolledBack || K._rbShown) return; K._rbShown = true;
  setTimeout(function () {
    wire(box(head('The last update was undone') + '<p>The new version didn’t start, so the previous version was put back. Everything is working as before.</p>' + okBtn));
    api('POST', '/api/update/dismiss').catch(function () {});
  }, 300);
});
})();
