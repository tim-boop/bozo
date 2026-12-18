# COMPONENTS.md — what exists, and how to not write it again

The rule, in one line: **never hand-write a UI component.** Search the registry,
then reach for the named package, then compose. Re-implementing a primitive is the
one thing that will make this app look generated.

See [DESIGN.md](../../DESIGN.md) for how they should look once installed.

---

## What is installed (27 from the registry)

All of these live in `components/ui/` and **you own the source** — that is the
point of a copy-paste registry. Edit them freely; log the edit below.

`accordion` `alert` `alert-dialog` `avatar` `badge` `button` `card` `checkbox`
`collapsible` `dialog` `dropdown-menu` `icon` `input` `label`
`native-only-animated-view` `popover` `progress` `radio-group` `select`
`separator` `skeleton` `switch` `tabs` `text` `toggle` `toggle-group` `tooltip`

Where they are actually used, so you can see a working example before writing new
code:

| Screen | Components |
|---|---|
| `app/index.tsx` | card, avatar, badge, progress, separator, tabs, dropdown-menu, button, icon, text |
| `app/slots.tsx` | card, switch, input, label, checkbox, separator, text |
| `app/settings/index.tsx` | card, text (via settings-row) |
| `app/settings/accounts/*` | card, settings-row, badge, button, alert-dialog, input, icon, text |
| `app/settings/display.tsx` | card, badge, button, alert-dialog, input, label, separator, skeleton, icon, text |
| `app/settings/transcription.tsx` | card, badge, button, alert-dialog, progress, radio-group, icon, text |
| `app/settings/appearance.tsx` | toggle-group, text |
| `app/notes.tsx` | card, button, alert-dialog, separator, icon, text |

`components/settings-row.tsx` is the one local composition of a control: a
`Pressable` + `Text` + `Icon` row, because the registry has no list item and the
Settings hub needed four identical rows. It is not a Button — a nav row's hit
target is the whole card width and its content is two different type roles. Keep
it the only one; if a fifth shape appears, install a component instead.

`components/note-sparkline.tsx` is the other drawing, alongside `panel-glyph`: one
`react-native-svg` path, an accent clip for the played portion and a playhead dot.
`components/note-sheet.tsx` wraps it in the note player: a paper sheet over the
dimmed list, with the transcript and one transport line.

## Adding more

```bash
npx shadcn@latest add @rnr/<name>
```

The `@rnr` namespace is configured in `components.json` and points at
`https://reactnativereusables.com/r/nativewind/{name}.json` (see [MCP.md](MCP.md)).

**Still available in the registry, not yet installed:** `aspect-ratio`
`context-menu` `hover-card` `menubar` `textarea`, plus composed auth blocks
(`sign-in-form`, `sign-up-form`, `forgot-password-form`, `reset-password-form`,
`verify-email-form`, `social-connections`, `user-menu`) — each in a plain and a
Clerk variant.

## Not in the registry — use these, do not build them

This is where people start hand-rolling. Every one of these decisions is already
made; do not substitute a different library without saying why.

| Need | Package | Installed? |
|---|---|---|
| Month grid / date picker | `@marceloterreiro/flash-calendar` | yes |
| Bottom sheet, drawer | `@gorhom/bottom-sheet` | yes |
| Toasts | `sonner-native` | yes |
| Long lists | `@shopify/flash-list` | yes |
| Icons | `lucide-react-native`, via `@rnr/icon` | yes |
| BLE | `react-native-ble-plx` | yes |

The registry has **no** Sheet, Calendar, Toast, Table, Form, Command, Slider,
Carousel or Combobox. That is not an oversight to fix by writing one.

## API notes worth knowing

Things that cost time to discover:

- **Icons take `as`, not children:** `<Icon as={RefreshCw} size={15} />` with
  `lucide-react-native` imports. Default size is 14.
- **`Text` is required.** Bare React Native `<Text>` will not inherit the
  component text colour contexts. Always import from `~/components/ui/text`.
- **Button/Badge label text must be a `<Text>` child** — they set colour through
  `TextClassContext`, so a raw string gets the wrong colour.
- **`Select` wants objects:** `defaultValue={{ value, label }}` and
  `<SelectItem value=… label=… >`. A bare string silently renders empty.
