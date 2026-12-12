#!/usr/bin/env bash
# Install packages and tools, stow the dotfiles, and verify the result.
# Usage: scripts/install.sh [--no-packages] [-h]
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: install.sh [--no-packages] [-h]

  --no-packages   Skip steps 2-4 (system packages, shims, official installers)
  -h              Show this help

Environment:
  DOTFILES    Repo location (default: ~/.dotfiles)
  GIT_NAME    Git user.name for ~/.config/git/local
  GIT_EMAIL   Git user.email for ~/.config/git/local
  GIT_SIGN    1 to set up SSH commit signing, 0 to decline it for good (asked once when unset)
  AGENT_MARKETPLACE_DIR  Checkout of the agent marketplace for the agy plugin install (default: the Codex or Claude Code checkout)
  KB          personal or work to set up this host's kb (default: none; a role recorded by an
              earlier run is reused). Throwaway and shared VMs leave it unset.
EOF
}

NO_PACKAGES=0
for arg in "$@"; do
  case $arg in
    --no-packages) NO_PACKAGES=1 ;;
    -h | --help) usage; exit 0 ;;
    *) echo "unknown option: $arg" >&2; usage >&2; exit 2 ;;
  esac
done

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
OS="$(uname -s)"
TS="$(date +%Y%m%d-%H%M%S)"

log()  { printf '%-5s %s\n' "$1" "$2"; }
warn() { printf 'warn  %s\n' "$1" >&2; }
step() { printf '\n== %s\n' "$1"; }
have() { command -v "$1" >/dev/null 2>&1; }

if [[ -z ${DOTFILES:-} ]]; then
  DOTFILES="$HOME/.dotfiles"
fi
if [[ $REPO != "$(cd "$DOTFILES" 2>/dev/null && pwd -P || echo "$DOTFILES")" ]]; then
  warn "repo is at $REPO but DOTFILES is $DOTFILES; links will point into $REPO"
fi
export DOTFILES

if [[ $OS == Linux ]]; then
  if ! grep -qx 'ID=ubuntu' /etc/os-release 2>/dev/null; then
    warn "this script is tested on Ubuntu only"
  fi
elif [[ $OS != Darwin ]]; then
  echo "unsupported OS: $OS" >&2
  exit 1
fi

# Installers below check for ~/.local/bin on PATH before touching shell profiles
export PATH="$HOME/.local/bin:$PATH"

PKGS=()
while IFS= read -r pkg; do PKGS+=("$pkg"); done < <("$REPO/scripts/packages.sh")

# Read a prompt answer from the terminal even when stdin is a pipe
tty_usable() { ( : </dev/tty ) 2>/dev/null; }
ask() { # ask "prompt" -> sets REPLY
  printf '%s' "$1" >/dev/tty
  IFS= read -r REPLY </dev/tty || REPLY=""
}

# ---------------------------------------------------------------- 1. Preflight
step "1. Preflight"
if [[ $OS == Darwin ]]; then
  if ! have brew && [[ ! -x /opt/homebrew/bin/brew ]]; then
    echo 'Homebrew is missing. Install it, then re-run:'
    # shellcheck disable=SC2016
    echo '  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"'
    exit 1
  fi
  [[ -x /opt/homebrew/bin/brew ]] && eval "$(/opt/homebrew/bin/brew shellenv)"
  log ok "homebrew present"
else
  if sudo -n true 2>/dev/null; then
    log ok "passwordless sudo"
  else
    warn "sudo will prompt for a password"
  fi
fi

if (( NO_PACKAGES )); then
  step "2-4. Packages, shims, installers"
  log skip "--no-packages"
