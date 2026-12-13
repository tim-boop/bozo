# BUILD.md — getting this onto an Android device

These notes come from bringing the app up on a physical Android device. Read them
before you run a build; without the ABI setting below, a build can run for over
twenty minutes and never finish — with it, about 71 seconds.

## Two builds, and which one your phone should have

**A debug APK contains no JavaScript.** It fetches the bundle from Metro on this
laptop through `adb reverse tcp:8081` at every single launch. That is fine while
you are writing code and fatal the moment you stop: Metro exits, and the app opens
to a red screen listing adb commands to run. No amount of keeping the tunnel alive
fixes it, because the thing that is gone is the bundler.

The same fact has a second consequence that is much easier to miss. `BleLinkService`
keeps a **headless JS task** alive - that is its entire purpose, since RN suspends
`setTimeout` in the background unless one is running. A headless task is JS. So on a
debug build **the standing link to the display cannot run away from the laptop
either**: the standing link is a release-build feature, and on a debug build it
can only work at your desk.

So the phone's normal state is the **release** build, which has the bundle compiled
into the APK:

```bash
npm run release          # tools/release.sh: prebuild, assemble, verify, install
```

It replaces whatever is installed **without losing your pairing or settings**: same
`applicationId`, and the RN template signs `release` with the stock debug keystore
(`android/app/build.gradle`), so Android treats it as an upgrade. That works in both
directions, which is what makes the swap cheap:

```
start coding   npx expo run:android   -> debug build, live reload, needs Metro
stop coding    npm run release        -> standalone build, needs nothing
```

The script asserts two things rather than trusting them, both because the failure is
silent: that `gradle.properties` still says arm64-only, and that
`assets/index.android.bundle` is actually inside the APK. A release APK missing its
bundle breaks on the phone *exactly* like the debug build it replaced, which is a
long way to walk to find the wrong bug.

## The one setting that matters

`reactNativeArchitectures`. Expo's default is all four ABIs
(`armeabi-v7a,arm64-v8a,x86,x86_64`), and reanimated, worklets, gesture-handler
and expo-modules-core each compile C++ **per ABI**. Three quarters of the slowest
phase of the build is then for architectures no local device can execute.

It is set to `arm64-v8a` in two places, deliberately:

- `android/gradle.properties` — what gradle actually reads
- `app.json` via **`expo-build-properties`** — so `expo prebuild`, which
  regenerates `android/`, cannot silently undo it

If you need an x86 emulator, add it back in `app.json`, not just in
`gradle.properties`.

**The `app.json` key is `buildArchs`, not `reactNativeArchitectures`.** It was
`reactNativeArchitectures` here for a long time, which `expo-build-properties`
does not recognise and therefore **silently ignored** — so the second half of the
protection above did not exist, and a fresh `expo prebuild` in a clean checkout
happily wrote all four ABIs back. Nobody noticed because `android/` is normally
never regenerated, so the hand-set `gradle.properties` value survived on its own.

An unknown key in a config plugin fails *silently*. After changing anything here,
prove it landed rather than assuming:

```bash
npx expo prebuild --platform android --no-install
grep '^reactNativeArchitectures' android/gradle.properties   # want: arm64-v8a
```

## Prerequisites

```bash
export ANDROID_HOME=/path/to/android-sdk
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
```

Point `ANDROID_HOME` at your SDK; the Android Studio default works. A JDK 17+
is required. `CXX5304 ... SDK XML version 4` warnings during the NDK phase are
harmless cmdline-tools/SDK skew.

## Build and run

```bash
cd android && ./gradlew assembleDebug --console=plain
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb reverse tcp:8081 tcp:8081          # so the device can reach Metro over USB
npx expo start --dev-client --port 8081
adb shell am start -n io.github.timboop.bozo/.MainActivity
```

`expo run:android` does all of this in one command, and is fine interactively.

## Opening and closing the app repeatedly during a dev session

`adb reverse tcp:8081 tcp:8081` is a USB-tunnel rule, not an app setting, and
the phone forgets it whenever the USB link resets - the screen timing out and
re-checking USB debugging, a cable wiggle, `adb` itself restarting. Closing and
reopening the app doesn't cause this, but a dropped rule looks exactly like it
did, because the very next launch immediately tries to reach Metro and finds
the tunnel gone ("could not connect to development server").

`./tools/dev.sh` (or `npm run dev`) starts Metro if it isn't already running
and keeps re-applying the reverse rule every couple of seconds in the
background, detached, so you can force-stop and relaunch the app on the phone
as many times as you want without touching a terminal again. Run it once at
the start of a session:

```bash
npm run dev
```

