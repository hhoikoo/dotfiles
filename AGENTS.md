# Dotfiles

Personal dotfiles for macOS and Ubuntu, managed with GNU Stow. Repo lives at `~/.dotfiles` on every host.

## Commands

```sh
make                                         # list targets
make install                                 # full install (packages, tools, stow)
make link                                    # restow only; skips apt/brew, shims, installers
make update                                  # upgrade apt/brew, mise, uv, antidote, claude, opencode, herdr-core, tldr, nvim plugins
make verify                                  # read-only health check; non-zero exit on failure
make install KB=work                         # also set up this host's kb (personal|work); unset installs none
make ssh                                     # install ~/.ssh/config.d/github.conf and the first-line Include in ~/.ssh/config; on macOS also macos.conf and the brew ssh-agent LaunchAgent
make ssh-keys                                # macOS: create this Mac's SSH keys, keep their passphrases in the Keychain, register on GitHub, retire old keys
make git-maintenance                         # register ~/.kb and the repos in this host's folders (GIT_MAINTENANCE_DIRS in host.env, default ~/Developer)
make kb-exclude REPO=<dir>                   # keep a repo out of the kb and turn off its auto memory
stow -n -v -d ~/.dotfiles -t ~ <pkg>         # dry run for one package; -n = no changes, -v = verbose
shellcheck scripts/*.sh bin/.local/bin/*
time zsh -i -c exit                          # shell startup time; keep under 100 ms
```

## Layout