- **`font-bold` alone does nothing.** Weights are separate families — `font-mono`
  / `font-med` / `font-bold`. See DESIGN.md, Typography.
- **`className` on RN components** needs `nativewind-env.d.ts` with
  `/// <reference types="nativewind/types" />`. Without it, ~40 phantom type
  errors.

## Local modifications

Re-apply these if you re-add a component with `--overwrite`, or the app quietly
regresses. Every one was found by running on a physical device — none of them
fail a typecheck.

1. **Shadows stripped — 37 utilities across 14 files.** DESIGN.md, Shape and depth forbids them;
   on Android they map to real elevation.  `shadow-none` was preserved.
2. **`text.tsx` base has `font-sans` set.** The page defaults to Instrument Sans;
   name `font-mono` for data and `font-display` for the Notes stats and transcript.
3. **`native-only-animated-view.tsx` ref types.** Upstream types the ref as
   `RefAttributes<typeof Animated.View>` — the component class rather than its
   instance — which fails variance under the installed reanimated. Changed to
   `React.ComponentRef<…>`.
4. **`alert.tsx` icon sizing.** The registry passed both a `size` prop *and* a
   `size-4` class. See the Alert entry under *Component traps* below.
5. **`lib/utils.ts` was hand-written.** The CLI does not generate it even though
   every component imports `~/lib/utils` for `cn`.

## Component traps found on device

**`Card` ships `gap-6 py-6 rounded-xl`.** Overriding padding with `p-4` does *not*
clear `gap-6`, so every card had 24dp of dead air between its rows. Every `<Card>`
in `app/` therefore starts its className with `gap-0`. The `rounded-xl` also
bypassed the radius law, because only `sm`/`md`/`lg` had been remapped —
`tailwind.config.js` now collapses `xl`/`2xl`/`3xl` to `var(--radius)` as well.
`full` is deliberately left alone for avatars and pills.

**`Alert` clips its icon to a sliver.** Its icon lives in an absolutely-positioned
slot and rendered as a thin arc rather than a glyph. Passing an explicit `size`,
sizing the container, and removing the conflicting class all failed. The Pair
screen therefore composes the notice from `Card` + `Icon` + `Text`, which renders
correctly and looks identical. Prefer that composition over `<Alert>`.

**`Icon`: pass the `size` prop OR a size class, never both.** `Icon` uses
cssInterop to map a className width/height onto lucide's `size`. Supplying both
fights, and the loser is silent. Inline `<Icon as={X} size={16} />` is the form
that works everywhere in this app.

## Gotchas that will bite you

- **`components.json` must include the `utils` alias.** Without it the shadcn CLI
  fails with a bare "Invalid configuration found" and no hint which key is wrong.
- **`class-variance-authority`, `clsx` and `tailwind-merge` are not installed by
  the CLI** despite it printing "Installing dependencies". Install them yourself.
- **`react-dom` must be pinned to match `react`** (19.1.0 here). A transitive
  `react-dom@19.2.x` breaks every subsequent `npx expo install` with an ERESOLVE
  peer error that names neither package as the cause.
- **`babel-preset-expo` is not installed by anything.** Metro fails at bundle time
  with `Cannot find module 'babel-preset-expo'`, which surfaces on the device as a
  500 from the dev server rather than as a build error.
- **Never put `"type": "module"` in `package.json`.** `metro.config.js` and
  `babel.config.js` are CommonJS and Expo looks for those exact filenames, so the
  bundler dies with `require is not defined in ES module scope`. If a Node ESM
  warning is bothering you, pass
  `--disable-warning=MODULE_TYPELESS_PACKAGE_JSON` on the script instead — which
  is what `npm test` does.
- **Run `npx expo install --check` after any manual `npm install`.** It caught
  three silently mismatched packages here (`babel-preset-expo` 57 against SDK 54,
  `react-native` 0.81.0 vs 0.81.5, `react-native-svg` 15.15.5 vs 15.12.1).
  `--fix` resolves them.
- **`metro.config.js` needs `inlineRem: 16`.** `--radius` is expressed in `rem`,
  which has no meaning on native without it, so corners silently take a default.
- **A `[Reanimated] Writing to \`value\` during component render` warning** comes
  from expo-router's `Stack`, not from this app. Dev-only, upstream, ignorable.
