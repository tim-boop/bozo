#!/usr/bin/env bash
# Builds and installs the standalone release APK (with JS bundle embedded so
# BleLinkService's headless task works without Metro). Signed with the template
# debug keystore so it installs cleanly over debug builds without losing state.
set -euo pipefail

default_sdk="$HOME/Android/Sdk"
[ -d "$HOME/Library/Android/sdk" ] && default_sdk="$HOME/Library/Android/sdk"
[ -d "$HOME/Android" ] && [ ! -d "$default_sdk" ] && default_sdk="$HOME/Android"

export ANDROID_HOME="${ANDROID_HOME:-$default_sdk}"
export ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-$ANDROID_HOME}"
export PATH="$ANDROID_HOME/platform-tools:$PATH"

cd "$(dirname "$0")/.."

PKG=io.github.timboop.bozo
APK=android/app/build/outputs/apk/release/app-release.apk
LOG="/tmp/bozo-companion-dev/release.log"
mkdir -p "$(dirname "$LOG")"

step() { printf '\n=== %s\n' "$1"; }
fail() { printf '\nFAILED: %s\n' "$1" >&2; exit 1; }

step "Prebuild (regenerates android/ from app.json + plugins/)"
npx expo prebuild --platform android --no-install

grep -qx 'reactNativeArchitectures=arm64-v8a' android/gradle.properties \
  || fail "android/gradle.properties lost the arm64-only setting (see docs/BUILD.md)"

step "Assemble release (bundles the JS into the APK)"
if ! (cd android && ./gradlew assembleRelease --console=plain) 2>&1 | tee "$LOG" | tail -20; then
  fail "gradle build failed - full log in $LOG"
fi
[ -f "$APK" ] || fail "no APK at $APK - full log in $LOG"

step "Verify the APK is standalone"
# Capture listing first so grep doesn't close the pipe early and SIGPIPE unzip under pipefail.
LISTING="$(unzip -l "$APK")"
case "$LISTING" in
  *assets/index.android.bundle*) echo "index.android.bundle present" ;;
  *) fail "the APK has no JS bundle in it - it would still need Metro" ;;
esac

# Ensure no Google OAuth client ID is baked into the bundle.
step "Verify no Google client id is baked in"
BUNDLE="$(unzip -p "$APK" assets/index.android.bundle)"
FOUND="$(printf '%s' "$BUNDLE" | grep -Eo '[0-9]{10,}-[a-z0-9]{20,}\.apps\.googleusercontent\.com' || true)"
if [ -n "$FOUND" ]; then
  fail "a Google client id is baked into this release ($FOUND) - it must ship none (docs/GOOGLE_ACCOUNTS.md)"
fi
echo "no client id in the bundle"

MERGED=android/app/build/intermediates/merged_manifest/release/*/AndroidManifest.xml
grep -qs 'expo.modules.blelink.BootReceiver' $MERGED \
  && echo "BootReceiver present (the link returns after a reboot)" \
  || echo "WARNING: no BootReceiver in the merged manifest - a reboot will end the link"

if [ -z "$(adb devices | awk 'NR>1 && $2=="device"')" ]; then
  printf '\nBuilt, but no phone is attached. Plug it in and run:\n  adb install -r %s\n' "$APK"
  exit 0
fi

step "Install and launch"
adb install -r "$APK"
adb shell am start -n "$PKG/.MainActivity" >/dev/null

cat <<EOF

Done. Standalone release installed.
To check the foreground service:
  adb shell dumpsys activity services $PKG | grep -A2 BleLinkService
EOF