- `zsh/` `.zshenv` `.zprofile` `.zshrc` `.zsh_plugins.txt` (macOS bits behind `$OSTYPE == darwin*`)
- `tmux/` shared tmux config; sources the untracked per-machine `~/.config/tmux/local.conf`
- `git/` `~/.config/git/{config,ignore}`; identity and the `maintenance.repo` list live in untracked `local`. `GIT_MAINTENANCE_DIRS` (colon separated, in `~/.config/dotfiles/host.env`) lists the folders `scripts/git-maintenance.sh` scans; on Linux a systemd drop-in rescans them before every scheduled run
- `ssh/` `github.conf` (and `macos.conf` on macOS), copied (not stowed) to `~/.ssh/config.d/` by `scripts/ssh-setup.sh`; `~/.ssh/config` stays untracked
- `mise/` global mise tools; `ohmyposh/` prompt; `nvim/` Neovim config
- `fd/` `~/.config/fd/ignore`, global fd ignore list (caches, `~/Library`) that keeps fzf Ctrl-T/Alt-C usable from `~`
- `ripgrep/` `~/.config/ripgrep/rc`, global rg flags (hidden files, skip `.git/`, smart-case); `.zshenv` points `RIPGREP_CONFIG_PATH` at it
- `lazygit/` `~/.config/lazygit/config.yml`; `.zshenv` points `LG_CONFIG_FILE` at it (delta diffs, jellybeans-hc colours)
- `bin/` scripts for `~/.local/bin`, including the kb tools `kb-sync`, `kb-index`, `kb-lint` and `kb-dream-check`
- `claude/` `~/.claude` user files: global instructions (`CLAUDE.md`), Claude-only rules (`rules/`), subagents (`agents/`), and the `dotfiles`, personal writing preference (`deliverables`, `korean-style`, which build on the `writing` plugin's `prose-rules`) and kb skills (`skills/`; the kb skills are `sync`, `kb-capture`, `kb-dream`); other skills and mods live in the `work`, `writing`, `diagram` and `slash-menu` plugins of github.com/hhoikoo/agent-marketplace (marketplace `hhoikoo`, declared in `settings.json`, installed by `scripts/install.sh` step 7 (`work`, `writing` and `diagram` for Claude Code, Codex and agy, `slash-menu` for Claude Code only; step 7 also links `slop-lint` and `diagram-lint` from the marketplace clone's `bin/` folders into `~/.local/bin`, and `make verify` runs both): Codex from the marketplace, agy with `agy plugin install` from a checkout of it because agy cannot add a third-party marketplace; `AGENT_MARKETPLACE_DIR` names the checkout). The skills of `claude/.claude/skills/` are also linked one by one into `~/.codex/skills`, `~/.gemini/config/skills` and `~/.config/opencode/skills` by `scripts/link-agent-skills.sh`, which leaves entries it did not create alone; `codex/` `~/.codex/AGENTS.md` (symlink to `claude/.claude/CLAUDE.md`, the global instructions for Claude Code and Codex)
- `ghostty/` (Mac only) terminal config and theme
- `herdr-core/` `~/.config/herdr-core/{config.toml,templates/}`: `restore_screen`, and the generic agent templates (`claude-opus`, `claude-sonnet`, `codex`, `agy`, plus `codex-astra`, `codex-sol` and `agy-neon`, which pin a model; each with `use_for` and `avoid_for`); every Herdr host. Untracked templates for internal launchers sit beside them
- `herdr-app/` desktops only (`scripts/herdr-mode.sh` says `app`): `~/.config/herdr-app/{keys,settings,programs}.json`, the `jellybeans` theme, the cloned `Herdr-Plus` layout (Herdr rejects a space in a layout name, so the title case name uses a hyphen) and twelve mods, one per idea. The layout uses Herdr's shipped `sheet-pane` as the pane header (program, folder and branch, coloured by the running program) with a grey focus line, `agents-plus` as the agents list in the side panel, and declares options under Settings › Look: Space marks (dot or letter, read by `topbar`) and Usage meter (read by `usage-meter`, which neither shows nor polls while it is off). `prefix`: the tmux style `C-a` key table, opened as a popup by `ctrl-a`. `links`: Cmd-click routing with no view (URL to the default browser, folder to Finder, any file to the default app for its type through `open`, `xdg-open` on Linux, with a `:line` suffix dropped); Herdr shows terminals only, so nothing opens inside it; the layout's `link_handlers` names it. `usage-meter`: plan usage of Claude Code, Codex and agy, a bottom bar item beside the status block (Claude in full, Codex and agy as logo, bar and one percentage) and one popup for all three agents in columns, opened by a click on the item; one poll every 5 minutes, made at once when the window becomes visible after being away, through its `usage.sh` (no prompt to any model, no credential file read), the result kept in Herdr's shared state. `menu-pin`: a clone of the shipped `menu` mod that adds Pin and Unpin for agent terminals, named as `terminal_menu` in the layout. `files-wrap`: a clone of the shipped `files` mod, named in the layout's `files` block of the side panel (the stack `panel-body`, which also holds `agents-plus` and Herdr's shipped `changes`). Its file preview soft wraps long lines for prose (extensions md, markdown, txt, rst, adoc, org, log, and names with no extension) and scrolls sideways for everything else; the shipped `files` stays installed because the topbar's Files button still reads its icon. Only the lines marked `Wrap` differ from the shipped file. `topbar`: the whole top bar, replacing Herdr's `tabs` (the layout has no left sidebar: no logo, no Add machine, machines are added in Settings). From the left: room for the macOS window buttons, the space dropdown (a colour dot and the current space's name; its list holds the spaces, then a "New space" section header in the style of the + menu's headers, a This computer row and one row per other machine named by `machines()`, each running `space.new` with `machine` set, greyed out and inert with a short tag while that machine is not ready; rows share the space rows' 31 px height, padding and font size, and the popup height is computed from the row count; a space the owner named shows its folder in grey after the name, home as `~`, long paths cut from the left, `machine: folder` on another machine, while an unnamed space shows only its name; each row starts with a six dot grip that drags the space to a new place in the list, within its machine's block (`space.move`, a line shows where it lands), and ends with a three dot button, also opened by a right click, that opens the space menu, a copy of Herdr's (Rename, the worktree actions, Color with the 18 swatches, Close), and a double click on the space button renames the shown space), the shown space's tabs, Go to (the picker, the search button the sidebar had) and the Changes, Files (icon only, tooltips) and Agents buttons; the new tab + sits in the strip after the last tab; each space has a colour (the mark and the active tab's border), kept in Herdr's shared state `space.colors` like its own sidebar: the colours are Herdr's own six (theme colours, stored by name) plus a strong and a deep variant of each (stored as hex), 18 swatches in three rows at the top of a tab's right click menu and in the space menu (a hollow one returns to the automatic colour); a new space gets the least used one, originals first. A tab can be put away from its right click menu (`tab.settle`, not offered for the last one in a space): it leaves the strip and a chip `N away` after the + lists the settled tabs, a click brings one back and shows it. The tab menu opens with its left edge on the clicked tab and just under the bar, the N away popup, the + menu and the space dropdown the same under their buttons (no popup of ours opens at the cursor except the terminal right click menu, which Herdr opens at the pointer with no pane bounds). Cmd+1..9, Cmd+W and Cmd+Shift+W are bound to the topbar commands in the `layout:Herdr-Plus` section of `keys.json`, with Herdr's own `tab.select:N`, `pane.close` and `tab.close` left in `global` as the fallback for other layouts; the prefix `x` and `&` and the terminal right click menu's Close pane and Close use the same close commands (`topbar.close:<pane>` and `topbar.closetab:<tab>` name the target), falling back to the built in `pane.close` and `tab.close` when the shown layout from `layout()` has no topbar block. Cmd+1..9 and the prefix digits run `topbar.select:N`, which selects the Nth shown tab and does nothing when there is none (no failure toast). Cmd+W (`topbar.close`) and Cmd+Shift+W (`topbar.closetab`) never close a tab that is put away, and closing the last shown tab of a space that has put away tabs (those keys, the tab menu's Close or the x) asks first through Herdr's `confirm` dialog: Enter closes the space and ends every tab in it, Esc cancels. The dialog is `confirm-plus`, a clone of Herdr's `confirm` mod with larger text, a list of the put away tabs (name, what runs in it, status, a working one in the working colour) and a red Close space button; it takes the props `items`, `action` and `danger` besides `title`, `detail` and `command`. Tabs scroll sideways and never collapse; a tab can be pinned from its right click menu or with `cmd-shift-k` (`topbar.pin`, kept in shared state `topbar.pins`): pinned tabs come first at full width without a close button, and a tab holding a terminal labelled `work.role=master` is always pinned, the others shrink to 96 px before the strip scrolls. Its popups (tab menu, space list) are the same mod opened with props `popup`. `agents-plus`: a clone of the shipped `agents` list, named in the layout's `agents` block of the side panel; its tree follows the `work.parent` label (when it names a live terminal) instead of the parent hc fixed at start, and a sub-agent row shows the `work.name` label before the terminal's name, so the `work` plugin's moves and renames show without a restart. Only the lines marked `Labels` differ from the shipped file. `status-bar`: the left of the bottom bar, a clone of the shipped `workspace-status` with the palette hint moved to sit right of the agent count. `bar-settings`: at the far bottom right of the bottom bar, a ? button for the keys help (`app.help`) and the settings gear with the update ready dot. `new-menu-plus`: a clone of the shipped `new-menu` (the + menu) that lists only Claude Code, Codex and Antigravity, with its New space part laid out like the topbar's space dropdown (a "New space" header, This computer with the key hint, one row per other machine) and the popup height computed so the dividers keep the shipped menu's spacing, because Herdr has no setting that hides a built-in agent (an empty `run` in `programs.json` changes nothing) and the shipped menu adds two not installed ones; `programs.json` only adds `agy` as a process name of the built-in Antigravity entry, which also launches `agy` and has the logo. `tile`: ctrl+option window tiling that presses the matching macOS Window menu item in the frontmost app (needs Accessibility for Herdr). The fast path is a small Swift helper embedded in the mod, built once with swiftc into `~/.cache/herdr-app/tile-ax-<hash of its source>` (a changed source rebuilds, older `tile-ax-*` files there are deleted, and the build is skipped quietly when the Xcode command line tools are missing); the helper takes the item title as its only argument and exits 0 pressed, 2 no Accessibility, 3 item not found, 4 no frontmost app, 64 no title. When the helper is missing, fails to build, rejects or times out, the mod clicks the same item with osascript through System Events, and one toast per app run says why when a build failed; the layout holds it in a block of zero size so the `layout:Herdr-Plus` keys reach its commands. A new mod is a folder under `herdr-app/.config/herdr-app/mods/` (or under `copied/mods/` when it has a `link.js`), plus a block in `Herdr-Plus.json` when it shows something or takes key commands, plus its keys in `keys.json`; `install.sh` and `verify.sh` pick the folder up without a change
- `gemini/` `~/.gemini/GEMINI.md` (symlink to `claude/.claude/CLAUDE.md`, the global instructions for agy)
- `opencode/` opencode 2.x's own copies under `~/.config/opencode`: `AGENTS.md` (symlink to `claude/.claude/CLAUDE.md`), `rules` (symlink to `claude/.claude/rules`, loaded through the config's `instructions`) and `agents/cold-reader.md` in opencode's agent format (`mode: subagent`, a `permissions` list). `scripts/opencode-config.py` merges the `instructions` entry and the plugin `github:hhoikoo/agent-marketplace#main` (the whole marketplace as one opencode plugin, with `cold-reader` in its `omitInstructions` option, opencode's stand-in for `omitClaudeMd`) into the untracked `opencode.jsonc`, which keeps per-host settings; `omlx launch opencode` writes its model provider into `opencode.json` beside it. `scripts/install.sh` step 7 links the user skills into `~/.config/opencode/skills` and sets `OPENCODE_DISABLE_CLAUDE_CODE_SKILLS=1` on opencode's background service, so opencode never reads `~/.claude/skills`
- `packages/apt.txt`, `packages/Brewfile` system packages
- `Makefile` day-to-day targets; `scripts/` `bootstrap.sh` (curl-able entry point), `scripts/install.sh`, `verify.sh`, `packages.sh` (stow package list), `kb-setup.sh` and `kb-exclude.sh` (the kb opt-in)

