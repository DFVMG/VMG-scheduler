// VMG sign player: shows a sign's media full-screen, in a loop.
// Checks the server every 10 seconds; keeps playing the last content if the network drops.
(function () {
  'use strict';
  var token = location.pathname.split('/').pop();
  var CONFIG_URL = '/api/player/' + token;
  var CACHE_KEY = 'vmg-player-' + token;
  var POLL_MS = 10000;
  var showDebug = /[?&]debug=1/.test(location.search);

  var layers = [document.getElementById('a'), document.getElementById('b')];
  var front = 0;
  var items = [];
  var version = null;
  var index = -1;
  var timer = null;
  var lastOk = null;
  var online = true;

  function debug() {
    if (!showDebug) return;
    var d = document.getElementById('debug');
    d.style.display = 'block';
    d.textContent = 'items: ' + items.length + '   showing: ' + (index + 1) + '\nversion: ' + version +
      '\narea: 0,0 to ' + document.getElementById('stage').offsetWidth + ' x ' + document.getElementById('stage').offsetHeight + '\nserver: ' + (online ? 'online' : 'OFFLINE, playing saved content') + '\nlast check: ' + (lastOk ? lastOk.toLocaleTimeString() : '-');
  }

  function showEmpty(name) {
    document.getElementById('emptyName').textContent = name || 'VMG';
    document.getElementById('empty').style.display = 'flex';
    layers.forEach(function (l) { l.className = 'layer'; l.innerHTML = ''; });
  }

  function next() {
    clearTimeout(timer);
    if (!items.length) return;
    document.getElementById('empty').style.display = 'none';
    index = (index + 1) % items.length;
    var item = items[index];
    var back = layers[1 - front];
    back.innerHTML = '';
    var el;
    var advanced = false;
    function advance() { if (!advanced) { advanced = true; next(); } }
    if (item.type === 'video') {
      el = document.createElement('video');
      el.muted = true; el.autoplay = true; el.playsInline = true; el.setAttribute('playsinline', '');
      el.src = item.url;
      el.onended = advance;
      el.onerror = function () { timer = setTimeout(advance, 2000); };
      // A video plays to its end; the duration is a safety limit if it never ends.
      timer = setTimeout(advance, Math.max(item.duration, 600) * 1000);
    } else {
      el = document.createElement('img');
      el.src = item.url;
      el.onerror = function () { clearTimeout(timer); timer = setTimeout(advance, 2000); };
      timer = setTimeout(advance, item.duration * 1000);
    }
    el.alt = item.name || '';
    back.appendChild(el);
    if (el.play) { var pr = el.play(); if (pr && pr.catch) pr.catch(function () {}); }
    back.className = 'layer on';
    layers[front].className = 'layer';
    var old = layers[front];
    setTimeout(function () { if (old.className === 'layer') old.innerHTML = ''; }, 700);
    front = 1 - front;
    // Warm the browser cache for the next item.
    var n = items[(index + 1) % items.length];
    if (n && n.type === 'image') { var pre = new Image(); pre.src = n.url; }
    debug();
  }

  function apply(cfg) {
    var key = cfg.version + '|' + JSON.stringify(cfg.items);
    if (key === version) return;
    var restart = version !== null;
    version = key;
    items = cfg.items || [];
    document.title = (cfg.name || 'Sign') + ' – VMG Player';
    // The sign's area: from pixel (0, 0) at the upper left, the sign's own width and height.
    var stage = document.getElementById('stage');
    if (cfg.width > 0 && cfg.height > 0) { stage.style.width = cfg.width + 'px'; stage.style.height = cfg.height + 'px'; }
    if (showDebug) stage.className = 'outline';
    if (!items.length) { clearTimeout(timer); showEmpty(cfg.name); debug(); return; }
    if (restart || index === -1) { index = -1; next(); }
  }

  function check() {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', CONFIG_URL + '?t=' + Date.now());
    xhr.timeout = 8000;
    xhr.onload = function () {
      if (xhr.status === 200) {
        try {
          var cfg = JSON.parse(xhr.responseText);
          online = true; lastOk = new Date();
          try { localStorage.setItem(CACHE_KEY, xhr.responseText); } catch (e) {}
          if (cfg.poll > 0) POLL_MS = Math.max(5, Math.min(300, cfg.poll)) * 1000;
          apply(cfg);
        } catch (e) {}
      } else { online = false; }
      debug();
    };
    xhr.onerror = xhr.ontimeout = function () { online = false; debug(); };
    xhr.send();
  }

  // Start from saved content right away, so a reboot without network still shows something.
  try { var saved = localStorage.getItem(CACHE_KEY); if (saved) apply(JSON.parse(saved)); } catch (e) {}
  check();
  // How often to check in: the server says (cfg.poll seconds); 10 seconds until it does.
  function loop() { setTimeout(function () { check(); loop(); }, POLL_MS); }
  loop();
})();
