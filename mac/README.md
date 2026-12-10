# VMG Scheduler for Mac

The desktop version of VMG Scheduler: double-click it and it opens in its own window.

This folder holds the app's own parts (launcher, icon, settings). The scheduler itself
(`server.js`, `public/` and `kit/`) is copied into `VMG Scheduler.app/Contents/Resources/app/`
when the app is packaged, so there is only one copy of the scheduler code to update.

To package it by hand:

```bash
mkdir -p "mac/VMG Scheduler.app/Contents/Resources/app"
cp -R server.js public kit "mac/VMG Scheduler.app/Contents/Resources/app/"
```

Needs Node.js on the Mac. Data is kept in `~/Library/Application Support/VMG Scheduler`.