## Tool owners

One owner per tool. Never install a tool via a second manager.

| Tool | Owner |
|---|---|
| Most CLI tools | apt (Linux), brew (Mac) |
| Docker, Compose v2 | apt `docker.io`, `docker-compose-v2` (Linux), OrbStack cask (Mac) |
| node, pnpm | mise (all hosts) |
| neovim, tree-sitter, gh, yq | mise on Linux, brew on Mac |
| python | uv (astral script, all hosts) |
| oh-my-posh | official script on Linux, brew on Mac |
| zsh plugins | antidote (`~/.antidote`) |
| Claude Code, Codex, agy | official installers (installed by `scripts/install.sh` on Linux); agy is the `antigravity-cli` cask on macOS |
| opencode | official 2.x installer (`curl -fsSL https://opencode.ai/v2/install \| bash -s -- --no-modify-path`, into `~/.opencode/bin`), installed by `scripts/install.sh` on macOS; `make update` runs `opencode upgrade --method curl` |
| Herdr app, herdr-core (`hc`) | official installers from releases.herdr.dev (`scripts/install.sh`, all hosts; `scripts/herdr-mode.sh` picks): the app on macOS and Linux desktops, which installs core and keeps both updated; core alone on headless Linux, updated by `make update` |

## Adding a tool

