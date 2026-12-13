<div align="center">

<img alt="bozo — pocketable e-paper calendar" src="docs/readme/hero.png" width="100%">

<br><br>

<a href="https://github.com/tim-boop/bozo/stargazers"><img src="https://img.shields.io/github/stars/tim-boop/bozo?style=flat-square&color=EAB308" alt="Stars"></a>
<a href="https://github.com/tim-boop/bozo/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/tim-boop/bozo/ci.yml?branch=main&style=flat-square&label=CI" alt="CI"></a>
<a href="https://tim-boop.github.io/bozo/"><img src="https://img.shields.io/badge/web_flasher-flash_over_USB-EAB308?style=flat-square" alt="Web Flasher"></a>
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

- **Up to two calendar slots**, both fed by the companion app over BLE. The app reads Google accounts signed into it in a browser. This is done to allow you to monitor a work or partner's calendar without adding that account to your phone.
- **Local voice notes**, recorded on the board and transcribed on the phone. Hold the bottom button to record up to 10 seconds; the transcript comes back to the board and lands in the app's notes tab.
- **Sleeps between wakes.** A timer or event-boundary wake brings the radio up just long enough to sync, repaints, and goes back to sleep.
- **Neovim-inspired navigation and design**, where holding the mode button cycles through control layers (`DAY`, `EVT`, `SRC`, `BLUETOOTH`).
- **Android-only companion app** with light/dark modes and five pop colour themes.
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
- The included battery, or your own single-cell LiPo (the board latches its own power rail)
- A USB-C data cable for flashing
- An Android phone running the companion app

The schematic is in `docs/04_Schematic/`. Vendor provenance is in `docs/vendor_reference.md`.

## Getting Setup

I have done my best to keep setup as simple as possible, but there are still a number of steps.

1. **Connect the device battery**
   - Unscrew the back cover using a small Phillips-head screwdriver.
   - Plug the included LiPo battery into the white battery connector on the board and close the case back up.

