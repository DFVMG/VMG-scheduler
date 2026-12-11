# VMG Scheduler (test version)

A new, standalone scheduling app for Veteran Media Group's digital signs, built from scratch. It does not connect to or change the current `vmg1.i-ds.com` site.

It runs on one computer with Node.js and no other installs. Each sign gets its own playlist, calendar and player address, and BrightSign players show that address full-screen.

## Run it

1. Install Node.js (the LTS version) from https://nodejs.org.
2. On a Mac, double-click **Start VMG Scheduler.command**. On any computer you can also run `node server.js` in this folder.
3. Open http://localhost:8080 and sign in with `admin@vmg.local` / `changeme`. Change this password on **User Accounts** right away.

The app saves everything in a `data/` folder next to these files (`data/db.json` and `data/media/`). That folder is ignored by Git and is never uploaded. Delete it to start fresh.

To update: admins press **Update App** at the bottom of Quick Links; it turns red when a new version is out (refresh the page to check right away). It checks this GitHub repository for a newer version, shows what changed, installs it and restarts the app by itself (the start file runs the app through `kit/core/supervise.js`). Your `data/` folder is kept, and the files from before the update are saved in `data/update-backup`. If a new version fails to start, the previous one is put back automatically.

## Connect a BrightSign player

1. Open a sign's playlist page and press **COPY** under "Player address for this sign". It looks like `http://192.168.x.x:8080/player/<token>`.
2. In BrightAuthor:connected or BSN.cloud, make a presentation with one full-screen HTML5 widget set to that address, and publish it to the player.
3. The sign's area starts at the display's upper-left pixel (0, 0) and is the sign's Playlist Dimensions. Each clip is scaled to that width, and its height follows its own shape.
4. The player checks for changes every 10 seconds and keeps showing its last content if the computer goes offline. Add `?debug=1` to the address to see status on screen and a dashed outline around the sign's area.

The player must be on the same network as the computer. Allow `node` through the Mac firewall and keep the computer awake.

## What's in it

| Page | What it does |
| --- | --- |
| Dashboard | Sign buttons showing name, size, orientation and online status. The pencil renames a sign. Quick Links, plus **New Sign** for administrators. |
| Sign playlist | Playlist Dimensions with a Landscape/Vertical toggle, then Queued Media: three clips per line, each with its queue position, running time, an 8-way move handle (drag or arrow keys) and Remove. The queue's total TRT is shown. Below is a Media Explorer with folders, then the player address and **Delete this sign**. The **Notes** button (top right) opens notes, photos and videos for that sign. |
| Playlists | Every sign with Edit, Schedule, Preview, Orientation (display only) and **SYNCH NOW**. |
| Calendar | Month view per sign. Scheduled media replaces the regular playlist on those days. |
| Media Library | Thumbnail cards with type and running-time labels, editable clip names, folder dropdown, drag onto folders to move, multi-select delete, and search across all folders. Home is the base folder and shows no clips. Uploads ask which folder to use, or make a new one. |
| Appearance | Button, highlight, button-text and title colors, font, and a logo image (or text logo) sized to fit automatically. |
| User Accounts | Contributor, Administrator and Super-Admin roles. |

## How it's built

VMG Scheduler is built from the **App Kit** in `kit/`: reusable pieces that other apps can use too. See `kit/README.md`.

| Folder | What's in it |
| --- | --- |
| `kit/core/` | Web server, data file, file storage, sign-in sessions and roles, page frame, Quick Links and menu, buttons, pop-ups |
| `kit/modules/users/` | Sign-in page and User Accounts |
| `kit/modules/appearance/` | Logo, colors and fonts |
| `kit/modules/media-library/` | Media Library page and clip preview |
| `kit/modules/notes/` | Notes, photos and videos for each sign |
| `kit/modules/updater/` | The Update button: install the newest version from GitHub and restart |
| `kit/modules/calendar/` | Calendar and Schedule a Clip, for any kind of target (here: signs) |
| `server.js`, `public/` | What's only VMG: signs, the Dashboard, Playlists, each sign's playlist page, and the BrightSign player |
| `examples/starter-app/` | The smallest app made from the kit, as a starting point for new apps |

- Plain Node.js (`http`, `fs`, `crypto`, `os`) with no dependencies. A JSON file database, scrypt password hashing, 12-hour cookie sessions, role checks on every change, and range requests for video. Uploaded files are named by random ID, and the logo is checked by its actual contents.
- The pages are plain JavaScript with no build step.
- `public/player.html`, `public/player.js`: the full-screen player that BrightSigns load. Each sign's address uses a random 24-character token.

## Known limits of this test version

- One computer only. For daily use it should move to a server with HTTPS and backups.
- Player addresses don't need a login. Anyone with a sign's address can view what that sign shows, but nobody can change anything that way.
- No automated tests yet. Changes are checked by clicking through every page and comparing pictures.
