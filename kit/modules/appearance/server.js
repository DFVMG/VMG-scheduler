// Appearance module: the app's logo (image or two lines of text), button and title colors, and font.
//
//   await app.use(require('./kit/modules/appearance/server'), { defaults: { logoTop: 'MY', logoBottom: 'COMPANY' } });

'use strict';

// The fonts offered. All are free web fonts, so every computer shows them the same.
const FONTS = ['Nunito', 'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Poppins', 'Inter', 'Oswald', 'Raleway', 'Merriweather'];
const BASE = { btn: '#1f2a44', acc: '#d32f2f', btnText: '#ffffff', titleColor: '#d32f2f', font: 'Nunito', logoTop: 'MY APP', logoBottom: '' };

// What kind of image a file really is, from its first bytes (not the name the browser gave it).
function sniffImage(b) {
  const ascii = (a, z) => String.fromCharCode(...b.subarray(a, z));
  if (b.length > 8 && b[0] === 0x89 && ascii(1, 4) === 'PNG') return '.png';
  if (b.length > 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return '.jpg';
  if (b.length > 6 && ascii(0, 4) === 'GIF8') return '.gif';
  if (b.length > 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return '.webp';
  return null;
}
const TYPE = { '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };

module.exports = {
  name: 'appearance',
  FONTS, sniffImage,
  setup(app, o = {}) {
    const { send, readJSON, readBytes, str, id } = app;
    const DEF = { ...BASE, ...(o.defaults || {}) };
    app.defaults({ theme: () => ({ ...DEF }) });
    app.state(() => ({ theme: app.db.theme }));

    // Public: the sign-in page shows the logo and colors before anyone signs in.
    app.route('GET', '/api/theme', () => send(200, app.db.theme), { auth: 'public' });
    app.route('PUT', '/api/theme', async req => {
      const b = await readJSON(req);
      const hex = v => /^#[0-9a-fA-F]{6}$/.test(v || '') ? v : null;
      app.db.theme = {
        btn: hex(b.btn) || DEF.btn, acc: hex(b.acc) || DEF.acc, btnText: hex(b.btnText) || DEF.btnText,
        titleColor: hex(b.titleColor) || DEF.titleColor,
        font: FONTS.includes(b.font) ? b.font : 'Nunito',
        logoTop: str(b.logoTop, 30) || DEF.logoTop, logoBottom: str(b.logoBottom, 40),
        logoFile: app.db.theme.logoFile || null,
      };
      app.save(); return send(200, app.db.theme);
    }, { role: 'Administrator' });
    // Logo image: uploading one replaces the text logo; deleting it goes back to the text.
    app.route('POST', '/api/theme/logo', async req => {
      let buf;
      try { buf = await readBytes(req, 5 * 1024 * 1024); } catch { return send(400, { error: 'The logo must be smaller than 5 MB.' }); }
      if (!buf.length) return send(400, { error: 'That file is empty.' });
      const ext = sniffImage(buf);
      if (!ext) return send(400, { error: 'That file isn’t a PNG, JPG, WebP or GIF image. If it came from a design program, export it again as PNG.' });
      const file = id(12) + ext;
      await app.files.put(file, new Blob([buf]).stream(), { type: TYPE[ext], max: 5 * 1024 * 1024 });
      const old = app.db.theme.logoFile;
      app.db.theme = { ...app.db.theme, logoFile: file };
      if (old) await app.files.remove(old);
      app.save(); return send(200, app.db.theme);
    }, { role: 'Administrator' });
    app.route('DELETE', '/api/theme/logo', async () => {
      const old = app.db.theme.logoFile;
      app.db.theme = { ...app.db.theme, logoFile: null };
      if (old) await app.files.remove(old);
      app.save(); return send(200, app.db.theme);
    }, { role: 'Administrator' });
  },
};
