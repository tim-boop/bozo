<div align="center">

<img alt="bozo — pocketable e-paper calendar" src="docs/readme/hero.png" width="100%">

<br><br>

<a href="https://github.com/tim-boop/bozo/stargazers"><img src="https://img.shields.io/github/stars/tim-boop/bozo?style=flat-square&color=EAB308" alt="Stars"></a>
<a href="https://github.com/tim-boop/bozo/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/tim-boop/bozo/ci.yml?branch=main&style=flat-square&label=CI" alt="CI"></a>
<a href="https://tim-boop.github.io/bozo/"><img src="https://img.shields.io/badge/web_flasher-flash_over_USB-EAB308?style=flat-square" alt="Web Flasher"></a>
<a href="https://tim-boop.github.io/bozo/manual/"><img src="https://img.shields.io/badge/manual-read_the_docs-EAB308?style=flat-square" alt="Manual"></a>
<a href="https://github.com/tim-boop/bozo/releases/latest"><img src="https://img.shields.io/github/v/release/tim-boop/bozo?include_prereleases&style=flat-square&label=release&color=EAB308" alt="Latest Release"></a>

<br><br>

<a href="docs/readme/screen-today-dark.png"><img src="docs/readme/screen-today-dark.png" width="24%" alt="Today screen — dark theme, mustard accent"></a>
<a href="docs/readme/screen-notes-dark.png"><img src="docs/readme/screen-notes-dark.png" width="24%" alt="Notes screen — dark theme, mustard accent"></a>
<a href="docs/readme/screen-slots-dark.png"><img src="docs/readme/screen-slots-dark.png" width="24%" alt="Slots screen — dark theme, mustard accent"></a>
<a href="docs/readme/screen-settings-dark.png"><img src="docs/readme/screen-settings-dark.png" width="24%" alt="Settings screen — dark theme, mustard accent"></a>

<br>

<a href="docs/readme/screen-today-light.png"><img src="docs/readme/screen-today-light.png" width="24%" alt="Today screen — light theme, rust accent"></a>
<a href="docs/readme/screen-notes-light.png"><img src="docs/readme/screen-notes-light.png" width="24%" alt="Notes screen — light theme, rust accent"></a>
<a href="docs/readme/screen-slots-light.png"><img src="docs/readme/screen-slots-light.png" width="24%" alt="Slots screen — light theme, rust accent"></a>
<a href="docs/readme/screen-settings-light.png"><img src="docs/readme/screen-settings-light.png" width="24%" alt="Settings screen — light theme, rust accent"></a>

<br><br>

