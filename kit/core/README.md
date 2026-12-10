# Core

Every app needs this. Server side (`server.js`): `createApp()` gives a web server, the JSON data file, file storage served
at `/media/`, sign-in sessions and roles, a router, `/api/state` (each module adds its part) and `/api/version`, and serves
the app's `public/` folder at `/app/` and this kit at `/kit/`.

Browser side (`client.js`, `style.css`): the page frame (logo bar, title bar with the menu, Quick Links), one nav list
for the menu and Quick Links, the router, pop-up forms, messages, the buttons with their glass sheen, cards, tables and forms.

See ../README.md for how to use it.
