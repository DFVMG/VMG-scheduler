// Starter app, browser side: one page of its own (Home), plus the kit's pages.
(function () {
'use strict';
var K = Kit, S = K.S, I = K.I, esc = K.esc, $ = K.$;
I.screen = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>';

K.nav({ id: 'home', label: 'Home', href: '#/home', icon: I.home, order: 10, hideOn: ['home'] });
K.route('home', function () {
  var rows = S.screens.map(function (s) { return '<tr><td><b>' + esc(s.name) + '</b></td><td>' + s.schedules.length + ' scheduled</td><td><a class="b sm" href="#/calendar/' + s.id + '">CALENDAR</a></td></tr>'; }).join('');
  K.app.innerHTML = K.page('Home', '', '<section class="card"><div class="row" style="margin-bottom:14px"><button type="button" class="b" id="add">' + I.plus + 'ADD A SCREEN</button></div>' +
    '<div class="tbl"><table><thead><tr><th>Screen</th><th>Calendar</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div></section>');
  $('#add').onclick = function () {
    K.modal('<h2>New screen</h2><label class="f">Name<input name="n" required maxlength="40"></label><div class="row"><button class="b" type="submit">ADD</button><button class="b plain" data-close>CANCEL</button></div>',
      function (f, close) { return K.api('POST', '/api/screens', { name: f.n.value }).then(function () { close(); K.toast('Screen added'); return K.refresh(); }); });
  };
});

K.calendar.config({ word: 'screen', api: '/api/screens/', icon: I.screen, targets: function () { return S.screens; } });
K.start({ name: 'Starter App', version: '1', home: 'home', homeLabel: 'Home', logoTop: 'STARTER', logoBottom: 'APP' });
})();