2. **Flash the device firmware**
   - Open the [bozo Web Flasher](https://tim-boop.github.io/bozo/) in desktop **Chrome** or **Edge** (Firefox and mobile browsers don't support Web Serial).
   - Plug the board into your computer using a USB-C data cable.
   - Pick the latest version in the **FIRMWARE** dropdown.
   - Click **CONNECT A BOARD**, select your USB serial port (`USB JTAG/serial debug unit`) from the browser pop-up, and click **Connect**.
   - Click **Install bozo**, confirm the erase prompt, and wait around a minute for the flash to finish.

3. **Install the companion app**
   - On your Android phone, head to the [latest GitHub Release](https://github.com/tim-boop/bozo/releases/latest) and download the `.apk` file under **Assets**.
   - Open the downloaded APK to install it (allow installing from your browser if Android prompts you).

4. **Create a Google Cloud project with Calendar access** — *this is the most annoying part, sorry!*
   - Open the [Google Cloud Console](https://console.cloud.google.com/) and create a new project (click the project dropdown at the top → **New Project** → give it a name like `bozo` → **Create**).
   - **Enable the Calendar API:**
     - In the left sidebar, go to **APIs & Services → Library**.
     - Search for **Google Calendar API**, click it, and click **Enable**.
   - **Configure the OAuth consent screen (Google Auth platform):**
     - Go to **APIs & Services → OAuth consent screen** (which opens **Google Auth platform**) and click **Get started**.
     - Set **App name** to `bozo`, pick your **User support email**, choose **External** for the audience, enter your **Contact Information** email, and click **Create**.
     - In the left sidebar, open **Branding**. To publish a personal-use app, Google requires the following fields to be populated even though they aren't marked with an asterisk:
       - **App logo:** Leave blank *(logos require formal brand verification, which isn't needed for a personal client)*.
       - **Application home page:** Your own domain or a placeholder such as `https://example.com`
       - **Application privacy policy link:** Your own link or `https://example.com`
       - **Application terms of service link:** Leave blank.
       - **Authorized domains:** Click **+ Add domain** and enter the matching domain (e.g. `example.com`).
       - Scroll to the bottom and click **Save**.
     - In the left sidebar, open **Data Access**, click **Add or remove scopes**, paste `https://www.googleapis.com/auth/calendar.readonly`, tick it, click **Update**, and click **Save**.
     - In the left sidebar, open **Audience** and click **Publish app** (confirming **Push to production**) so the publishing status reads **In production**. *(Don't skip this! If left in "Testing", Google expires your sign-in token every 7 days and the display will quietly stop updating.)*
   - **Create the Android OAuth Client ID:**
     - Go to **APIs & Services → Credentials**, click **+ Create credentials** at the top, and select **OAuth client ID**.
     - Set **Application type** to **Android**.
     - Set **Package name** to:

       ```text
       io.github.timboop.bozo
       ```

     - Generate your own **SHA-1 certificate fingerprint** and paste it in (Google requires every Cloud project to have a unique SHA-1). Run this in a terminal:

       ```bash
       openssl rand -hex 20 | tr 'a-f' 'A-F' | sed 's/../&:/g; s/:$//'
       ```

       It will output 20 colon-separated hex pairs looking something like `A1:B2:C3:...:F0` — paste that result into the SHA-1 field.
     - Expand **Advanced settings** at the bottom and tick **Enable Custom URI Scheme** *(required so the browser sign-in can redirect back to the app)*.
     - Click **Create** and copy the generated **Client ID** (it ends in `.apps.googleusercontent.com`).

5. **Pair the device and connect your calendars**
   - **Put the board in pairing mode:**
     - A freshly flashed board boots with pairing already open (`PAIRING` shown on the screen).
     - If you are pairing a new phone later: hold the **top button** (`BOOT`, sun icon) for ~1 second to cycle the bottom-left mode flag through `DAY` → `EVT` → `SRC` → `BLUETOOTH`.
     - Once on the `BLUETOOTH` screen, tap either the **top button** (`BOOT`) or **bottom button** (`PWR`) so the centre badge changes from `OFF` to `PAIRING`. *(Once a phone has bonded, the board always boots with pairing closed.)*
   - **Pair from the companion app:**
     - Open the **bozo** app on your phone and tap the **PAIR** tab on the bottom bar.
     - Optional: set your phone's label under **THIS PHONE → NAME** (this shows up on the board's bottom-right flag on the Bluetooth screen).
     - Under **FOUND NEARBY** (pull down to rescan if needed), tap **PAIR** next to `bozo`, confirm **Pair** in the dialog, and accept the Android Bluetooth pairing prompt.
     - If a banner appears saying *Android may stop the display reaching this phone*, tap **ALLOW** to exempt the app from battery optimisation so background syncs keep working overnight.
   - **Sign in and pick your calendars:**
     - Tap the **SLOTS** tab on the bottom bar.
     - Under **Add a Google account → GOOGLE CLIENT ID**, paste your `.apps.googleusercontent.com` Client ID from Step 4 and tap **SAVE**.
     - Tap **SIGN IN** and complete the Google sign-in in the browser tab (if Google shows an "unverified app" warning, tap **Advanced → Go to bozo (unsafe)** at the bottom and grant read-only calendar access).
     - Scroll down to **SLOT 1** (and optionally **SLOT 2**), flip the switch on, give the slot a **DISPLAY NAME** (like `Personal` or `Work`), and tick the calendars you want merged into that slot.

6. **Set up voice notes (optional)**
   - Open the **NOTES** tab and tap **SET UP** (or go to **Settings → Transcription**).
   - Download **Whisper Tiny (Q5)** (~32 MB) for the fastest real transcription, or **Whisper Base (Q5)** (~60 MB) if you want more accuracy. The model runs on the phone; no audio is uploaded.
   - Hold the **bottom button** (`PWR`) on the board for ~0.5s to record. Release to stop, or let the 10-second limit stop it.

## Flash from the browser

Tag a release and the firmware is installable from a web page — no toolchain.
Open <https://tim-boop.github.io/bozo/> in desktop Chrome or Edge, pick a version
and connect the board over USB. It needs Web Serial, so Firefox and phones are
out, and it only works on the bozo board. The page, its build and the release
pipeline are in `webflasher/`.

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
