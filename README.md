# bozo

A two-button e-paper calendar for the desk. It shows one day of events, paged
with two buttons, and gets its data over Bluetooth from a phone app. The board
never touches WiFi, TLS or a Google account; the phone does that part.

It is built for the Waveshare ESP32-C6-ePaper-1.54 — a 200×200 1-bit panel with
an ESP32-C6, an ES8311 audio codec, a TCA9554 IO expander and a single-cell LiPo.

## What it does

- Shows one day at a time on the panel: time, title and a current-event marker.
- Two buttons: A tap = previous, B tap = next, A hold = cycle axis (day,
  events, source, pairing), B hold = power off.
- Two calendar slots, both fed by the companion app over BLE. The app reads
  Google accounts signed into it in a browser.
- Sleeps between wakes. A timer or event-boundary wake brings the radio up just
  long enough to sync, repaints, and goes back to sleep.

## Hardware

- Waveshare ESP32-C6-ePaper-1.54
- Single-cell LiPo (the board latches its own power rail)
- USB-C cable for flashing
- A phone running the companion app

The schematic is in `docs/04_Schematic/`. Vendor provenance is in
`docs/vendor_reference.md`.

## Build and flash

The firmware lives at the repo root; the companion app is in `companion/`.
Firmware uses PlatformIO with the Arduino framework and LVGL 9.

```bash
# First time only: LVGL is not committed (see THIRD_PARTY.md).
./tools/fetch_lvgl.sh

pio run
pio run -t upload --upload-port /dev/ttyACM0
```

If `pio` is not on your PATH, it lives at `~/.platformio/penv/bin/pio`. The board
usually enumerates as `/dev/ttyACM0`.

Serial log (resets the board, captures 20 seconds, exits):

```bash
~/.platformio/penv/bin/python tools/monitor.py /dev/ttyACM0 20
```

To work on the UI with no phone, uncomment `-D CAL_MOCK_SOURCE` in
`platformio.ini`. Both calendar slots become in-firmware fakes and
`source_count()` stays 2, so navigation behaves as it does in a real build.

## The companion app

```bash
cd companion
npm test                  # protocol and sync tests; no install needed on Node >= 23
```

To run the app on a device, see `companion/README.md`. It needs a dev client;
Expo Go does not include BLE.

## Pair a phone

Flash the board, then run the companion app. Cycle to the Pairing axis (A hold)
and tap either button to open a new bond. Pair from the app. A new board boots
open; once a phone has bonded, it boots closed.

## Where the reasoning lives

`docs/project_notes/` is the interesting part:

- `ARCHITECTURE.md` — layers, types and the rules this code follows.
- `hazards.md` — read before touching power, sleep, the panel or the rails.
- `ble_companion.md` — the wire protocol between board and phone.

`AGENTS.md` files are instructions for coding agents. The rest of the docs are
for people.

## Licence

MIT. Third-party code and its licences are listed in `THIRD_PARTY.md`.