This covers the *tunnel*. It cannot cover Metro being gone, which is what happens
when the session ends - for that, put the release build back with `npm run release`
(see above). If you ever see the adb-commands screen with no terminal open, that is
what it is telling you: the phone is holding a dev build and there is nothing for it
to talk to.

## Native changes go in a config plugin, never in `android/`

`android/` is generated by `expo prebuild` and is **gitignored**. An edit to
`MainActivity.kt` survives exactly until the next prebuild, and then vanishes
without a word — which looks like the fix never worked.

`plugins/withNewIntentGuard.js` is the worked example: it re-injects the
`onNewIntent` guard into `MainActivity.kt` on every prebuild. Registered last in
`app.json`'s `plugins` array.

The other route, and the better one when the change is self-contained, is a **local
Expo module**: `modules/ble-link/` carries its own `AndroidManifest.xml` and its own
Kotlin, and the manifest merger folds them into the generated app. Everything the
foreground service needs - its `<service>`, its `<receiver>`, and every permission
either one depends on - lives there, which is why `.gitignore` carefully excludes
`/android/` with a leading slash but keeps `modules/*/android/`.

After changing a plugin or a module manifest, re-run prebuild and read what actually
landed - in the **merged** manifest for a module, since the module's own file is only
an input:

```bash
npx expo prebuild --platform android --no-install
cat android/app/src/main/java/io/github/timboop/bozo/MainActivity.kt
grep -E 'BootReceiver|foregroundServiceType|RECEIVE_BOOT' \
  android/app/build/intermediates/merged_manifest/*/*/AndroidManifest.xml
```

## Traps

**A debug APK contains no JS bundle.** It fetches it from Metro at launch. Start
Metro *and* warm the bundle before launching, or the app opens to a
`DebugServerException: 500` — which looks exactly like a crash:

```bash
curl -s -o /dev/null -w '%{http_code}\n' \
  'http://localhost:8081/.expo/.virtual-metro-entry.bundle?platform=android&dev=true&minify=false'
```

A `200` there means the JS is genuinely fine; if the screen is still wrong, the
bug is in the app, not the toolchain. That check separates a broken app from a
bundler that never ran.

**Long builds die with their parent shell.** Use `setsid nohup … &` and redirect
to a log file, otherwise gradle is killed halfway and leaves no APK — which is
indistinguishable from a build that never started.

**Never `pkill -f 'expo start'`.** The pattern matches the *killing* command's own
argv and takes out your own shell. Kill Metro by its port owner:

```bash
kill "$(lsof -ti tcp:8081 -sTCP:LISTEN | head -1)"
```

**Restart Metro with `--clear` after touching `tailwind.config.js` or
`global.css`.** NativeWind compiles those through Metro; a warm cache serves the
old tokens and the change looks like it did nothing.

**`adb` can drop to `unauthorized`, or list no devices at all** while the phone is
plugged in and awake. `adb kill-server && adb start-server` usually re-establishes
it without touching the phone.

## Screenshots without the screen locking

```bash
adb shell svc power stayon usb          # reverts when unplugged
adb exec-out screencap -p > shot.png
```

Compute screenshot tap coordinates from the current screen size; don't hard-code
one device's.

## README screenshots (the release path)

`docs/readme/screen-*.png` are generated from the app's own components, in a
headless browser, with synthetic data. No phone, emulator or APK:

```bash
cd companion
npm ci
npx playwright install chromium
npm run screenshots
```

The run exports the web bundle with `EXPO_PUBLIC_SCREENSHOT_MODE=1`, which makes
Metro swap the native-only modules for stubs, seeds AsyncStorage from
[`tools/screens/fixtures.ts`](../tools/screens/fixtures.ts), pins the clock and
captures at Pixel 7 metrics (412×915 dp at 2.625×).
`npm run screenshots:check` compares without writing.

The README hero is generated the same way, from the app's tokens and typefaces:

```bash
npm run hero
npm run hero -- --check
```

The hero is a restyle of the original five-part banner, not a second Today
screen; see [`tools/hero/README.md`](../tools/hero/README.md).

**Everything in `fixtures.ts` is public the moment it lands.** Invent names,
calendars, events and transcripts; use only `.example` domains; never copy from
a device, a backup, git history or an old screenshot.

`adb exec-out screencap` is for debugging a real device now, not for the README.

## Verifying a UI change actually shipped

Metro's log tells you it rebuilt, but not *what*. To prove a specific edit reached
the device, grep the served bundle for a string only the new code contains:

```bash
curl -s '…/.virtual-metro-entry.bundle?platform=android&dev=true&minify=false' -o /tmp/b.js
grep -c 'some-class-only-in-the-new-version' /tmp/b.js
```

This is how the Alert icon bug was pinned on the component rather than on a stale
bundle, after three "fixes" appeared to change nothing.
