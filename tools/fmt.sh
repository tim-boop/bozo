#!/usr/bin/env bash
# Format all three language trees, or check them with --check (what CI does).
set -euo pipefail
cd "$(dirname "$0")/.."

check=0
[ "${1:-}" = "--check" ] && check=1

cpp=$(git ls-files 'src/**' 'include/**' \
  | grep -E '\.(c|cc|cpp|h|hpp)$' \
  | grep -vE '^src/platform/(epaper_config\.h|port_display\.|port_lvgl\.)')

if command -v ruff >/dev/null; then
  ruff=(ruff)
else
  ruff=(uvx --from ruff==0.17.7 ruff)
fi

if [ "$check" = 1 ]; then
  "${ruff[@]}" check tools
  "${ruff[@]}" format --check tools
  clang-format --dry-run --Werror $cpp
  (cd companion && npm run format:check)
else
  "${ruff[@]}" check --fix tools
  "${ruff[@]}" format tools
  clang-format -i $cpp
  (cd companion && npm run format)
fi
