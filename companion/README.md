# bozo companion

Mobile companion for the `bozo` firmware. Reads calendars from a Google account
signed into the app and pushes days to the board over BLE, so the device can drop
WiFi, TLS and OAuth — and with them the ~80mA receiver window that dominates its
power budget.

**Status: working on real hardware.** Every screen runs on real BLE and real
calendar data, and a sync has been seen landing events on the physical panel. A
Google account is signed in to the app itself, in a browser, without being added to
the phone — using your **own** Google Cloud OAuth client, since the app ships none.
See [docs/GOOGLE_ACCOUNTS.md](docs/GOOGLE_ACCOUNTS.md).

```
docs/STYLE.md        the visual law — read before writing UI
docs/COMPONENTS.md   what's installed, what to use for the gaps, the gotchas
docs/MCP.md          the shadcn + Expo MCP servers
docs/BUILD.md        getting it on a device, and the traps
AGENTS.md            the two rules, the layers, the TS dialect limits
```

## Run it

```bash
npm test                 # 57 tests, zero dependencies
npx expo run:android     # dev client — needs ANDROID_HOME; Expo Go has no BLE
```

Verified on a physical Android device. Read [docs/BUILD.md](docs/BUILD.md) first — the
`reactNativeArchitectures` setting is the difference between a 71-second build and
one that never finishes.

## The design in five lines

- **Two grounds only** — pure white or near-black. Cards share the page's ground
  and are defined by a hairline border, never a fill. No grey layer cake.
- **One pop colour** — mustard by default, swappable at runtime, restricted to a
  whitelist of five jobs. `--primary` is ink, not the pop.
- **JetBrains Mono everywhere**, three weights, five type sizes.
- **2px radius, no shadows.** 37 shadow utilities were stripped from the registry
  components on install.
- The reasoning for each is in [docs/STYLE.md](docs/STYLE.md).

## Layout

```
app/                  four tabs, on real data
  index.tsx           device status + the panel itself, drawn to scale
  notes.tsx           notes pulled off the board, with their transcripts
  slots.tsx           the two spine labels, and the calendars feeding each
  settings/           a hub, and one screen per area behind it
    index.tsx           Accounts / Display / Transcription / Appearance, at a glance
    accounts.tsx        the Google accounts signed into this app
    display.tsx         the connected display, and BLE pairing
    transcription.tsx   which on-device model transcribes notes
    appearance.tsx      light / dark + the pop picker, live
components/ui/        27 components from the reusables registry — you own these
components/screen.tsx page chrome: Screen / Section / SectionLabel
components/settings-row.tsx  one settings area as one tappable line
components/note-waveform.tsx  a note's bars and playhead, drawn from its peaks
components/panel-glyph.tsx  the board at life size — millimetres for the case,
                      panel pixels for the screen
lib/accent.tsx        the pop presets + the runtime vars() swap
src/protocol/         pure, dependency-free, tested wire format
src/ble/, src/calendar/  the transport and Google reader seams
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
