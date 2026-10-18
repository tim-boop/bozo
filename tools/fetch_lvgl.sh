#!/usr/bin/env bash
set -euo pipefail

version=9.3.0
dest=lib/lvgl

if [ -d "$dest" ]; then
  echo "lib/lvgl already exists; leaving it alone."
  exit 0
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

url="https://github.com/lvgl/lvgl/archive/refs/tags/v${version}.tar.gz"
echo "Fetching LVGL ${version}..."
curl -fL "$url" -o "$tmp/lvgl.tar.gz"
tar -xzf "$tmp/lvgl.tar.gz" -C "$tmp"
mv "$tmp/lvgl-${version}" "$dest"

echo "LVGL ${version} is in ${dest}."
