# README hero

`npm run hero` regenerates `docs/readme/hero.png` from the original hero's
composition, using the app's own tokens, typefaces and fixture data. Chromium is
the renderer, same as `tools/screens`.

```bash
npm run hero                       # write docs/readme/hero.png (Ink)
npm run hero -- --check            # compare without writing
npm run hero -- --finish paper     # Paper preview
npm run hero -- --out /tmp/hero.png
```

First run needs `npm ci` and `npx playwright install chromium`.

## What is (and is not) in it

The hero is a **restyle of the original hero**, not a second Today screen. Its
content is fixed to the original five parts:

1. The `bozo` wordmark.
2. `Pocketable e-paper calendar`.
3. The callout: one day of events, two buttons, Bluetooth, asleep.
4. `2 calendar slots`, `~4 days battery`, `local voice notes`.
5. The board drawing.

Do not add a date, status card, battery meter, sync time, stats or caption. Those
belong to the app screenshots, not the hero.

## How it works

- `content.ts` holds the copy and builds the panel day from
  [`../screens/fixtures.ts`](../screens/fixtures.ts).
- `render.mjs` turns that model into one HTML page. The wordmark and board
  geometry come from `components/wordmark-geometry.ts` and
  `components/panel-geometry.ts`, shared with the app; the board face mirrors
  `components/panel-glyph.tsx`.
- `tokens.mjs` reads the live values from `companion/global.css`.
- `run.mjs` serves the real TTFs from the installed `@expo-google-fonts`
  packages, waits for them, and screenshots at 920×420 with a 2× pixel ratio.

No colour or font name is typed into the renderer. Change a token in
`global.css`, or a family in `tailwind.config.js`/the font packages, and rerun.

## When the app changes

- **Colour or finish** — nothing to edit; rerun the hero and the screenshots.
- **Copy** — edit `content.ts`. Keep the original five parts.
- **Wordmark or board drawing** — change the shared geometry module, not the
  hero renderer alone, then rerun both.
- **A new fixture day/event** — it flows through from `fixtures.ts`; inspect the
  board crop to make sure the longer titles still read.

## Rules

- Every string is public when committed. Invent it, use `.example` domains, never
  copy real data.
- `npm run hero -- --check` must pass before committing an unchanged hero.
- Preview both finishes with `--finish ink` and `--finish paper` when judging a
  visual change; the README publishes Ink.
- Do not push without asking.
