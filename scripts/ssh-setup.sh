#!/usr/bin/env bash
# Install ssh/github.conf into ~/.ssh/config.d (and ssh/rc into ~/.ssh on Linux; ssh/macos.conf and the Homebrew ssh-agent LaunchAgent on macOS) and make ~/.ssh/config include that directory first. Idempotent; never prints the contents of ~/.ssh/config.
# Usage: scripts/ssh-setup.sh
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
SSH_DIR="$HOME/.ssh"
CONFIG="$SSH_DIR/config"
INCLUDE='Include ~/.ssh/config.d/*'

log() { printf '%-5s %s\n' "$1" "$2"; }

umask 077
mkdir -p "$SSH_DIR" "$SSH_DIR/config.d"
chmod 700 "$SSH_DIR"

# A copy, not a link: ~/.ssh must not depend on where the repo checkout is
if cmp -s "$REPO/ssh/github.conf" "$SSH_DIR/config.d/github.conf"; then
  log skip "$HOME/.ssh/config.d/github.conf up to date"
else
  install -m 644 "$REPO/ssh/github.conf" "$SSH_DIR/config.d/github.conf"
  log "done" "$HOME/.ssh/config.d/github.conf installed"
fi

# Linux only: keep a forwarded agent reachable from Herdr terminals at ~/.ssh/agent.sock. An rc
# file that is not ours is left alone.
if [[ $(uname -s) == Linux ]]; then
  if [[ ! -e $SSH_DIR/rc ]] || cmp -s "$REPO/ssh/rc" "$SSH_DIR/rc" || grep -q 'agent.sock' "$SSH_DIR/rc"; then
    if cmp -s "$REPO/ssh/rc" "$SSH_DIR/rc" 2>/dev/null; then
      log skip "$HOME/.ssh/rc up to date"
    else
      install -m 755 "$REPO/ssh/rc" "$SSH_DIR/rc"
      log "done" "$HOME/.ssh/rc installed"
    fi
  else
    log warn "$HOME/.ssh/rc exists and is not ours; left alone"
  fi
fi

# macOS: Homebrew's OpenSSH with its own agent, started at login by a LaunchAgent (bin/.local/bin/ssh-agent-brew)
if [[ $(uname -s) == Darwin ]]; then
  if cmp -s "$REPO/ssh/macos.conf" "$SSH_DIR/config.d/macos.conf"; then
    log skip "$HOME/.ssh/config.d/macos.conf up to date"
  else
    install -m 644 "$REPO/ssh/macos.conf" "$SSH_DIR/config.d/macos.conf"
    log "done" "$HOME/.ssh/config.d/macos.conf installed"
  fi
  label=com.dotfiles.ssh-agent
  plist="$HOME/Library/LaunchAgents/$label.plist"
  mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
  new="$(cat <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key>
  <array>
    <string>$HOME/.local/bin/ssh-agent-brew</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/$label.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/$label.log</string>
</dict>
</plist>
PLIST
)"
  if [[ ! -x /opt/homebrew/bin/ssh-agent ]]; then
    log warn "Homebrew openssh is not installed; run make install for the ssh-agent LaunchAgent"
  elif [[ $new == "$(cat "$plist" 2>/dev/null)" ]] && launchctl print "gui/$(id -u)/$label" >/dev/null 2>&1; then
    log skip "ssh-agent LaunchAgent $label up to date and running"
  else
    printf '%s\n' "$new" >"$plist"
    launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
    # bootstrap can fail right after bootout (launchd race) or without a GUI domain (ssh), so retry and then warn
    loaded=0
    for _ in 1 2 3 4 5; do
      if launchctl bootstrap "gui/$(id -u)" "$plist" 2>/dev/null; then loaded=1; break; fi
      sleep 1
    done
    if (( loaded )); then
      log "done" "ssh-agent LaunchAgent $plist (open a new terminal to use it)"
    else
      log warn "launchctl bootstrap failed for $plist; load it from a GUI session"
    fi
  fi
fi

# Include must come first: ssh uses the first value it finds for each option
if [[ ! -e $CONFIG ]]; then
  printf '%s\n' "$INCLUDE" >"$CONFIG"
  chmod 600 "$CONFIG"
  log "done" "$HOME/.ssh/config created with the Include line"
elif [[ $(head -n 1 "$CONFIG") == "$INCLUDE" ]]; then
  log skip "ssh config already starts with the Include line"
else
  tmp="$(mktemp "$SSH_DIR/config.XXXXXX")"
  trap 'rm -f "${tmp:?}"' EXIT
  { printf '%s\n' "$INCLUDE"; cat "$CONFIG"; } >"$tmp"
  # Keep the original mode (the new file starts at 600 from umask 077)
  chmod "$(stat -c '%a' "$CONFIG" 2>/dev/null || stat -f '%Lp' "$CONFIG")" "$tmp"
  mv "$tmp" "$CONFIG"
  trap - EXIT
  log "done" "Include line added at the top of ~/.ssh/config"
fi
