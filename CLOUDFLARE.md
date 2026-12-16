# VMG Scheduler on Cloudflare Pages

The same app as the Mac version, as a Cloudflare Pages project in the **VMG Signage** account.
Every push to `main` on GitHub deploys automatically.

| Part | Cloudflare product | Name |
|---|---|---|
| The pages | Pages (static files in `dist/`) | project **vmg-signage** |
| The app | Pages Functions (`functions/[[path]].js`) | |
| Data: signs, schedules, users, sign-ins | D1 database, binding `DB` | **vmg-signage** |
| Uploaded clips, photos and logos | R2 bucket, binding `FILES` | **vmg-signage-files** |

Settings (bindings, flags, variables) live in `wrangler.toml`. There are no secrets: the main admin
is created on the first visit, and passwords are stored only as salted hashes in D1.

## Pages project settings
- Production branch: `main`
- Build command: `node cloudflare/build.js`
- Build output directory: `dist`

## Address
`signage.vmglive.com`. vmglive.com is in a different Cloudflare account, so its owner adds a CNAME:
`signage` → `vmg-signage.pages.dev` (the exact target is shown under the project's **Custom domains**).

## R2
Until R2 is switched on and the bucket exists, the app runs but can't take uploads. To turn uploads on,
remove the `#` from the three `[[r2_buckets]]` lines in `wrangler.toml` and push.