[Intro](#intro) · [What it is](#what-it-is) · [Hardware](#hardware-what-you-need) · [Getting Setup](#getting-setup) · [Voice notes](#voice-notes) · [Contributing](#contributing-and-future-development) · [Licence](#licence)

</div>

<br>

## Intro

Hi 👋

I can be a bit of a Bozo, particularly when it comes to remembering events and tasks.

As I've gotten older and wiser, I've found the best way to stay on top of everything is to make sure it all lives in my calendar. Once a week I sit down, make a coffee, put all my events and tasks for the week into Google Calendar, and pat myself on the back for being such a high-functioning adult.

...Until it's halfway through the week and I haven't looked twice at all those wonderful aspirations sitting in my calendar. Bozo.

My leading theory on why I never check it during the week is that I'm actively trying to use my phone less, and I don't want to get sucked into distractions every time I unlock it just to see what's next.

So I built this. If you can be a bit of a bozo at life admin too, I'm guessing you'll like it.

## What it is

<table>
<tr>
<td width="62%" valign="top">

A pocketable e-ink calendar with two buttons and around 4 days of battery.
It shows one day of events, paged with the buttons, and gets its calendar data over Bluetooth from the companion app. It also takes short voice notes and has the phone transcribe them locally.

It has the following features:

- **Up to two calendar slots**, both fed by the companion app over BLE. The app reads Google and Microsoft (Outlook.com or Microsoft 365) accounts signed into it in a browser. This is done to allow you to monitor a work or partner's calendar without adding that account to your phone.
- **Local voice notes**, recorded on the board and transcribed on the phone. Hold the bottom button to record up to 10 seconds; the transcript comes back to the board and lands in the app's notes tab.
- **Sleeps between wakes.** A timer or event-boundary wake brings the radio up just long enough to sync, repaints, and goes back to sleep.
- **Neovim-inspired navigation and design**, where holding the mode button cycles through control layers (`DAY`, `EVT`, `SRC`, `BLUETOOTH`).
- **Android-only companion app** acts as a server to pull your calendar information.
- **Battery level estimations** (a good indicator, but not super accurate).
- **Around 4 days of battery life** with regular usage (always trying to improve this one).

</td>
<td width="38%" valign="middle" align="center">
<a href="docs/readme/hardware.jpg"><img src="docs/readme/hardware.jpg" width="100%" alt="bozo e-paper calendar sitting on top of the Android companion app"></a>
<sub><i>The board next to its scale drawing on the Today screen.</i></sub>
</td>
</tr>
</table>

## Hardware (What you need)

- [Waveshare ESP32-C6-ePaper-1.54](https://www.waveshare.com/esp32-c6-epaper-1.54.htm)
- The included battery, or your own single-cell LiPo
- A USB-C data cable for flashing
- An Android phone running the companion app

## Getting Setup

Full click-by-click instructions live in the [manual](https://tim-boop.github.io/bozo/manual/getting-started/).

1. **Connect the device battery**
   - Unscrew the back cover, plug the included LiPo battery into the white battery connector, and close the case back up.

2. **Flash the device firmware**
   - Open the [bozo Web Flasher](https://tim-boop.github.io/bozo/) in desktop **Chrome** or **Edge**, connect the board over USB-C, and install the latest version.

3. **Install the companion app**
   - Download the `.apk` from the [latest GitHub Release](https://github.com/tim-boop/bozo/releases/latest) and install it on your Android phone.

4. **Pair the device**
   - In the app, go to **Settings → Display** and tap **Pair** next to `bozo` under **Found nearby**. A freshly flashed board boots in pairing mode; to pair a new phone later, hold the **top button** (~1s) to reach `BLUETOOTH` and tap either button to toggle `PAIRING`.

5. **Set up calendars**
   - Open **Settings → Calendars** and sign in to Google and/or Microsoft using your own app registration. Then open the **Slots** tab and tick the calendars you want in each slot.
   - Setup guides: [Google calendar setup](companion/docs/GOOGLE_ACCOUNTS.md) · [Microsoft calendar setup](companion/docs/MICROSOFT_ACCOUNTS.md)

6. **Set up voice notes (optional)**
   - Open the **NOTES** tab and tap **SET UP** to download a Whisper model. Hold the **bottom button** (`PWR`) for ~0.5s to record; release to stop.

## Using the Buttons

With the screen facing you and the two side buttons on the right edge:

- **Top button (`BOOT`, sun icon):**
  - **Tap:** Previous (previous day, scroll up events, previous calendar slot, or toggle pairing)
  - **Hold (~1s):** Cycle control layer (`DAY` → `EVT` → `SRC` → `BLUETOOTH`)
- **Bottom button (`PWR`, power symbol):**
  - **Tap:** Next (next day, scroll down events, next calendar slot, or toggle pairing)
  - **Press:** Wake the board from deep sleep. The waking press is swallowed, so it doesn't also page.
  - **Hold (~0.5s):** Record a voice note. Release to stop; it stops on its own at 10 seconds.
- **Both buttons together:**
  - **Hold (~1.5s):** Power off the board. Power off moved here because the bottom button now records.

In the app's **NOTES** tab, tap a note to play it and open its transcript; hold a note to select it, then copy or delete the selection.

## Voice notes

Hold the **bottom button** for about half a second to record. Release to stop, or let the 10-second limit stop it for you. The board itself only records and displays; the phone does the transcription.

The audio is stored on the board. When the phone is connected it pulls the note over Bluetooth and transcribes it with an on-device model. When the phone is connected the transcription is sent back to the board. If this fails the note stays on the board and syncs the next time it connects. The board only deletes the audio after the audio is received by the phone. I estimate that you can store 100+ local voice notes before you would run out of space on the board (even without an SD card). Having said this there are no warnings or counters for notes that are not synced at this stage.

I recongnise that 10 second voice notes might be short for a lot of people, but this is how I intend the feature to be used. I typically use this these quick voice notes for remember short pieces of information or tasks. If there is significant interest I may increase the length.

The feature is not built for long meetings, lectures or background listening. Additionally the transcription may not be perfect depending on the local model that is used. Transcription is mainly to help you identify which note is which.

## Contributing and Future Development

- I haven't gotten myself organised for taking contributions just yet. In the meantime, please raise an issue and I will attempt to get back to you.
- I don't have plans to support new boards or iOS devices at this stage. If there is significant interest I may consider it.

## Licence

MIT. Third-party code and its licences are listed in `THIRD_PARTY.md`.
