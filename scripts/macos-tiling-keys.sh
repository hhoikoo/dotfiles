#!/usr/bin/env bash
# Set the macOS Window tiling keyboard shortcuts (symbolic hotkey ids 237-243 and 248-251). Idempotent: writes only the ids that differ.
# Usage: scripts/macos-tiling-keys.sh [--check]   (--check only reports; exit 1 when an id differs)
set -euo pipefail

log()  { printf '%-5s %s\n' "$1" "$2"; }
warn() { printf 'warn  %s\n' "$1" >&2; }

if [[ $(uname -s) != Darwin ]]; then
  log skip "not macOS"
  exit 0
fi

DOMAIN=com.apple.symbolichotkeys
# id:ascii:keycode:modifiers (ascii 65535 means no character). Modifier bits: 0x40000 control, 0x80000 option, 0x20000 shift, 0x200000 numeric pad and 0x800000 fn, which macOS sets for arrow keys.
KEYS=(
  237:65535:36:786432
  238:99:8:786432
  239:114:15:786432
  240:65535:123:11272192
  241:65535:124:11272192
  242:65535:126:11272192
  243:65535:125:11272192
  248:65535:123:11403264
  249:65535:124:11403264
  250:65535:126:11403264
  251:65535:125:11403264
)

# Current "enabled ascii keycode modifiers type" of one id, empty when unset
current() {
  local plist f out=""
  plist="$(defaults export "$DOMAIN" - 2>/dev/null)" || return 0
  for f in enabled value.parameters.0 value.parameters.1 value.parameters.2 value.type; do
    out+="$(plutil -extract "AppleSymbolicHotKeys.$1.$f" raw -o - - <<<"$plist" 2>/dev/null || echo -) "
  done
  printf '%s' "${out% }"
}

changed=()
for entry in "${KEYS[@]}"; do
  IFS=: read -r id ascii code mods <<<"$entry"
  [[ "$(current "$id")" == "true $ascii $code $mods standard" ]] && continue
  if [[ ${1:-} == --check ]]; then
    changed+=("$id")
    continue
  fi
  defaults write "$DOMAIN" AppleSymbolicHotKeys -dict-add "$id" \
    "<dict><key>enabled</key><true/><key>value</key><dict><key>parameters</key><array><integer>$ascii</integer><integer>$code</integer><integer>$mods</integer></array><key>type</key><string>standard</string></dict></dict>"
  changed+=("$id")
done

if [[ ${1:-} == --check ]]; then
  [[ ${#changed[@]} -eq 0 ]] || { echo "tiling shortcuts differ: ${changed[*]}"; exit 1; }
  exit 0
fi

if [[ ${#changed[@]} -eq 0 ]]; then
  log skip "tiling shortcuts already set"
  exit 0
fi

# Apply without logout, then read the values back
/System/Library/PrivateFrameworks/SystemAdministration.framework/Resources/activateSettings -u || warn "activateSettings failed; log out to apply"
for id in "${changed[@]}"; do
  for entry in "${KEYS[@]}"; do
    IFS=: read -r kid ascii code mods <<<"$entry"
    if [[ $kid == "$id" && "$(current "$id")" != "true $ascii $code $mods standard" ]]; then
      warn "tiling shortcut $id did not read back as written"
      exit 1
    fi
  done
done
log "done" "tiling shortcuts set: ${changed[*]}"