else
  # -------------------------------------------------------------- 2. Packages
  step "2. Packages"
  if [[ $OS == Linux ]]; then
    mapfile -t APT_PKGS < <(sed -e 's/#.*//' -e 's/[[:space:]]*$//' -e '/^$/d' "$REPO/packages/apt.txt")
    if dpkg -s "${APT_PKGS[@]}" >/dev/null 2>&1; then
      log skip "apt packages already installed"
    else
      sudo apt-get update
      sudo apt-get install -y "${APT_PKGS[@]}"
      log "done" "apt packages installed"
    fi
    if id -nG "$USER" | tr ' ' '\n' | grep -qx docker; then
      log skip "$USER in docker group"
    else
      sudo usermod -aG docker "$USER"
      log "done" "$USER added to docker group (reconnect to use docker without sudo)"
    fi
  else
    if brew bundle check --file "$REPO/packages/Brewfile" >/dev/null 2>&1; then
      log skip "brew bundle satisfied"
    elif brew bundle --file "$REPO/packages/Brewfile"; then
      log "done" "brew bundle"
    else
      warn "brew bundle reported failures; continuing"
    fi
    if compgen -G "$HOME/Library/Fonts/Jetendard*" >/dev/null; then
      log skip "Jetendard font present"
    elif have gh; then
      fontdir="$(mktemp -d)"
      if gh release download -R kuskhan/jetendard -p 'Jetendard-TTF.zip' -D "$fontdir" \
        && unzip -q "$fontdir/Jetendard-TTF.zip" -d "$fontdir/x"; then
        mkdir -p "$HOME/Library/Fonts"
        find "$fontdir/x" -name '*.ttf' -exec cp {} "$HOME/Library/Fonts/" \;
        log "done" "Jetendard font installed from GitHub release"
      else
        warn "could not install the Jetendard font"
      fi
      rm -rf "$fontdir"
    else
      warn "gh is missing; cannot install the Jetendard font"
    fi
  fi

  # --------------------------------------------------------- 3. Linux shims
  step "3. Linux shims"
  if [[ $OS == Linux ]]; then
    mkdir -p "$HOME/.local/bin"
    for pair in "batcat:bat" "fdfind:fd"; do
      src="/usr/bin/${pair%%:*}"
      dst="$HOME/.local/bin/${pair##*:}"
      if [[ $(readlink "$dst" 2>/dev/null) == "$src" ]]; then
        log ok "$dst"
      else
        ln -sfn "$src" "$dst"
        log "done" "$dst -> $src"
      fi
    done
  else
    log skip "not Linux"
  fi

  # ------------------------------------------------- 4. Official installers
  step "4. Official installers"
  if have mise; then
    log skip "mise"
  else
    MISE_INSTALL_HELP=0 curl https://mise.run | sh
    # The installer may append an activation line; .zshrc already activates mise
    if [[ -f $HOME/.bashrc ]]; then
      sed -i.bak '/mise activate bash/d' "$HOME/.bashrc" && rm -f "$HOME/.bashrc.bak"
    fi
    log "done" "mise"
  fi

  if have uv; then
    log skip "uv"
  else
    curl -LsSf https://astral.sh/uv/install.sh | env UV_NO_MODIFY_PATH=1 sh
    log "done" "uv"
  fi

  if [[ $OS == Linux ]]; then
    if have oh-my-posh; then
      log skip "oh-my-posh"
    else
      curl -s https://ohmyposh.dev/install.sh | bash -s -- -d "$HOME/.local/bin"
      log "done" "oh-my-posh"
    fi
  fi

  if [[ $OS == Linux ]]; then
    if have claude; then
      log skip "claude"
    else
      curl -fsSL https://claude.ai/install.sh | bash
      log "done" "claude"
    fi
    if have codex; then
      log skip "codex"
    else
      curl -fsSL https://chatgpt.com/codex/install.sh | CODEX_NON_INTERACTIVE=1 sh
      log "done" "codex"
    fi
    # The agy bootstrap script takes no --skip-path; it ends by running "agy install", which takes --skip-path and --skip-aliases, so both are added there and the stowed shell profiles stay untouched
    # shellcheck disable=SC2016 # $BINARY_PATH is text in the downloaded script, not a variable here
    agy_flags='s/"$BINARY_PATH" install/"$BINARY_PATH" install --skip-path --skip-aliases/'
    if have agy; then
      log skip "agy"
    elif curl -fsSL https://antigravity.google/cli/install.sh | sed "$agy_flags" | bash && [[ -x $HOME/.local/bin/agy ]]; then
      log "done" "agy"
    else
      warn "agy install failed"
    fi
  else
    have claude || echo "hint: install Claude Code: curl -fsSL https://claude.ai/install.sh | bash"
    have codex || echo "hint: install Codex: curl -fsSL https://chatgpt.com/codex/install.sh | sh"
    have agy || echo "hint: install agy: brew install --cask antigravity-cli"
  fi

  # opencode 2.x: the official installer on macOS, where it runs local models; --no-modify-path keeps the stowed shell profiles untouched (.zprofile puts ~/.opencode/bin on PATH)
  if [[ $OS == Darwin ]]; then
    if [[ -x $HOME/.opencode/bin/opencode ]]; then
      log skip "opencode"
    elif curl -fsSL https://opencode.ai/v2/install | bash -s -- --no-modify-path; then
      log "done" "opencode"
    else
      warn "opencode install failed"
    fi
  fi

  # Herdr: the app where there is a desktop (its installer adds herdr-core), core alone
  # on headless Linux. Both installers update when re-run, so run them only when missing;
  # the app updates itself and core, make update covers a core-only machine.
  herdr_mode="$("$REPO/scripts/herdr-mode.sh")"
  herdr_app=no
  if [[ -d $HOME/Applications/Herdr.app || -d /Applications/Herdr.app || -x ${XDG_DATA_HOME:-$HOME/.local/share}/herdr-app/herdr-app ]]; then
    herdr_app=yes
  fi
  case $herdr_mode in
    app)
      if [[ $herdr_app == yes ]]; then
        log skip "herdr app"
      elif curl -fsSL https://releases.herdr.dev/app/install.sh | sh; then
        log "done" "herdr app"
      else
        warn "herdr app install failed"
      fi
      ;;
    core)
      if have herdr-core || [[ -e $HOME/.local/bin/herdr-core ]]; then
        log skip "herdr-core"
      elif curl -fsSL https://releases.herdr.dev/core/install.sh | sh; then
        log "done" "herdr-core"
      else
        warn "herdr-core install failed"
      fi
      ;;
    none) log skip "herdr (HERDR_MODE=none)" ;;
  esac
