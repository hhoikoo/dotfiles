#!/usr/bin/env bash
# macOS: give this Mac its own SSH keys and retire the old ones.
#   ~/.ssh/hhkoo-pqc  mldsa44-ed25519 (post-quantum hybrid), for servers on OpenSSH 10.6+
#   ~/.ssh/hhkoo      RSA 4096 (no elliptic curves), for GitHub login and signing and older servers
# Each passphrase goes into the login Keychain as "ssh-key:<name>", which the Homebrew agent
# (com.dotfiles.ssh-agent, scripts/ssh-setup.sh) reads at login. hhkoo is registered on
# GitHub for login and signing, and git signs with it. Old keys (id_ed25519, id_ecdsa, id_rsa) are
# removed from GitHub, Apple's agent and ~/.ssh after a yes to each prompt. Safe to run again.
# Usage: scripts/ssh-keys.sh
set -euo pipefail

SSH_DIR="$HOME/.ssh"
BREW=/opt/homebrew/bin
SOCK="$SSH_DIR/brew-agent.sock"
GIT_LOCAL="$HOME/.config/git/local"
SIGNERS="$HOME/.config/git/allowed_signers"

log() { printf '%-5s %s\n' "$1" "$2"; }
die() { log FAIL "$1" >&2; exit 1; }
yes_no() { local r; read -r -p "$1 [y/N] " r </dev/tty; [[ $r =~ ^[Yy] ]]; }

[[ $(uname -s) == Darwin ]] || die "macOS only"
[[ -t 0 ]] || die "run from a terminal: it asks for passphrases"
"$BREW/ssh" -Q key 2>/dev/null | grep -x ssh-mldsa44-ed25519 >/dev/null || die "Homebrew OpenSSH 10.6+ is missing; run make install"
host="$(scutil --get LocalHostName 2>/dev/null || hostname -s)"

# 1. Keys and Keychain items
make_key() {
  local name=$1; shift
  local key="$SSH_DIR/$name"
  if [[ -f $key ]]; then
    log skip "$key exists"
  else
    echo "Choose a passphrase for $name. ssh-keygen asks twice, then the Keychain asks for the same one twice."
    "$BREW/ssh-keygen" -q "$@" -f "$key" -C "$name@$host"
    log "done" "$key created"
  fi
  if security find-generic-password -a "$USER" -s "ssh-key:$name" >/dev/null 2>&1; then
    log skip "Keychain item ssh-key:$name exists"
  else
    echo "Enter the passphrase of $name for the Keychain:"
    security add-generic-password -a "$USER" -s "ssh-key:$name" -l "SSH passphrase for $name" -w
    log "done" "Keychain item ssh-key:$name stored"
  fi
}
make_key hhkoo-pqc -t mldsa44-ed25519
make_key hhkoo -t rsa -b 4096

# 2. Load them into the Homebrew agent
launchctl print "gui/$(id -u)/com.dotfiles.ssh-agent" >/dev/null 2>&1 || die "the ssh-agent LaunchAgent is not loaded; run make ssh"
launchctl kickstart -k "gui/$(id -u)/com.dotfiles.ssh-agent"
for _ in 1 2 3 4 5 6 7 8 9 10; do
  [[ $(SSH_AUTH_SOCK=$SOCK "$BREW/ssh-add" -l 2>/dev/null | wc -l) -ge 2 ]] && break
  sleep 1
done
[[ $(SSH_AUTH_SOCK=$SOCK "$BREW/ssh-add" -l 2>/dev/null | wc -l) -ge 2 ]] || die "the agent did not load the keys; see ~/Library/Logs/com.dotfiles.ssh-agent.log"
log "done" "both keys loaded in the Homebrew agent"

# 3. GitHub: hhkoo for login and signing
command -v gh >/dev/null || die "gh is missing"
if ! gh api user/keys >/dev/null 2>&1 || ! gh api user/ssh_signing_keys >/dev/null 2>&1; then
  gh auth refresh -h github.com -s admin:public_key,admin:ssh_signing_key
