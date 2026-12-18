# bozo companion

Mobile companion for the `bozo` firmware. Reads calendars from Google and
Microsoft accounts signed into the app and pushes days to the board over BLE, so
the device can drop WiFi, TLS and OAuth — and with them the ~80mA receiver window
that dominates its power budget.

**Status: working on real hardware.** Every screen runs on real BLE and real
calendar data, and a sync has been seen landing events on the physical panel. A
Google or Microsoft account is signed in to the app itself, in a browser, without
being added to the phone — using your **own** Google Cloud OAuth client or
Microsoft Entra app registration, since the app ships none. See
[docs/GOOGLE_ACCOUNTS.md](docs/GOOGLE_ACCOUNTS.md) and
[docs/MICROSOFT_ACCOUNTS.md](docs/MICROSOFT_ACCOUNTS.md).

```
../DESIGN.md         the visual law — read before writing UI
docs/COMPONENTS.md   what's installed, what to use for the gaps, the gotchas
docs/MCP.md          the shadcn + Expo MCP servers
docs/BUILD.md        getting it on a device, and the traps
AGENTS.md            the two rules, the layers, the TS dialect limits
```

## Calendars

Both providers are read-only, signed in to the app alone in a browser, and use a
client id you supply on **Settings → Calendars** — nothing is baked into the build.

- **Google:** [docs/GOOGLE_ACCOUNTS.md](docs/GOOGLE_ACCOUNTS.md) — Android OAuth
  client, Calendar API, consent screen.
- **Microsoft (Outlook.com or Microsoft 365):**
  [docs/MICROSOFT_ACCOUNTS.md](docs/MICROSOFT_ACCOUNTS.md) — Entra app
  registration, Application (client) ID, redirect URI, Graph permissions.

## Run it

```bash
npm test                 # protocol, sync and calendar tests, zero dependencies
npx expo run:android     # dev client — needs ANDROID_HOME; Expo Go has no BLE
```

Verified on a physical Android device. Read [docs/BUILD.md](docs/BUILD.md) first — the
`reactNativeArchitectures` setting is the difference between a 71-second build and
one that never finishes.

## The design in five lines

- **Paper and Ink** — warm white or true black, both with the same structure.
- **One signal colour** — mustard by default, five presets, swappable at runtime
  and remembered on the phone.
- **Three families, three jobs** — Instrument Sans for the page, Fraunces for the
  Notes stats and transcript, JetBrains Mono for the header and the data.
- **One header family.** The same hatched mono, with the **bozo** wordmark at
  72dp on Today and the page name in proper case at 34px elsewhere.
- **Today is the only date.** It is the subhead under the logo, not above it.
- **Sentence case below the masthead.** Statuses are phrases with a dot, not
  badges.
- **18px cards, 8px controls, hairlines.** The reasoning is in
  [../DESIGN.md](../DESIGN.md).

## Layout

```
app/                  four tabs, on real data
  index.tsx           device status + the panel itself, drawn to scale
  notes.tsx           notes pulled off the board, with their transcripts
  slots.tsx           the two spine labels, and the calendars feeding each
  settings/           a hub, and one screen per area behind it
    index.tsx           Calendars / Display / Transcription / Appearance, at a glance
    accounts/           Calendars list + Google/Microsoft setup pages
    display.tsx         the connected display, and BLE pairing
    transcription.tsx   which on-device model transcribes notes
    appearance.tsx      light / dark + the pop picker, live
components/ui/        27 components from the reusables registry — you own these
components/screen.tsx the masthead: bozo wordmark + date subhead on Today, hatched page titles elsewhere
components/hatched-heading.tsx  the hatched mono page header, 34px
components/settings-row.tsx  one settings area as one tappable line
components/note-sheet.tsx  the note player: transcript, drawn waveform, transport
components/note-sparkline.tsx  the note's waveform as one drawn line
components/panel-glyph.tsx  the board at life size — millimetres for the case,
                      panel pixels for the screen
lib/accent.tsx        the pop presets + the runtime vars() swap
src/protocol/         pure, dependency-free, tested wire format
src/ble/, src/calendar/  the transport and Google/Microsoft reader seams
tools/sig_parity.sh   proves the hash still matches the firmware
```

## What is real underneath

`npm test` runs 57 tests with **no dependencies installed** — Node ≥23 strips the
TypeScript natively. It covers the binary codec, framing and reassembly, the
sync planner, and a full sync session against a `FakeBoard` that reassembles frames
the way the firmware must. "Only the changed day is transmitted" is a proven
property, not an intention.

`./tools/sig_parity.sh` compiles `../src/model/event.h` for real and diffs six
vectors against the TypeScript mirror of its FNV-1a day hash. That mirror is why an
unchanged fortnight costs zero bytes of radio.
