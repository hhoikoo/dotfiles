# Location of this repo
export DOTFILES="${DOTFILES:-$HOME/.dotfiles}"

export LANG="${LANG:-en_US.UTF-8}"
export EDITOR=nvim

# bat and delta use the terminal's 16-colour palette (Ghostty jellybeans-hc)
export BAT_THEME="${BAT_THEME:-ansi}"

# ripgrep searches hidden files (stow packages use dot-names); set here so Neovim and non-interactive shells get it
export RIPGREP_CONFIG_PATH="${RIPGREP_CONFIG_PATH:-$HOME/.config/ripgrep/rc}"

# lazygit reads one config on macOS and Linux (its macOS default is ~/Library/Application Support)
export LG_CONFIG_FILE="${LG_CONFIG_FILE:-$HOME/.config/lazygit/config.yml}"

# antidote clones plugins here on macOS and Linux (its macOS default is ~/Library/Caches/antidote); .zshrc puts zsh-completions on fpath from this path
export ANTIDOTE_HOME="${ANTIDOTE_HOME:-${XDG_CACHE_HOME:-$HOME/.cache}/antidote}"

# Put user-local binaries first on PATH (no duplicates)
typeset -U path
path=("$HOME/.local/bin" $path)

# mise shims: mise tools for non-interactive shells (scripts, ssh commands, agents); .zshrc activates mise fully
path=("$HOME/.local/bin" "${XDG_DATA_HOME:-$HOME/.local/share}/mise/shims" $path)

# Rust toolchain
[[ -r $HOME/.cargo/env ]] && source "$HOME/.cargo/env"

# Herdr terminals on Linux outlive the SSH login that started them, so the forwarded agent socket they inherited is gone or the empty systemd one. ~/.ssh/rc (ssh/rc) links the latest forwarded socket to a fixed path; use it while it answers.
if [[ -n ${HC_TERMINAL_ID:-} && $OSTYPE == linux* && -S $HOME/.ssh/agent.sock ]]; then
  SSH_AUTH_SOCK=$HOME/.ssh/agent.sock ssh-add -l >/dev/null 2>&1
  (( $? != 2 )) && export SSH_AUTH_SOCK=$HOME/.ssh/agent.sock
fi

# macOS: apps that launchd starts (Herdr, then the Claude Code and Codex sessions inside it) get the empty Apple agent socket, because launchd's own SSH_AUTH_SOCK wins over `launchctl setenv`. Their commands run in non-login zsh, which skips .zprofile, so point every zsh at the Homebrew agent here.
if [[ $OSTYPE == darwin* && -S $HOME/.ssh/brew-agent.sock ]]; then
  export SSH_AUTH_SOCK=$HOME/.ssh/brew-agent.sock
fi
