// Appearance module: the app's logo (image or two lines of text), button and title colors, and font.
//
//   app.use(require('./kit/modules/appearance/server'), { defaults: { logoTop: 'MY', logoBottom: 'COMPANY' } });

'use strict';
const fs = require('fs');
const path = require('path');

// The fonts offered. All are free web fonts, so every computer shows them the same.
const FONTS = ['Nunito', 'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Poppins', 'Inter', 'Oswald', 'Raleway', 'Merriweather'];
const BASE = { btn: '#1f2a44', acc: '#d32f2f', btnText: '#ffffff', titleColor: '#d32f2f', font: 'Nunito', logoTop: 'MY APP', logoBottom: '' };

function sniffImage(b) {
  if (b.length > 8 && b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') return '.png';
  if (b.length > 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return '.jpg';
  if (b.length > 6 && b.toString('latin1', 0, 4) === 'GIF8') return '.gif';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return '.webp';
  return null;
}

module.exports = {
  name: 'appearance',
  FONTS, sniffImage,
  setup(app, o = {}) {
    const { send, readJSON, readBody, str, id } = app;
    const DEF = { ...BASE, ...(o.defaults || {}) };
    app.defaults({ theme: () => ({ ...DEF }) });
    app.state(() => ({ theme: app.db.theme }));
    const removeFile = f => { if (f) { try { fs.unlinkSync(path.join(app.filesDir, f)); } catch {} } };

    // Public: the sign-in page shows the logo and colors before anyone signs in.
    app.route('GET', '/api/theme', (req, res) => send(res, 200, app.db.theme), { auth: 'public' });
    app.route('PUT', '/api/theme', async (req, res) => {
      const b = await readJSON(req);
      const hex = v => /^#[0-9a-fA-F]{6}$/.test(v || '') ? v : null;
      app.db.theme = {
        btn: hex(b.btn) || DEF.btn, acc: hex(b.acc) || DEF.acc, btnText: hex(b.btnText) || DEF.btnText,
        titleColor: hex(b.titleColor) || DEF.titleColor,
        font: FONTS.includes(b.font) ? b.font : 'Nunito',
        logoTop: str(b.logoTop, 30) || DEF.logoTop, logoBottom: str(b.logoBottom, 40),
        logoFile: app.db.theme.logoFile || null,
      };
      app.save(); return send(res, 200, app.db.theme);
    }, { role: 'Administrator' });
    // Logo image: uploading one replaces the text logo; deleting it goes back to the text.
    app.route('POST', '/api/theme/logo', async (req, res) => {
      let buf;
      try { buf = await readBody(req, 5 * 1024 * 1024); } catch { return send(res, 400, { error: 'The logo must be smaller than 5 MB.' }); }
      if (!buf.length) return send(res, 400, { error: 'That file is empty.' });
      // Go by what the file actually contains, not the label the browser gave it.
      const ext = sniffImage(buf);
      if (!ext) return send(res, 400, { error: 'That file isn’t a PNG, JPG, WebP or GIF image. If it came from a design program, export it again as PNG.' });
      const file = id(12) + ext;
      fs.writeFileSync(path.join(app.filesDir, file), buf);
      const old = app.db.theme.logoFile;
      app.db.theme = { ...app.db.theme, logoFile: file };
      removeFile(old);
      app.save(); return send(res, 200, app.db.theme);
    }, { role: 'Administrator' });
    app.route('DELETE', '/api/theme/logo', (req, res) => {
      const old = app.db.theme.logoFile;
      app.db.theme = { ...app.db.theme, logoFile: null };
      removeFile(old);
      app.save(); return send(res, 200, app.db.theme);
    }, { role: 'Administrator' });
  },
};
