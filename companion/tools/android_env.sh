#!/usr/bin/env bash
# Android SDK location for the companion build scripts, sourced by both.
# Override ANDROID_HOME yourself if the SDK lives somewhere else.
set -euo pipefail

default_sdk="$HOME/Android/Sdk"
[ -d "$HOME/Library/Android/sdk" ] && default_sdk="$HOME/Library/Android/sdk"
[ -d "$HOME/Android" ] && [ ! -d "$default_sdk" ] && default_sdk="$HOME/Android"

export ANDROID_HOME="${ANDROID_HOME:-$default_sdk}"
export ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-$ANDROID_HOME}"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