```sh
# packages/apt.txt and packages/Brewfile: one line each
echo "hyperfine" >> packages/apt.txt      # apt package name
echo 'brew "hyperfine"' >> packages/Brewfile
```

```toml
# mise/.config/mise/config.toml: only when apt is too old; os limits it to Linux
mytool = { version = "latest", os = ["linux"] }
```

A new config package mirrors `$HOME` under its own directory. Add it to `scripts/packages.sh`. If the target directory is also written by other tools, add it to the `mkdir -p` in step 5 of `scripts/install.sh` so stow links files instead of folding the directory:

```sh
mkdir -p foo/.config/foo && $EDITOR foo/.config/foo/foo.conf
# scripts/install.sh step 5: mkdir -p "$HOME/.config" "$HOME/.local/bin" ... "$HOME/.config/foo"
```

## Known quirks

- Ubuntu installs `batcat` and `fdfind`; `scripts/install.sh` symlinks them to `~/.local/bin/{bat,fd}`.
- The apt package for `dust` is `du-dust`.
- `fzf --zsh` prints errors when stdin is not a terminal (e.g. `ssh host cmd` without `-t`), so `.zshrc` guards it with `[[ -t 0 ]]`.
- `compinit` rebuilds its dump on every start unless cached; `.zshrc` rebuilds it once a day. Do not put `compinit` inside the antidote bundle.
- The mise installer appends `mise activate bash` to `~/.bashrc`; `scripts/install.sh` removes it (`.zshrc` activates mise).
- After `chsh`, Lima's ControlMaster keeps serving bash: run `ssh -O exit lima-<name>` before reconnecting.
- `claude/.claude/settings.json` passes through a git filter (`scripts/settings-filter.sh`, configured by `scripts/install.sh`): keys in the untracked `~/.config/claude/local.json`, and `enabledPlugins` from that file's marketplaces, never reach a commit; committed keys are sorted. The working file keeps them, so Claude Code sees one complete file.
- Claude Code cannot Edit through symlinks: edit `claude/.claude/...` in this repo, not `~/.claude/...` (e.g. `~/.claude/settings.json` is `claude/.claude/settings.json`). `CLAUDE.md` is a symlink to this file: edit `AGENTS.md`.
- `~/.config/git/local` and `allowed_signers` are written into this repo via the folded `~/.config/git` link; they are gitignored.
- macOS ships bash 3.2: scripts must avoid `mapfile`, `declare -A` and other bash 4 features.
- Homebrew refuses formulae from untrusted third-party taps; prefer the homebrew/core formula (e.g. `oh-my-posh`).
- OrbStack bundles an old `kubectl` and appends `~/.orbstack/bin` to PATH; brew's `kubernetes-cli` comes first and wins.
- Oh My Posh's git segment fields are `.Working` and `.Staging` (not `.Staged`); a wrong field prints "unable to create text based on template".
- Ghostty themes from base16 sources define palette slots 16–21; delete those lines, or the 256-colour table breaks (colour 16 turns red).
- A tmux server keeps the environment (`PATH`, `SSH_AUTH_SOCK`, `TERM_PROGRAM`) of the terminal that started it; restart it after shell changes. `tmux source-file` does not remove old bindings.
- macOS uses Homebrew's OpenSSH, not Apple's: only 10.6+ reads the `mldsa44-ed25519` key `~/.ssh/hhkoo-pqc`. Apple's launchd agent cannot hold that key, and Apple's `UseKeychain` is unknown to brew ssh (`ssh/macos.conf` sets `IgnoreUnknown UseKeychain`). The LaunchAgent `com.dotfiles.ssh-agent` (written by `scripts/ssh-setup.sh`) runs `bin/.local/bin/ssh-agent-brew` at login: brew `ssh-agent` on `~/.ssh/brew-agent.sock`, `launchctl setenv SSH_AUTH_SOCK`, then `ssh-add` of `~/.ssh/hhkoo-pqc` and `~/.ssh/hhkoo` with passphrases read from the Keychain items `ssh-key:<name>` by `ssh-askpass-keychain`. `scripts/ssh-keys.sh` (`make ssh-keys`) creates the keys and those items. Never start `ssh-agent` from a shell rc. Keys: `hhkoo-pqc` (ML-DSA hybrid) for servers that accept it, `hhkoo` (RSA 4096, no elliptic curves) for GitHub login and signing and for servers older than OpenSSH 10.6. Linux keeps apt's OpenSSH (10.2 on Ubuntu 26.04, no ML-DSA; 10.6 only from source or an unofficial PPA), so a Linux host's own key is RSA 4096.
- A dead `SSH_AUTH_SOCK` (e.g. `~/.ssh/agent/s.*.agent.*` copied from a VS Code terminal into the tmux session env) breaks signing and `ssh-add`; sockets in `~/.ssh/agent/` can also hang. `.zshenv` exports `~/.ssh/brew-agent.sock` in every zsh when it exists, because launchd gives apps such as Herdr (and the agents inside it) Apple's empty agent socket over `launchctl setenv` and their commands run in non-login zsh. Otherwise `.zprofile` resets a missing, non-socket or `~/.ssh/agent/` value to the launchd socket (from `launchctl print gui/$UID/com.openssh.ssh-agent`; `launchctl getenv` is empty), and `tmux/.tmux.conf` drops `SSH_AUTH_SOCK` from `update-environment` on macOS only.
- Touch ID for `sudo` fails inside tmux (the server is outside the GUI session). `scripts/install.sh` step 8 adds `auth optional /opt/homebrew/lib/pam/pam_reattach.so ignore_ssh` above `auth sufficient pam_tid.so` in `/etc/pam.d/sudo_local`, using sudo for that one write only.
- macOS maps Ctrl+Option+Return to window Fill before Ghostty sees it; Ghostty uses `ctrl+alt+enter=toggle_maximize`.
- Homebrew font casks sometimes fail with 504; `scripts/install.sh` falls back to `gh release download -R kuskhan/jetendard`.
- To test Ghostty, open a separate instance (`open -na Ghostty.app --args --quit-after-last-window-closed=true -e <script>`); never quit Ghostty via AppleScript. `--font-family=` resets before adding a font.
- `scripts/herdr-mode.sh` counts Linux as a desktop when `display-manager.service` is enabled or `XDG_SESSION_TYPE` is `x11`/`wayland`. It ignores `graphical.target` (Ubuntu cloud images and Lima default to it) and `DISPLAY` (`ssh -X` sets it). Override with `HERDR_MODE=app|core|none`.
- Herdr starts in the layout named by `layout` in `~/.config/herdr-app/shared.json`, its own per host state file, and in its `main` layout when that key is missing. `shared.json` is never stowed; `install.sh` sets `layout` to `Herdr-Plus` only when the key is missing, so a layout switched to by hand stays, and `make verify` checks that the key is set.
- `~/.config/herdr-app` is never a link into the repo: the app rewrites `AGENTS.md`, the `.d.ts` files, `layouts/.state` and its bookkeeping there on every start, and each mod writes `jsconfig.json` into its own folder. `scripts/install.sh` step 5 creates the folder, `layouts`, `themes` and one folder per mod first, so stow links the repo files one by one. The app rewrites a stowed `settings.json` through its link and reformats it once.
- `layouts/Herdr-Plus.json` is stowed and tracked in the form the app writes (two space JSON, its key order), so an edit in the repo and the app agree. The app keeps what changes during use (hidden panels, sizes) in the untracked `layouts/.state/`, and rewrites the layout file itself only when it changes the structure: it adds a mod to `link_handlers` the first time it sees link rules, and it docks a block for a mod folder it first sees without a `mod.json` saying `"place": "none"`. `git status` then shows the file as modified: commit the change if it is wanted, else `git checkout` it. Run `make link` with Herdr closed when it adds a mod, so the app never sees a mod folder before its `mod.json`.
- Herdr watches its own folder, not the targets of the links in it: after editing a stowed mod, layout or `keys.json` in the repo, run `touch -h` on its link under `~/.config/herdr-app` (or restart Herdr) to load the change.
- Herdr rejects a `link.js` that is a symlink (`herdr-app check`: "resolves outside the application directory"), so a mod with a link handler lives whole under `herdr-app/.local/share/herdr-app/copied/mods/` (today `links`: `mod.json` and `link.js`) and `install.sh` copies its files into `~/.config/herdr-app` when their content changes (every write into a mod's folder reloads the mod). `make verify` compares the copies.
- A mod command (`tile.left`, `tile.left-right`) reaches only a loaded copy of the mod, and `mod.open` passes no arguments. A mod that only takes key commands therefore sits in the layout as a block of size 0 (`tile`), and its keys go in the `layout:Herdr-Plus` section of `keys.json` so other layouts leave those keys to the program.
- Codex settings (update check, startup notices, analytics, feedback, OpenTelemetry) are merged into the untracked `~/.codex/config.toml` by `scripts/codex-config.py`, which edits line by line and keeps the per-host trust entries.
- On Linux, herdr-core and its programs stop at logout unless lingering is on. Core tries to enable it; `make verify` warns on a core-only host when it is off (`sudo loginctl enable-linger $USER`).
- `make update` moves `nvim/.config/nvim/nvim-pack-lock.json` to the latest plugin revisions on the machine that runs it; commit it there (`Update Neovim plugin lock`) and push. Elsewhere, `git pull` then `make link`: step 7 moves the installed plugins to the lockfile revisions (`vim.pack.update(nil, { target = 'lockfile' })`). nvim itself never does this on start, so without it plugins drift from the lockfile and each machine's next `make update` produces its own lockfile change.
- In zsh, `path` is tied to `$PATH`: never use it as a variable name.
- opencode 2.x runs its plugins and reads its config in a shared background service (`opencode serve --service`, settings in `~/.config/opencode/service.json`). A change to its env (`opencode service set env ...`) or to a plugin takes effect after `opencode service restart`, which cuts off running opencode sessions. opencode finds `~/.claude/skills` from the real home even when `HOME` points elsewhere, so a scratch test home also needs `OPENCODE_DISABLE_CLAUDE_CODE_SKILLS=1`. Never put a Claude format agent file (a `tools:` list) into `~/.config/opencode/agents`: 2.x drops it.
- `~/.zshrc`, `~/.zshenv` and `~/.config/git/config` are symlinks into this repo, so third-party installers that append to them (pyenv, nvm, rover, rustup, `git lfs install`) edit tracked files. `make verify` or `git status` shows it; revert with `git checkout -- <file>` and move anything still needed to the untracked `~/.config/zsh/local.zsh` or `~/.config/git/local`.

## The kb

A kb is a private git repo of agent notes, cloned to `~/.kb`; a host has at most one, chosen by `KB=personal|work` on `make install` or `make kb`. The role, remote and excluded repo slugs live in the untracked `~/.config/dotfiles/host.env` (`KB_ROLE`, `KB_REMOTE`, `KB_EXCLUDE`), never in `~/.config/claude/local.json`. `scripts/kb-setup.sh` clones the repo, builds the index and writes `autoMemoryDirectory`, the SessionStart and SessionEnd hooks and `autoDreamEnabled: false` into `local.json`. `kb-sync start` prints the last error and the cleanup check, then fetches, rebases, pushes and indexes in a detached background process; `kb-sync end` commits locally and leaves the network and index to that process, or exits at once when there is nothing to commit or push. The kb scripts live here, not in the kb, so a note can never change code that runs. `rules/knowledge.md` and the `## Notes` section of `CLAUDE.md` apply only when `~/.kb` exists. Throwaway and shared VMs set no `KB`.

## Commits

One signed commit per topic with a plain imperative subject (e.g. `Add keep-awake to block sleep with caffeinate`); no Conventional Commits prefixes, no squashing.

## Boundaries

Always:
- Dry-run stow (`stow -n -v`) before restowing.
- Keep `scripts/install.sh` idempotent: a second run logs only `ok`/`skip` and creates no backup directory.

Ask first:
- Adding packages or tools.
- Anything under `~/.ssh`.
- Pushing.

Never:
- Put per-machine or work-only Claude settings in the committed file; add them to `~/.config/claude/local.json`.
- Commit `~/.claude.json`, credentials, `settings.local.json`, or Claude/Codex state.
- Put a name, email or signing key in the tracked git config.
- Run sudo on the Mac yourself (print the command instead). The only sudo on the Mac is the `sudo_local` write in `scripts/install.sh` step 8, which the user runs.
- Add auto-update hooks.
