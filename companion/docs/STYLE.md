# STYLE.md — the companion app's visual law

The app has one job visually: look like someone chose this, on purpose, and then
stopped. Everything below is a constraint, not a suggestion. Constraints are what
make four screens look like one product.

If you are adding a screen, read the **Checklist** at the bottom first.

---

## 1. Two grounds, and nothing between them

Light mode is **pure white** (`0 0% 100%`). Dark mode is **near-black**
(`0 0% 5%`). There is no third mode and no grey page.

**Cards sit on the same ground as the page.** `--card` equals `--background` in
both schemes. A card is defined by a 1px border, never by a fill.

This is the single most important rule here, because the opposite — a grey page
with lighter cards floating on it — is the loudest possible signal that a shadcn
app was generated rather than designed. Every AI tool emits that layer cake by
default. We don't have it.

Depth vocabulary, in full:

| Need | Use |
|---|---|
| Separate two regions | `border-border` hairline |
| Group things | whitespace |
| Recede something | `text-muted-foreground` |
| Raise something | **nothing.** Reconsider the layout. |

## 2. No shadows

Not subtle ones either. On Android NativeWind maps `shadow-*` to real elevation,
which reinstates the layer cake through the back door.

The registry components shipped with 37 shadow utilities across 14 files. They
were stripped on install (`shadow-none` was left in place). If you re-add a
component with `--overwrite`, **strip them again** — see
[COMPONENTS.md](COMPONENTS.md#local-modifications).

## 3. One pop colour

`--pop` / `--pop-foreground`. Mustard by default. It is the **only** chromatic
value in the app; everything else is ink, paper, or a hairline.

**Change it in one place:** `lib/accent.tsx`. Five presets ship (Mustard, Rust,
Sage, Cobalt, Magenta) and the Appearance screen swaps them at runtime via NativeWind's
`vars()`. Each preset carries a **light and a dark value** — the same hue needs
more lightness once the ground inverts. Never define a pop for one scheme only.

### What the pop is allowed to touch

An exhaustive whitelist. If your case is not here, the answer is ink.

- The **current event** marker (a 2px rule, no fill)
- A **state badge the device cannot express itself** — `STALE`, `ERR`
- The **confirming action** in a destructive-or-not dialog
- The **active tab** indicator
- **Focus rings** (`--ring`)
- The **playhead** in a note's waveform — the one line that says where the
  recording has reached. A note card has no other control to colour, and playback
  position is a state the device cannot express at all.
- The Today screen's **board-state badge** and **battery bar**, at every
  state and every level - not just a failure or a low cell. `lib/board.ts`'s
  own reasoning still holds (asleep is normal; only a genuine failure is worth
  alarming anyone about) and still picks the *word*, but the colour is now a
  deliberate exception to it, made knowingly rather than a drift back toward
  "the accent is on five things."

Note what is *not* on that list: ordinary buttons. `--primary` is ink, not the
pop. A screen where the accent is on five things has no accent.

## 4. JetBrains Mono, everywhere

One family for the entire app. Mono at UI sizes reads as deliberate and technical,
which is what this product is; it also makes the times in an event list align for
free.

React Native **cannot synthesise a weight from one family**, so each weight is a
separate family name.

| Class | Family | Use for |
|---|---|---|
| `font-mono` | `JetBrainsMono_400Regular` | body, values, most things |
| `font-mono-md` | `JetBrainsMono_500Medium` | labels, button text, names |
| `font-mono-bd` | `JetBrainsMono_700Bold` | titles, the current event |

Three weights. Not four.

### Why the ugly `-md` / `-bd` names

**`font-bold` and `font-medium` are built-in Tailwind fontWeight utilities.** Name
a `fontFamily` key `bold` or `medium` and the two collide: the family is silently
dropped and the text falls back to the platform sans, with no error anywhere. This
shipped in the first build on device — the screen title and the current event
rendered in Roboto while everything else was mono, and nothing in the logs said
so. The suffixed names cannot collide.

`components/ui/text.tsx` also has `font-mono` added to its base classes, so any
component that does not ask for a family still inherits JetBrains Mono. Without
that, every registry component defaults to the platform sans.

## 5. Five type sizes

Defined in `tailwind.config.js`. A sixth is a bug report about that file.

| Class | Size / line | Use for |
|---|---|---|
| `text-xs` | 11 / 16 | labels, metadata, help text |
| `text-sm` | 13 / 20 | secondary body, button text |
| `text-base` | 15 / 22 | primary body, event titles |
| `text-lg` | 19 / 26 | card titles |
| `text-display` | 30 / 34 | the one screen title |

Six competing sizes is the most common reason a mobile screen reads as unclear.

### The label style

There is exactly one, and it is a component: `<SectionLabel>` in
`components/screen.tsx`.

```
font-med text-xs uppercase tracking-label text-muted-foreground
```

`tracking-label` is 1.5px — mono at 11px needs opening up, uppercase most of all.
If a heading needs to be louder than this, it is a **title**, not a label.

## 6. Radius is 2px

`--radius: 0.125rem`. Effectively square. All three Tailwind steps (`sm`, `md`,
`lg`) map to the same value on purpose, so a component that hardcodes
`rounded-md` cannot drift away from one that uses `rounded-lg`.

shadcn's default is 8px. That default is the most recognisable shape in AI-built
UI. 2px reads as drawn.

## 7. Spacing

The page rhythm lives in `components/screen.tsx` so it cannot drift:

- Screen horizontal padding: `px-6` (24px). Full-bleed is never correct.
- Between sections: `gap-8` (32px)
- Within a section: `gap-3` (12px)
- Inside a card: `p-4` (16px)
- List rows: `py-3` with a `border-t border-border` between them — never a gap

Prefer whitespace over dividers, and a divider over a box.

## 8. Motion

Almost none. Accordion and dialog transitions come from the primitives; leave them
alone. Do not add entrance animations, spring physics, or anything bouncy. A
calendar companion that springs is a toy.

---

## Checklist for a new screen

1. Wrap it in `<Screen title=…>` — do not build your own header. `eyebrow` is
   optional: add one only when it says something the title cannot.
2. Sections are `<Section label=…>`. Labels are `<SectionLabel>`. Never inline
   the label classes.
3. Every component comes from `components/ui/`. If you are writing a `Pressable`
   with styling, you want `@rnr/button` — see [COMPONENTS.md](COMPONENTS.md).
4. Count your pop usages — more than one per screen needs a reason from §3:
   ```bash
   grep -oE '\b(bg|text|border)-pop\b' app/<screen>.tsx | wc -l
   ```
   Use the word boundary: a naive `grep pop` also matches `bg-popover`.
5. Count your type sizes. More than three on one screen is probably wrong.
6. Grep your diff for `shadow-`, `rounded-xl`, `rounded-full`, `bg-gray`,
   `bg-zinc`, `#`, and `font-semibold`. All are smells; most are bugs.
7. Check both schemes. Settings > Appearance toggles them.

## The two exceptions: the panel glyph and the wordmark

`components/panel-glyph.tsx` draws the device **at its actual physical size** —
39.80 × 53.00 mm on an R4.50 corner, 27.80 mm of glass, a 14.30 mm chin, two side
buttons. Lay the real board on the screen and the outlines meet; that is the test
it has to pass. It breaks two rules above on purpose, and only it and the wordmark
below may:

- **Hand-composed**, because the registry has no "picture of a circuit board".
- **Its own units.** The case is millimetres (converted through the panel's real
  dpi where Android reports one, falling back to 160 dp per inch where it does not);
  the screen is panel pixels copied from `../src/ui/theme.h`, with 200 of them
  spanning the 27.80 mm of glass. The app's five type sizes describe app text.

It is drawn as a section view: the housing hatched at 45°, the pocket the screen
sits in left plain, then the screen. Three surfaces, three treatments, which is how
a drawing says "this part is lower than that one" with no shading at all. Every
outline — body, pocket, screen — is the same weight; line weights that disagree
read as a mistake.

It follows the app's **scheme**, though — paper is `--background` and ink is
`--foreground`, so in dark mode the spine and the NOW bar come out light on dark.
That is deliberately *not* what the e-paper does: a white slab burning a hole in a
near-black page is a worse reading of the device than an inverted one, and
inverted it reads as a terminal. Square corners are the same call — the geometry
and the scale are the fidelity that matters, the finish is not.

The flag nibs, though, ARE drawn — a zero-size View with transparent top/bottom
borders and one coloured side border, the classic CSS/RN triangle. An earlier
version set the nib as a `▶`/`◀` character instead, on the theory that a glyph is
closer to how the rest of the drawing is made; in practice a font's bearing and
vertical metrics are never quite flush against an adjacent block, and it showed up
as a visible seam. The firmware's own `draw_nib()` (`ui/widgets/statusbar.cpp`)
draws a real polygon for the same reason — match its geometry (`ARROW_W`, base
flush against the body's edge) rather than re-deriving it.

If the firmware's geometry changes, that file is the other half of it.

`components/wordmark.tsx` draws the "bozo" logotype at the top of the Today
screen — solid text over a hatched patch clipped to the word's own ink bounds
plus a little padding, from the "4 · Solid on hatch" mockup. It gets the same
two exceptions, its own scale (the mockup's viewBox ratios) rather than the
app's five type sizes, and the same `rotate(-45deg)` hatch direction as
`panel-glyph.tsx` rather than the mockup's own opposite-direction hatch, so
the two hatched things on one screen read as the same material. No border, no
box - unlike the mockup's, which frames the whole band.

The hatch **weight and gap are a shared value**
(`components/hatch-weight.ts`), not each file guessing at the other's -
`panel-glyph.tsx`'s own line weight is not actually `StyleSheet.hairlineWidth`
any more either, because a true hairline drawn diagonally in the wordmark's
SVG hatch read visibly heavier than the same hairline drawn as an RN View
here (a diagonal stroke's antialiasing spreads across more pixels than an
axis-aligned one of the same width). The number was tuned by eye against the
device drawing, then ported back to the device drawing too, so changing one
without the other is the bug this file exists to prevent.

It departs from the panel glyph in one way: solid ink (`fill-foreground` /
`stroke-foreground`) rather than the device's muted, 30%-opacity case colour,
since it is the logo rather than a description of plastic - and the hatch
stops short of the letters themselves, via a real per-letter halo, rather
than the mockup's hatch-runs-through-the-ink treatment.

## Deliberate omissions

Things a reviewer might flag as missing. They are absent on purpose:

- **No illustrations or empty-state art.** An empty day is a real state and reads
  fine as one line of muted mono.
- **No gradients, no glass, no blur.**
- **No toast-on-every-action.** Toasts are for things that fail.
