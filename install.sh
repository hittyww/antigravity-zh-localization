#!/usr/bin/env sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
TARGET_DIR="${HOME}/.gemini/config/plugins/zh-localization"

if [ "${1:-}" = "--uninstall" ]; then
  if [ -d "$TARGET_DIR" ]; then
    rm -rf "$TARGET_DIR"
    printf '[zh-localization] Uninstalled from: %s\n' "$TARGET_DIR"
  else
    printf '[zh-localization] Not installed at: %s\n' "$TARGET_DIR"
  fi
  exit 0
fi

if command -v node >/dev/null 2>&1; then
  printf '[zh-localization] Detected Node.js %s\n' "$(node --version)"
else
  printf '[zh-localization] Warning: Node.js (>= 20) not found in PATH; bundled .mjs scripts require Node.js.\n' >&2
fi

mkdir -p "$TARGET_DIR"
rm -rf "${TARGET_DIR}/skills" "${TARGET_DIR}/assets"

for f in plugin.json README.md LICENSE; do
  if [ -f "${SCRIPT_DIR}/${f}" ]; then
    cp -f "${SCRIPT_DIR}/${f}" "${TARGET_DIR}/${f}"
  fi
done

for d in assets skills; do
  if [ -d "${SCRIPT_DIR}/${d}" ]; then
    cp -R "${SCRIPT_DIR}/${d}" "${TARGET_DIR}/${d}"
  fi
done

printf '[zh-localization] Installed v2.0.0 to: %s\n' "$TARGET_DIR"
printf 'Available in Antigravity Customizations -> Plugins (takes effect on next turn).\n'
