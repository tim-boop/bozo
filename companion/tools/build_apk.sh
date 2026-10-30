#!/usr/bin/env bash
# Builds the standalone release APK and verifies it is installable. Human
# progress goes to stderr; the APK path is the only thing on stdout, so callers
# and CI can capture it. `tools/release.sh` adds the install on top of this.
set -euo pipefail

cd "$(dirname "$0")/.."
# shellcheck source=tools/android_env.sh
. ./tools/android_env.sh

APK=android/app/build/outputs/apk/release/app-release.apk
LOG="/tmp/bozo-companion-dev/release.log"
mkdir -p "$(dirname "$LOG")"

say() { printf '\n=== %s\n' "$1" >&2; }
die() { printf '\nFAILED: %s\n' "$1" >&2; exit 1; }

say "Prebuild (regenerates android/ from app.json + plugins/)"
npx expo prebuild --platform android --no-install >&2

grep -qx 'reactNativeArchitectures=arm64-v8a' android/gradle.properties \
  || die "android/gradle.properties lost the arm64-only setting (see docs/BUILD.md)"

say "Assemble release (bundles the JS into the APK)"
if ! (cd android && ./gradlew assembleRelease --console=plain) 2>&1 | tee "$LOG" | tail -20 >&2; then
  die "gradle build failed - full log in $LOG"
fi
[ -f "$APK" ] || die "no APK at $APK - full log in $LOG"

say "Verify the APK is standalone"
# Capture listing first so grep doesn't close the pipe early and SIGPIPE unzip under pipefail.
LISTING="$(unzip -l "$APK")"
case "$LISTING" in
  *assets/index.android.bundle*) printf 'index.android.bundle present\n' >&2 ;;
  *) die "the APK has no JS bundle in it - it would still need Metro" ;;
esac

say "Verify no Google client id is baked in"
BUNDLE="$(unzip -p "$APK" assets/index.android.bundle)"
FOUND="$(printf '%s' "$BUNDLE" | grep -Eo '[0-9]{10}-[a-z0-9]{20,}\.apps\.googleusercontent\.com' || true)"
[ -z "$FOUND" ] \
  || die "a Google client id is baked into this release ($FOUND) - it must ship none (docs/GOOGLE_ACCOUNTS.md)"
printf 'no client id in the bundle\n' >&2

say "Verify the APK carries the version in app.json"
VERSION="$(node -p "require('./app.json').expo.version")"
AAPT="$(command -v aapt || ls "$ANDROID_HOME"/build-tools/*/aapt 2>/dev/null | sort -V | tail -1 || true)"
if [ -n "$AAPT" ]; then
  NAME="$("$AAPT" dump badging "$APK" | sed -n "s/^package:.*versionName='\([^']*\)'.*/\1/p")"
  [ "$NAME" = "$VERSION" ] \
    || die "APK versionName '$NAME' != app.json $VERSION - did prebuild pick up the version?"
  printf 'versionName %s\n' "$NAME" >&2
else
  printf 'WARNING: no aapt found - skipped the versionName check\n' >&2
fi

MERGED=android/app/build/intermediates/merged_manifest/release/*/AndroidManifest.xml
grep -qs 'expo.modules.blelink.BootReceiver' $MERGED \
  && printf 'BootReceiver present (the link returns after a reboot)\n' >&2 \
  || printf 'WARNING: no BootReceiver in the merged manifest - a reboot will end the link\n' >&2

printf '%s\n' "$APK"