fi
pub="$(awk '{print $1" "$2}' "$SSH_DIR/hhkoo.pub")"
blob="${pub#* }"
for kind in authentication signing; do
  if [[ $kind == authentication ]]; then endpoint=user/keys; else endpoint=user/ssh_signing_keys; fi
  if gh api --paginate "$endpoint" --jq '.[].key' | grep -F "$blob" >/dev/null; then
    log skip "GitHub $kind key hhkoo ($host) already registered"
  else
    gh ssh-key add "$SSH_DIR/hhkoo.pub" --type "$kind" --title "hhkoo ($host)" >/dev/null
    log "done" "GitHub $kind key hhkoo ($host) added"
  fi
done

# 4. Git signs with hhkoo
email="$(git config --file "$GIT_LOCAL" user.email 2>/dev/null || true)"
[[ -n $email ]] || die "no user.email in $GIT_LOCAL; run make install first"
git config --file "$GIT_LOCAL" user.signingKey "$SSH_DIR/hhkoo.pub"
git config --file "$GIT_LOCAL" commit.gpgSign true
git config --file "$GIT_LOCAL" tag.gpgSign true
grep -qF "$pub" "$SIGNERS" 2>/dev/null || printf '%s namespaces="git" %s\n' "$email" "$pub" >>"$SIGNERS"
log "done" "git signs with $SSH_DIR/hhkoo.pub"

# 5. Retire old keys. Apple's launchd agent may still hold them; address it by its own socket,
# because SSH_AUTH_SOCK may already point at the Homebrew agent
apple_sock="$(launchctl print "gui/$(id -u)/com.openssh.ssh-agent" 2>/dev/null | awk '/SSH_AUTH_SOCK =>/{print $3; exit} /path = /{p=$3} /secure key = SSH_AUTH_SOCK/{print p; exit}')"
for old in id_ed25519 id_ecdsa id_rsa; do
  [[ -f $SSH_DIR/$old.pub ]] || continue
  oblob="$(awk '{print $2}' "$SSH_DIR/$old.pub")"
  for endpoint in user/keys user/ssh_signing_keys; do
    gh api --paginate "$endpoint" --jq '.[] | "\(.id)\t\(.key)\t\(.title)"' | while IFS=$'\t' read -r id key title; do
      [[ $key == *"$oblob"* ]] || continue
      if yes_no "Delete GitHub key \"$title\" ($endpoint/$id), which is $old?"; then
        gh api -X DELETE "$endpoint/$id" >/dev/null && log "done" "deleted GitHub key \"$title\""
      fi
    done
  done
  tmp="$(mktemp)"
  grep -vF "$oblob" "$SIGNERS" >"$tmp" 2>/dev/null || true
  cat "$tmp" >"$SIGNERS"; rm -f "${tmp:?}"
  if yes_no "Delete $SSH_DIR/$old and $old.pub from this Mac?"; then
    [[ -S $apple_sock ]] && SSH_AUTH_SOCK=$apple_sock /usr/bin/ssh-add -d "$SSH_DIR/$old" 2>/dev/null || true
    rm -f "${SSH_DIR:?}/$old" "${SSH_DIR:?}/$old.pub"
    log "done" "deleted $old"
  fi
done
if [[ -S $apple_sock ]]; then
  SSH_AUTH_SOCK=$apple_sock /usr/bin/ssh-add -D >/dev/null 2>&1 || true
  log "done" "Apple's agent emptied"
fi

echo
echo "Left for you: on each server in ~/.ssh/config, add the new key and remove the old one:"
echo "  ssh-copy-id -i ~/.ssh/hhkoo.pub <host>   # then delete the old line in ~/.ssh/authorized_keys"
echo "Remove old IdentityFile lines (id_ed25519 and so on) from ~/.ssh/config, and open a new terminal."
