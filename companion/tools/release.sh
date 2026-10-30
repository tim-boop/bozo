#!/usr/bin/env bash
# Builds the standalone release APK (tools/build_apk.sh) and installs it on the
# attached phone. Signed with the template debug keystore so it installs cleanly
# over debug builds without losing state.
set -euo pipefail

cd "$(dirname "$0")/.."
# shellcheck source=tools/android_env.sh
. ./tools/android_env.sh

PKG=io.github.timboop.bozo

APK="$(./tools/build_apk.sh)"
[ -f "$APK" ] || { printf 'no APK at %s\n' "$APK" >&2; exit 1; }

if [ -z "$(adb devices | awk 'NR>1 && $2=="device"')" ]; then
  printf '\nBuilt, but no phone is attached. Plug it in and run:\n  adb install -r %s\n' "$APK"
  exit 0
fi

printf '\n=== Install and launch\n' >&2
adb install -r "$APK"
adb shell am start -n "$PKG/.MainActivity" >/dev/null

cat <<EOF

Done. Standalone release installed.
To check the foreground service:
  adb shell dumpsys activity services $PKG | grep -A2 BleLinkService
EOF
