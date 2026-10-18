#!/usr/bin/env bash
# Throttled PlatformIO build (-j 2 by default). All args pass through to `pio run`.
set -euo pipefail

jobs="${PIO_JOBS:-2}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pio="${PIO:-$(command -v pio || echo "$HOME/.platformio/penv/bin/pio")}"

cd "$root"
exec "$pio" run -j "$jobs" "$@"
