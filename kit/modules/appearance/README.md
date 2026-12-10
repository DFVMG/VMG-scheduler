# Appearance module

Applies the saved logo, colors and font to every page, and adds the Appearance page (admins only):
logo image or two lines of text, button color, highlight (stripe) color, button text color, page title color,
and a choice of 10 free fonts, each shown in its own lettering.

Server: `app.use(require('./kit/modules/appearance/server'), { defaults: { logoTop: 'MY', logoBottom: 'COMPANY', btn: '#1f2a44', acc: '#d32f2f' } })`

Pages: load `style.css` and `client.js`. Optional: `Kit.appearance.config({ previewHtml: '…a few of your own items for the Preview…', resetText: '…' })`

Data: `db.theme`; the logo image is kept in the files folder. Routes: `GET /api/theme` (public, so the sign-in page has the logo),
`PUT /api/theme`, `POST` / `DELETE /api/theme/logo`.