fi

# ------------------------------------------------------------ 5. Directories
step "5. Directories"
# Pre-creating these keeps stow from replacing them with a single symlink
mkdir -p "$HOME/.config" "$HOME/.config/tmux" "$HOME/.local/bin" "$HOME/.claude/skills" "$HOME/.claude/rules" "$HOME/.claude/agents" "$HOME/.codex" "$HOME/.gemini"
# opencode writes package.json, bun.lock, node_modules and service.json next to its stowed files
mkdir -p "$HOME/.config/opencode/agents"
# Herdr core writes its own state next to its templates, so the templates folder must not be a link into the repo
mkdir -p "$HOME/.config/herdr-core/templates"
# The Herdr app rewrites files in its folder (AGENTS.md, the .d.ts files, layout state, a mod's jsconfig.json), so each folder that holds stowed files is created first and stow links the files one by one
herdr_app_pkg=0
for pkg in "${PKGS[@]}"; do [[ $pkg == herdr-app ]] && herdr_app_pkg=1; done
if (( herdr_app_pkg )); then
  mkdir -p "$HOME/.config/herdr-app/layouts" "$HOME/.config/herdr-app/themes" "$HOME/.local/share/herdr-app"
  for dir in "$REPO"/herdr-app/.config/herdr-app/mods/*/; do
    mkdir -p "$HOME/.config/herdr-app/mods/$(basename "$dir")"
  done
  # Herdr opens the layout named by "layout" in its shared.json and starts in its own main layout when the key is missing; shared.json is Herdr's per host state, so it is not stowed and only a missing key is set, which keeps a layout the user switched to by hand
  shared="$HOME/.config/herdr-app/shared.json"
  if [[ ! -s $shared ]]; then
    printf '{"layout":"Herdr-Plus"}\n' > "$shared"
  elif [[ -z $(jq -r '.layout // empty' "$shared" 2>/dev/null) ]]; then
    tmp=$(mktemp)
    if jq '.layout = "Herdr-Plus"' "$shared" > "$tmp"; then mv "$tmp" "$shared"; else rm -f "$tmp"; warn "could not set the Herdr layout in $shared"; fi
  fi
fi
log ok "directories ready"

# ------------------------------------------------------ 6. Back up and stow
step "6. Back up conflicts, then stow"
if [[ $OS == Darwin ]]; then
  BACKUP="$HOME/.Trash/setup-backup-$TS"
else
  BACKUP="$HOME/.local/share/dotfiles-backup/$TS"
fi
moved=0
for pkg in "${PKGS[@]}"; do
  while IFS= read -r -d '' f; do
    rel="${f#"$REPO/$pkg/"}"
    target="$HOME/$rel"
    [[ -e $target || -L $target ]] || continue
    resolved="$(readlink -f "$target" 2>/dev/null || true)"
    [[ $resolved == "$REPO"/* ]] && continue
    mkdir -p "$BACKUP/$(dirname "$rel")"
    mv "$target" "$BACKUP/$rel"
    log "done" "backed up ~/$rel"
    moved=1
  done < <(find "$REPO/$pkg" \( -type f -o -type l \) -print0)
done
if (( moved )); then log "done" "backups in $BACKUP"; else log ok "no conflicts"; fi

# Keep per-machine Claude settings out of commits (see scripts/settings-filter.sh)
for kv in "clean:scripts/settings-filter.sh clean" "smudge:scripts/settings-filter.sh smudge" "required:true"; do
  key="filter.claude-settings.${kv%%:*}"
  if [[ $(git -C "$REPO" config --get "$key" 2>/dev/null) == "${kv#*:}" ]]; then
    log ok "git $key"
  else
    git -C "$REPO" config "$key" "${kv#*:}"
    log "done" "git $key"
  fi
done

if ! have stow; then
  echo "stow is missing; install it (apt/brew) or drop --no-packages" >&2
  exit 1
fi
stow -d "$REPO" -t "$HOME" --restow "${PKGS[@]}"
log ok "stowed: ${PKGS[*]}"

# Herdr refuses a link handler (link.js) that is a symlink out of its folder, so the mods under copied/ are installed as copies. A copy is written only when its content changes, because every write into a mod's folder reloads the mod.
if (( herdr_app_pkg )); then
  copied="$REPO/herdr-app/.local/share/herdr-app/copied"
  while IFS= read -r -d '' f; do
    rel="${f#"$copied/"}"
    dst="$HOME/.config/herdr-app/$rel"
    mkdir -p "$(dirname "$dst")"
    if [[ ! -L $dst ]] && cmp -s "$f" "$dst"; then
      log ok "herdr-app/$rel"
    else
      rm -f "$dst"
      install -m 644 "$f" "$dst"
      log "done" "herdr-app/$rel copied"
    fi
  done < <(find "$copied" -type f -print0)
fi

# ------------------------------------------------------------ 7. Post-stow
step "7. Post-stow"
if have mise; then
  mise install --yes >/dev/null
  log ok "mise tools installed"
fi
if have uv && [[ ! -e $HOME/.local/bin/python3 ]]; then
  uv python install 3.14 --default
  log "done" "python 3.14"
else
  log skip "python3"
fi
if have tldr && [[ ! -d ${XDG_CACHE_HOME:-$HOME/.cache}/tealdeer ]]; then
  tldr --update || warn "tldr --update failed"
  log "done" "tldr cache"
else
  log skip "tldr cache"
fi
# antidote is part of the zsh config, so it is installed even with --no-packages
if [[ -d $HOME/.antidote ]]; then
  log skip "antidote"
else
  git clone --depth=1 https://github.com/mattmc3/antidote "$HOME/.antidote"
  log "done" "antidote"
fi
if have zsh && [[ ! -s $HOME/.zsh_plugins.zsh ]]; then
  # First interactive start clones and bundles the plugins
  zsh -i -c exit >/dev/null 2>&1 || true
  log "done" "plugin bundle"
else
  log skip "plugin bundle"
fi
# Neovim plugins follow the tracked lockfile. `make update` moves the lockfile on one
# machine; after `git pull`, this moves the other machines' plugins to the same revisions
# so the next `make update` there does not start from stale ones. First nvim start
# installs from the lockfile itself, so a machine with no plugins yet is skipped.
nvim_lock="$REPO/nvim/.config/nvim/nvim-pack-lock.json"
nvim_pack="${XDG_DATA_HOME:-$HOME/.local/share}/nvim/site/pack/core/opt"
nvim_stale() {
  local name rev
  while read -r name rev; do
    [[ -d $nvim_pack/$name ]] || continue
    [[ $(git -C "$nvim_pack/$name" rev-parse HEAD 2>/dev/null) == "$rev" ]] || echo "$name"
  done < <(jq -r '.plugins | to_entries[] | "\(.key) \(.value.rev)"' "$nvim_lock")
}
nvim_sync() {
  nvim --headless "+lua vim.pack.update(nil, { target = 'lockfile', force = true, offline = $1 })" +qa >/dev/null 2>&1 || true
}
if ! have nvim || ! have jq || [[ ! -f $nvim_lock || ! -d $nvim_pack ]]; then
  log skip "nvim plugins"
elif [[ -z $(nvim_stale) ]]; then
  log ok "nvim plugins match lockfile"
else
  nvim_sync true
  [[ -z $(nvim_stale) ]] || nvim_sync false
  if [[ -z $(nvim_stale) ]]; then
    log "done" "nvim plugins moved to lockfile"
  else
    warn "nvim plugins differ from lockfile: $(nvim_stale | tr '\n' ' ')"
  fi
fi
# Codex: no update check, no startup notices, no analytics, feedback or OpenTelemetry. Merged into the untracked
# ~/.codex/config.toml, which also holds per-host trust entries.
if have python3 && { have codex || [[ -d $HOME/.codex ]]; }; then
  python3 "$REPO/scripts/codex-config.py" || warn "codex config merge failed"
fi
# Agent plugins from github.com/hhoikoo/agent-marketplace (marketplace name: hhoikoo)
MARKETPLACE_REPO=hhoikoo/agent-marketplace
if have claude; then
  if claude plugin marketplace list 2>/dev/null | grep -q '❯ hhoikoo$'; then
    log skip "claude marketplace hhoikoo"
  elif claude plugin marketplace add "$MARKETPLACE_REPO" >/dev/null; then
    # marketplace add rewrites the settings entry without autoUpdate
    settings="$REPO/claude/.claude/settings.json"
    jq '.extraKnownMarketplaces.hhoikoo.autoUpdate = true' "$settings" >"$settings.tmp" && mv "$settings.tmp" "$settings"
    log "done" "claude marketplace hhoikoo"
  else
    warn "claude plugin marketplace add $MARKETPLACE_REPO failed"
  fi
  for plugin in work slash-menu writing diagram; do
    if claude plugin list 2>/dev/null | grep -q "❯ $plugin@hhoikoo$"; then
      log skip "claude plugin $plugin"
    elif claude plugin install "$plugin@hhoikoo" >/dev/null; then
      log "done" "claude plugin $plugin"
    else
      warn "claude plugin install $plugin@hhoikoo failed"
    fi
  done
fi
if have codex; then
  if codex plugin marketplace list 2>/dev/null | grep -q '^hhoikoo '; then
    log skip "codex marketplace hhoikoo"
  elif codex plugin marketplace add "$MARKETPLACE_REPO" >/dev/null; then
    log "done" "codex marketplace hhoikoo"
  else
    warn "codex plugin marketplace add $MARKETPLACE_REPO failed"
  fi
  # -m skips fetching remote marketplaces (openai-curated-remote takes about a minute)
  for plugin in work writing diagram; do
    if codex plugin list -m hhoikoo 2>/dev/null | grep -qE "^$plugin@hhoikoo +installed"; then
      log skip "codex plugin $plugin"
    elif codex plugin add "$plugin@hhoikoo" >/dev/null; then
      log "done" "codex plugin $plugin"
    else
      warn "codex plugin add $plugin@hhoikoo failed"
    fi
  done
fi
# agy has no command to add a third-party marketplace, so it installs the plugin from a checkout of the marketplace
# (AGENT_MARKETPLACE_DIR, else the Codex or Claude Code checkout). Installing again replaces the copy, which is how an update lands.
if have agy; then
  mp_dir="${AGENT_MARKETPLACE_DIR:-}"
  if [[ -z $mp_dir ]] && have codex; then
    mp_dir="$(codex plugin marketplace list 2>/dev/null | awk '$1 == "hhoikoo" {print $2}')"
  fi
  if [[ -z $mp_dir || ! -d $mp_dir/plugins/work ]]; then
    mp_dir="$HOME/.claude/plugins/marketplaces/hhoikoo"
  fi
  if [[ ! -d $mp_dir/plugins/work ]]; then
    warn "no checkout of $MARKETPLACE_REPO found; set AGENT_MARKETPLACE_DIR to install the agy plugin"
  else
    for plugin in work writing diagram; do
      if [[ ! -d $mp_dir/plugins/$plugin ]]; then
        warn "no plugins/$plugin in $mp_dir; update the checkout to install it for agy"
      elif agy plugin install "$mp_dir/plugins/$plugin" >/dev/null; then
        log "done" "agy plugin $plugin"
      else
        warn "agy plugin install $mp_dir/plugins/$plugin failed"
      fi
    done
  fi
fi
# The linters of the writing and diagram plugins run from any shell and any CLI through links into ~/.local/bin that point at the
# stable marketplace clone (Claude Code keeps it current); each bin/ wrapper resolves its own path, so the link works
mp_clone="$HOME/.claude/plugins/marketplaces/hhoikoo/plugins"
for entry in writing:slop-lint diagram:diagram-lint; do
  plugin="${entry%%:*}" tool="${entry##*:}"
  target="$mp_clone/$plugin/bin/$tool"
  if [[ ! -e $target ]]; then
    warn "$target missing; install the $plugin plugin, then rerun to link $tool"
  elif [[ $(readlink "$HOME/.local/bin/$tool" 2>/dev/null) == "$target" ]]; then
    log skip "link $tool"
  else
    ln -sfn "$target" "$HOME/.local/bin/$tool" && log "done" "link $tool"
  fi
done
# User skills: one link per skill into each tool's user skills folder (Claude Code reads ~/.claude/skills directly)
if have codex; then
  "$REPO/scripts/link-agent-skills.sh" "${CODEX_HOME:-$HOME/.codex}/skills" || warn "linking skills for codex failed"
fi
if have agy; then
  "$REPO/scripts/link-agent-skills.sh" "$HOME/.gemini/config/skills" || warn "linking skills for agy failed"
fi
# opencode: user skills, the rules as instructions and the agent-marketplace plugin (opencode/server.ts at the repo root),
# and a background service that skips ~/.claude/skills, so opencode reads only its own copies; the service is never restarted here
opencode_bin="$(command -v opencode 2>/dev/null || echo "$HOME/.opencode/bin/opencode")"
if [[ -x $opencode_bin ]]; then
  "$REPO/scripts/link-agent-skills.sh" "${XDG_CONFIG_HOME:-$HOME/.config}/opencode/skills" || warn "linking skills for opencode failed"
  if have python3; then
    python3 "$REPO/scripts/opencode-config.py" || warn "opencode config merge failed"
  fi
  if [[ $("$opencode_bin" service get 2>/dev/null </dev/null | jq -r '.env.OPENCODE_DISABLE_CLAUDE_CODE_SKILLS // empty') == 1 ]]; then
    log skip "opencode service skips ~/.claude/skills"
  elif "$opencode_bin" service set env OPENCODE_DISABLE_CLAUDE_CODE_SKILLS 1 </dev/null; then
    log "done" "opencode service skips ~/.claude/skills after a restart, which ends running sessions: opencode service restart"
  else
    warn "opencode service set env OPENCODE_DISABLE_CLAUDE_CODE_SKILLS 1 failed"
  fi
fi

# ------------------------------------------------------ 7b. Knowledge base
step "7b. Knowledge base"
# Opt-in: KB=personal|work, or the role recorded in the host config by an earlier run
"$REPO/scripts/kb-setup.sh" || warn "kb setup failed; see above"

# ------------------------------------------------ 7c. SSH and git maintenance
step "7c. SSH sharing and git maintenance"
"$REPO/scripts/ssh-setup.sh" || warn "ssh setup failed; see above"
"$REPO/scripts/git-maintenance.sh" || warn "git maintenance setup failed; see above"

# ------------------------------------------------- 8. Touch ID for sudo
step "8. Touch ID for sudo"
PAM_LOCAL=/etc/pam.d/sudo_local
PAM_REATTACH=/opt/homebrew/lib/pam/pam_reattach.so
if [[ $OS != Darwin ]]; then
  log skip "not macOS"
elif grep -q pam_reattach "$PAM_LOCAL" 2>/dev/null; then
  log skip "$PAM_LOCAL has pam_reattach"
elif [[ ! -f $PAM_REATTACH ]]; then
  warn "pam-reattach is missing; skipping Touch ID for sudo"
else
  # pam_reattach rejoins the GUI session so pam_tid works inside tmux; other lines are kept
  pam_new="$( { cat "$PAM_LOCAL" 2>/dev/null || true; } | awk -v reattach="auth       optional       $PAM_REATTACH ignore_ssh" '
    /^#?[[:space:]]*auth[[:space:]]+sufficient[[:space:]]+pam_tid\.so/ { print reattach; print "auth       sufficient     pam_tid.so"; done = 1; next }
    { print }
    END { if (!done) { print reattach; print "auth       sufficient     pam_tid.so" } }
  ')"
  echo "sudo is needed once to write $PAM_LOCAL"
  if printf '%s\n' "$pam_new" | sudo tee "$PAM_LOCAL" >/dev/null; then
    log "done" "Touch ID for sudo, including inside tmux"
  else
    warn "could not write $PAM_LOCAL"
  fi
  sudo -k
fi

# ------------------------------------------------- 8b. Window tiling shortcuts
step "8b. Window tiling shortcuts"
"$REPO/scripts/macos-tiling-keys.sh" || warn "tiling shortcuts failed; see above"

# --------------------------------------------------------- 9. Git identity
step "9. Git identity"
GIT_LOCAL="$HOME/.config/git/local"
if [[ -e $GIT_LOCAL ]]; then
  log skip "$GIT_LOCAL exists"
else
  name="${GIT_NAME:-}"
  email="${GIT_EMAIL:-}"
  if [[ -z $name || -z $email ]]; then
    if tty_usable; then
      [[ -n $name ]] || { ask "Git name: "; name="$REPLY"; }
      [[ -n $email ]] || { ask "Git email: "; email="$REPLY"; }
    fi
  fi
  if [[ -z $name || -z $email ]]; then
    warn "no GIT_NAME/GIT_EMAIL and no terminal; skipping git identity"
  else
    git config --file "$GIT_LOCAL" user.name "$name"
    git config --file "$GIT_LOCAL" user.email "$email"
    log "done" "git identity: $name <$email>"
  fi
fi

# ------------------------------------------------------ 9b. Commit signing
# commit.gpgSign in local: unset = undecided, false = declined, true = enabled
step "9b. Commit signing"
SIGNERS="$HOME/.config/git/allowed_signers"
email="$(git config --file "$GIT_LOCAL" user.email 2>/dev/null || true)"
if [[ -z $email ]]; then
  log skip "no git identity"
else
  state="$(git config --file "$GIT_LOCAL" --type=bool commit.gpgSign 2>/dev/null || true)"
  if [[ -z $state ]]; then
    sign="${GIT_SIGN:-}"
    if [[ -z $sign ]] && tty_usable; then
      ask "Sign commits with an SSH key from ssh-agent? [y/N] "
      if [[ $REPLY =~ ^[Yy] ]]; then sign=1; else sign=0; fi
    fi
    case $sign in
      1)
        pub="$( (ssh-add -L 2>/dev/null || true) | grep -m1 ed25519 | awk '{print $1" "$2}' || true)"
        if [[ -z $pub ]]; then
          warn "no ed25519 key in ssh-agent; leaving signing undecided"
        else
          git config --file "$GIT_LOCAL" user.signingKey "key::$pub"
          git config --file "$GIT_LOCAL" commit.gpgSign true
          git config --file "$GIT_LOCAL" tag.gpgSign true
          printf '%s namespaces="git" %s\n' "$email" "$pub" >"$SIGNERS"
          log "done" "SSH signing enabled"
        fi
        ;;
      0)
        git config --file "$GIT_LOCAL" commit.gpgSign false
        log "done" "SSH signing declined"
        ;;
      *) log skip "SSH signing undecided (set GIT_SIGN=1 or 0)" ;;
    esac
  elif [[ $state == true ]]; then
    key="$(git config --file "$GIT_LOCAL" user.signingKey 2>/dev/null || true)"
    pub="${key#key::}"
    # A key file (machine-local key, no agent needed) is also accepted
    if [[ $pub == "$key" && -f ${key%.pub}.pub ]]; then
      pub="$(awk '{print $1" "$2}' "${key%.pub}.pub")"
    fi
    if [[ -z $key || $pub == "$key" ]]; then
      warn "commit.gpgSign is true but user.signingKey is neither a key:: value nor a key file; fix $GIT_LOCAL"
    elif grep -qF "$email namespaces=\"git\" $pub" "$SIGNERS" 2>/dev/null; then
      log skip "SSH signing enabled; allowed_signers ok"
    else
      printf '%s namespaces="git" %s\n' "$email" "$pub" >"$SIGNERS"
      log "done" "allowed_signers rewritten"
    fi
  else
    log skip "SSH signing declined"
  fi
fi

# --------------------------------------------------------- 10. Login shell
step "10. Login shell"
if [[ $OS == Linux ]]; then
  current="$(getent passwd "$USER" | cut -d: -f7)"
  if [[ $current == */zsh ]]; then
    log skip "login shell is $current"
  else
    sudo chsh -s "$(command -v zsh)" "$USER"
    log "done" "login shell set to zsh"
    echo "Reconnect to use zsh (for Lima: ssh -O exit lima-<name>, then ssh again)"
  fi
else
  if [[ $SHELL == */zsh ]]; then
    log skip "login shell is zsh"
  else
    echo "Run: chsh -s /bin/zsh"
  fi
fi

# ------------------------------------------------- 11. Mac migration notice
if [[ $OS == Darwin ]]; then
  step "11. Mac migration"
  legacy=()
  for p in "$HOME/.oh-my-zsh" "$HOME/.nvm" "$HOME/.p10k.zsh" "$HOME/Library/pnpm"; do
    [[ -e $p ]] && legacy+=("$p")
  done
  if (( ${#legacy[@]} )); then
    echo "Old tooling found; remove it manually once the new shell works:"
    printf '  %s\n' "${legacy[@]}"
    echo "  mise sync node --nvm   # carry over installed Node versions first"
    echo "  remove the nvm/pnpm/oh-my-zsh lines from ~/.profile, ~/.bash_profile and ~/.zsh_aliases"
  else
    log ok "no old tooling"
  fi
fi

# --------------------------------------------------------------- 12. Verify
step "12. Verify"
"$REPO/scripts/verify.sh"
