#!/usr/bin/env bash
# Print the stow packages for this host, one per line: herdr-core wherever Herdr runs, herdr-app
# on desktops (scripts/herdr-mode.sh decides).
# Usage: scripts/packages.sh
set -euo pipefail

printf '%s\n' zsh tmux git mise ohmyposh nvim fd ripgrep lazygit bin claude codex gemini opencode
[[ $(uname -s) == Darwin ]] && printf '%s\n' ghostty
case $("$(dirname "${BASH_SOURCE[0]}")/herdr-mode.sh") in
  app) printf '%s\n' herdr-core herdr-app ;;
  core) printf '%s\n' herdr-core ;;
esac
exit 0
