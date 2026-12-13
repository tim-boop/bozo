# README screenshots

`npm run screenshots` regenerates the eight images in `docs/readme/` from the
real screens, in a headless browser. Four pages, each in dark (mustard) and
light (rust), laid out as two rows of four in the root README. No phone,
emulator or APK is involved.

```bash
npm run screenshots          # write the images
npm run screenshots -- --check   # compare, do not write
npm run screenshots -- --keep    # keep the export and raw captures
```

First run after a clean clone needs `npm ci` and `npx playwright install
chromium`.

## How it works

1. `run.mjs` exports the app with `EXPO_PUBLIC_SCREENSHOT_MODE=1` and serves the
   static web bundle on localhost.
2. `metro.js` swaps the native-only imports for the stubs in `stubs/` and
   replaces `make-reader` with `fixtures.ts` data. Shipping builds never evaluate
   this branch.
3. The browser is pinned to `NOW` in `fixtures.ts`, seeded through localStorage
   (AsyncStorage's web implementation), and captured at Pixel 7 metrics
   (412×915 dp at 2.625×).
4. Every edge pixel is asserted against the page's paper/ink background. A
   status bar, notch, gutter or other phone chrome fails the run.

## Add a screen

Add two entries to `SHOTS` in `run.mjs`, one dark with the mustard accent and
one light with rust, each with the real route and a string that only appears
once the screen's data has loaded. Keep the file names in `docs/readme/` and the
alt text in the root `README.md` unchanged unless the layout changed too.

If the route imports a native-only module, alias it in `metro.js` and add a
small stub in `stubs/`. Do not fork the screen into a second implementation.

## Add fake data

Edit `fixtures.ts`. It is the single source for every image: one persona, one
week, one clock. Keep it deterministic — no `Math.random()`, no network, no
dates relative to the wall clock.

Rules:

- Invent every name, email, calendar, event, note and transcript.
- Only reserved domains (`*.example`); never a real address.
- Never copy a string from a device, a backup, git history, an old screenshot or
  `/tmp`.
- If you add a new storage key, seed it in `storageFor()` in `run.mjs`.
- The heatmap year is the exception to "one week": `fixtures.ts` builds it from
  seeded `noise()` over the day index, never `Math.random()`. It has to look
  lived in - quiet weeks, short bursts, one to four notes on an active day - not
  a uniform band. Change `HISTORY_SEED` to reroll the year, then rerun the
  screenshots.

Remember: every string here is public as soon as it is committed.
