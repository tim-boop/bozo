#!/usr/bin/env bash
# Proves companion/src/protocol/signature.ts still hashes identically to
# model::event_list_signature() in ../src/model/event.h.
#
# Run this whenever EITHER side's hash changes. If they drift, the device thinks
# every day is stale and re-syncs forever - a silent battery leak, not a crash,
# which is exactly the kind of bug that survives code review.
#
#   ./tools/sig_parity.sh
set -euo pipefail
cd "$(dirname "$0")"
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT

g++ -std=c++17 -I ../../src -o "$out/sig_parity" sig_parity.cpp
"$out/sig_parity" > "$out/cpp.txt"
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON sig_parity.ts > "$out/ts.txt"

if diff -u "$out/cpp.txt" "$out/ts.txt"; then
  echo "PARITY OK - $(wc -l < "$out/cpp.txt") vectors identical (C++ vs TypeScript)"
else
  echo "PARITY FAILED - the signature mirror has drifted" >&2
  exit 1
fi
