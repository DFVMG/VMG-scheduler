# VMG Scheduler on Cloudflare

The same app as the Mac version, running on Cloudflare's Free plan. Cloudflare builds it straight from this
GitHub repository, and every new version pushed to GitHub goes live by itself in a minute or two.

## What runs where

| Part | Cloudflare product | Free allowance |
|---|---|---|
| The app and its data (signs, schedules, users) | Worker + one Durable Object | 100,000 requests a day |
| Uploaded clips, photos and logos | R2 bucket `vmg-scheduler-files` | 10 GB stored |
| The pages themselves | Workers Static Assets | unlimited |

Signs check in every 30 seconds (`PLAYER_POLL` in `wrangler.toml`). Eight signs use about 23,000 requests a day.

## One-time setup (in the Cloudflare dashboard)

1. **Turn on R2:** go to **R2 Object Storage** and turn it on. Cloudflare may ask for a payment card to turn it on, even if you stay inside the free allowance.
   Then create a bucket named exactly `vmg-scheduler-files`.
2. **Connect GitHub:** **Workers & Pages → Create → Import a repository** → pick **DFVMG/VMG-scheduler** →
   keep the settings it fills in → **Deploy**. It reads `wrangler.toml`, so nothing needs typing.
3. **Add the address:** open the new **vmg-scheduler** Worker → **Settings → Domains & Routes → Add → Custom domain**
   → type the address, e.g. `scheduler.yourdomain.com`. The domain must already be on this Cloudflare account.
4. Open the address. The first visit asks you to create the main admin account (there's no default password online).

## Differences from the Mac version

- No **Update App** button: Cloudflare installs each new version from GitHub automatically.
  A page left open shows "A new version is ready. Refresh this page."
- Upload size: up to 1 GB per clip, sent in 50 MB pieces.
- The sign player address is the online address: `https://scheduler.yourdomain.com/player/…`.

## Files

- `wrangler.toml`: the Cloudflare settings.
- `cloudflare/worker.js`: starts the app on Cloudflare.
- `cloudflare/build.js`: prepares the browser files (`dist/`) before each deploy.
- `kit/core/cloudflare.js`: the App Kit's Cloudflare version of `kit/core/server.js`.
- `kit/apps/vmg-scheduler.js`: the VMG part of the app, shared by the Mac and Cloudflare versions.
