// Appearance module, browser side: applies the saved colors and font to every page,
// and the Appearance page (admins only) to change the logo, colors and font.
//   Kit.appearance.config({ previewHtml: '...a few of your app's own items, shown in the Preview...' })
(function () {
'use strict';
var K = window.Kit, S = K.S, I = K.I, esc = K.esc, $ = K.$, $$ = K.$$, api = K.api, toast = K.toast, fail = K.fail;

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
var cfg = { previewHtml: '', resetText: 'Go back to the standard colors and font?' };
K.appearance = { apply: applyTheme, FONTS: FONTS, fontStack: fontStack, config: function (o) { Object.assign(cfg, o); } };
K.onLoad(function (st) { if (st.theme) applyTheme(st.theme); });

Object.assign(I, {
  palette: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.7-.8 1.7-1.6 0-.5-.2-.8-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.6 1.7-1.6H16a5 5 0 0 0 5-5c0-4-4-7.4-9-7.4z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10.5" cy="7.5" r="1.2"/><circle cx="15" cy="7.5" r="1.2"/></svg>',
});
K.nav({ id: 'appearance', label: 'Appearance', href: '#/appearance', icon: I.palette, group: 'SETTINGS', admin: true, order: 80 });

K.route('appearance', function () {
  if (!K.isAdmin()) { location.hash = '#/' + K.cfg.home; return; }
  var t = Object.assign({}, S.theme);
  function field(label, key) { return '<label class="row" style="justify-content:space-between;font-weight:700">' + label + '<input type="color" data-k="' + key + '" value="' + esc(t[key]) + '" style="width:56px;height:40px;padding:2px"></label>'; }
  K.app.innerHTML = K.page('Appearance', '', '<div class="row" style="align-items:flex-start;gap:24px">' +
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
    '<div class="row" style="margin:12px 0"><span class="hb">' + I.menu + '</span><span style="font-size:30px;font-weight:800;color:var(--title)">' + esc(K.cfg.homeLabel || 'Home') + '</span></div>' +
    (cfg.previewHtml || '<div class="row"><span class="b">' + I.plus + 'A BUTTON</span><span class="b plain">ANOTHER</span></div>') + '</section></div>');
  function live() { $$('[data-k]').forEach(function (i) { t[i.dataset.k] = i.value; }); applyTheme(t); if ($('.l1')) { $('.l1').textContent = t.logoTop; $('.l2').textContent = t.logoBottom; } }
  $('#logoFile').onchange = function () {
    var f = this.files[0]; this.value = ''; if (!f) return;
    if (f.size > 5 * 1024 * 1024) { toast('The logo must be smaller than 5 MB.', true); return; }
    fetch('/api/theme/logo', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream' }, body: f })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Upload failed'); return j; }); })
      .then(function () { toast('Logo updated'); return K.refresh(); }).catch(fail);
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
  if ($('#logoText')) $('#logoText').onclick = function () { if (!confirm('Remove the logo image and go back to the text logo?')) return; api('DELETE', '/api/theme/logo').then(function () { toast('Back to the text logo'); return K.refresh(); }).catch(fail); };
  $$('[data-k]').forEach(function (i) { i.oninput = live; i.onchange = live; });
  $('#save').onclick = function () { api('PUT', '/api/theme', t).then(function () { toast('Appearance saved'); return K.refresh(); }).catch(fail); };
  $('#reset').onclick = function () { if (!confirm(cfg.resetText)) return; api('PUT', '/api/theme', {}).then(function () { toast('Back to defaults'); return K.refresh(); }).catch(fail); };
});
})();
