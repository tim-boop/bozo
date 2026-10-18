#!/usr/bin/env bash
# Starts Metro if needed and keeps `adb reverse tcp:8081 tcp:8081` alive in the
# background across USB reconnects.
set -euo pipefail

default_sdk="$HOME/Android/Sdk"
[ -d "$HOME/Library/Android/sdk" ] && default_sdk="$HOME/Library/Android/sdk"
[ -d "$HOME/Android" ] && [ ! -d "$default_sdk" ] && default_sdk="$HOME/Android"

export ANDROID_HOME="${ANDROID_HOME:-$default_sdk}"
export ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-$ANDROID_HOME}"
export PATH="$ANDROID_HOME/platform-tools:$PATH"

cd "$(dirname "$0")/.."

PORT=8081
RUN_DIR="/tmp/bozo-companion-dev"
mkdir -p "$RUN_DIR"
REVERSE_PID_FILE="$RUN_DIR/reverse.pid"

port_owner() {
  if command -v lsof >/dev/null 2>&1; then
    lsof -ti "tcp:$PORT" -sTCP:LISTEN 2>/dev/null | head -1
  else
    ss -ltnp 2>/dev/null | awk -v p=":$PORT " '$0 ~ p && match($0, /pid=[0-9]+/) { print substr($0, RSTART+4, RLENGTH-4); exit }'
  fi
}

detach() {
  if command -v setsid >/dev/null 2>&1; then
    setsid nohup "$@"
  else
    nohup "$@"
  fi
}

if [ -z "$(port_owner)" ]; then
  echo "Starting Metro on :$PORT..."
  detach npx expo start --dev-client --port "$PORT" > "$RUN_DIR/metro.log" 2>&1 &
  disown
  for _ in $(seq 1 30); do
    [ -n "$(port_owner)" ] && break
    sleep 1
  done
  if [ -z "$(port_owner)" ]; then
    echo "Metro did not come up - check $RUN_DIR/metro.log" >&2
    exit 1
  fi
else
  echo "Metro already running on :$PORT."
fi

adb reverse "tcp:$PORT" "tcp:$PORT" >/dev/null 2>&1 || true

if [ ! -f "$REVERSE_PID_FILE" ] || ! kill -0 "$(cat "$REVERSE_PID_FILE" 2>/dev/null)" 2>/dev/null; then
  detach bash -c "
    while true; do
      adb reverse tcp:$PORT tcp:$PORT >/dev/null 2>&1 || true
      sleep 2
    done
  " > "$RUN_DIR/reverse.log" 2>&1 &
  disown
  echo $! > "$REVERSE_PID_FILE"
  echo "Keep-alive loop started (pid $(cat "$REVERSE_PID_FILE"))."
else
  echo "Keep-alive loop already running (pid $(cat "$REVERSE_PID_FILE"))."
fi

echo
echo "Ready. Metro log: $RUN_DIR/metro.log"
echo "To stop keep-alive: kill \$(cat $REVERSE_PID_FILE)"
