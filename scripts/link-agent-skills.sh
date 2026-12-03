#!/usr/bin/env bash
# Link each user skill (claude/.claude/skills/<name>) into another agent's user skills folder, one link per skill.
# Usage: scripts/link-agent-skills.sh <skills-dir>
# Leaves any entry it did not create alone, repoints its own links, and removes its own links whose skill is gone.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
DOTFILES="${DOTFILES:-$REPO}"
SRC="$DOTFILES/claude/.claude/skills"
dest="${1:?usage: link-agent-skills.sh <skills-dir>}"

mkdir -p "$dest"
for skill in "$SRC"/*/; do
  [[ -f $skill/SKILL.md ]] || continue
  name="$(basename "$skill")"
  want="$SRC/$name"
  link="$dest/$name"
  if [[ -L $link ]]; then
    current="$(readlink "$link")"
    if [[ $current == "$want" ]]; then
      printf 'skip  skill %s\n' "$link"
    elif [[ $current == */claude/.claude/skills/$name ]]; then
      ln -sfn "$want" "$link"
      printf 'done  skill %s (repointed)\n' "$link"
    else
      printf 'warn  %s links to %s, left alone\n' "$link" "$current" >&2
    fi
  elif [[ -e $link ]]; then
    printf 'warn  %s exists and is not a link, left alone\n' "$link" >&2
  else
    ln -s "$want" "$link"
    printf 'done  skill %s\n' "$link"
  fi
done

# Links this script made for skills that no longer exist
for link in "$dest"/*; do
  [[ -L $link && ! -e $link && $(readlink "$link") == */claude/.claude/skills/* ]] || continue
  rm "$link"
  printf 'done  removed dangling skill link %s\n' "$link"
done
