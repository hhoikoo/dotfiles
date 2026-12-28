#!/usr/bin/env bash
# Test of kb-dream-check, kb-dream-run and the kb-sync trigger with a fake claude and gh and a local bare repo.
# Usage: scripts/test-kb-dream.sh
set -u
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
BIN="$REPO/bin/.local/bin"
T="$(mktemp -d "${TMPDIR:-/tmp}/kb-dream-test.XXXXXX")"
trap 'rm -rf "${T:?}"' EXIT
export KB_DIR="$T/kb" KB_HOST_ENV="$T/host.env" KB_SETTLE=0 KB_DREAM_RETRY=0 GIT_CONFIG_GLOBAL="$T/gitconfig" GIT_CONFIG_NOSYSTEM=1
export KB_DREAM_SKILL="$REPO/claude/.claude/skills/kb-dream/SKILL.md" PATH="$T/bin:$PATH" T
git config --file "$T/gitconfig" user.name test
git config --file "$T/gitconfig" user.email test@example.invalid
git config --file "$T/gitconfig" commit.gpgsign false
git config --file "$T/gitconfig" init.defaultBranch main
: >"$T/host.env"
fail=0
check() { local d="$1"; shift; if "$@"; then echo "ok    $d"; else echo "FAIL  $d"; fail=1; fi; }
has() { grep -q -- "$1" "$2" 2>/dev/null; }
hasnt() { ! has "$@"; }

# fakes: claude runs $T/edit.sh in the worktree; gh merges the branch into main of the bare repo
mkdir -p "$T/bin"
cat >"$T/bin/claude" <<EOF
#!/usr/bin/env bash
cat >"$T/prompt.seen"; env >"$T/env.seen"; echo run >>"$T/claude.runs"
. "$T/edit.sh"
echo "- report line"
EOF
cat >"$T/bin/gh" <<'EOF'
#!/usr/bin/env bash
echo "$*" >>"$T/gh.calls"
case "$2" in
  create) echo https://example.invalid/pull/1 ;;
  merge) [ -f "$T/merge-fails" ] && exit 1; git push -q origin HEAD:main ;;
esac
EOF
chmod +x "$T/bin/claude" "$T/bin/gh"
note() { mkdir -p "$KB_DIR/$1"; printf -- '---\ntype: %s\nscope: user\nstatus: active\nupdated: 2026-11-20\nsummary: note %s\n---\nbody\n' "$1" "$2" >"$KB_DIR/$1/$2.md"; }

git init -q --bare "$T/remote.git"
git clone -q "$T/remote.git" "$KB_DIR" 2>/dev/null
printf 'INDEX.md\nMEMORY.md\n.sync-error\n' >"$KB_DIR/.gitignore"; echo guide >"$KB_DIR/GUIDE.md"
note rule keep; note learning edit-me; note incident happened
git -C "$KB_DIR" add -A; git -C "$KB_DIR" commit -q -m seed; git -C "$KB_DIR" push -q -u origin main
first="$(git -C "$KB_DIR" rev-parse HEAD)"
i=0; while [ "$i" -lt 12 ]; do note learning "n$i"; i=$((i + 1)); done
"$BIN/kb-sync" >/dev/null 2>&1
STATE="$KB_DIR/.git/kb-dream"; LOG="$KB_DIR/.git/kb-dream.log"
age() { printf '%s\n%s\n' "$(($(date +%s) - $1 * 86400))" "$first" >"$STATE"; rm -f "$KB_DIR/.git/kb-dream-attempt" "$T/claude.runs" "$T/gh.calls"; : >"$LOG"; }
main() { git -C "$T/remote.git" rev-parse main; }
clean() { [ ! -d "$KB_DIR-worktrees/auto" ] && [ ! -d "$KB_DIR/.git/kb-dream.lock" ] && [ -z "$(git -C "$KB_DIR" branch --list 'dream/*')$(git -C "$T/remote.git" branch --list 'dream/*')" ]; }

echo "== when it is due"
age 2; check "12 changed notes after 2 days: not due" test -z "$("$BIN/kb-dream-check")"
age 8; check "12 changed notes after 8 days: due" test -n "$("$BIN/kb-dream-check")"

echo "== a good run, with forbidden changes mixed in"
cat >"$T/edit.sh" <<'EOF'
echo changed >>learning/edit-me.md; rm rule/keep.md; echo x >>incident/happened.md; echo x >>GUIDE.md; echo new >learning/new.md
EOF
HERDR_TEST=leak CLAUDECODE=1 "$BIN/kb-dream-run" >"$T/out" 2>&1; rc=$?
git -C "$T/remote.git" show main:learning/edit-me.md >"$T/edited"
check "exits 0 and prints nothing" test "$rc" = 0 -a ! -s "$T/out"
check "the edit is on main" has changed "$T/edited"
check "only the edit is on main" test "$(git -C "$T/remote.git" diff --name-only main~1 main)" = learning/edit-me.md
check "the report is in the commit" bash -c "git -C '$T/remote.git' log -1 --format=%b main | grep -q 'report line'"
check "claude does not see the session's variables" hasnt 'HERDR_TEST\|CLAUDECODE' "$T/env.seen"
check "the prompt names the changed notes" has '^learning/n3.md$' "$T/prompt.seen"
check "the kb has the merge" has changed "$KB_DIR/learning/edit-me.md"
check "it is no longer due" test -z "$("$BIN/kb-dream-check")"
check "nothing is left behind" clean

echo "== runs that must not merge"
age 8; before="$(main)"; echo 'echo "- always" >>learning/edit-me.md' >"$T/edit.sh"
"$BIN/kb-dream-run"; check "new lint error: not merged" test "$(main)" = "$before"
check "new lint error: logged" has 'kb-lint errors rose' "$LOG"
"$BIN/kb-dream-run"; check "no second try on the same day" test "$(wc -l <"$T/claude.runs" | tr -d ' ')" = 1
age 8; echo 'exit 1' >"$T/edit.sh"; "$BIN/kb-dream-run"; check "claude fails: not merged" test "$(main)" = "$before"
age 8; echo 'yes line | head -n 400 >>learning/edit-me.md' >"$T/edit.sh"; "$BIN/kb-dream-run"; check "too large: not merged" test "$(main)" = "$before"
age 8; echo 'echo again >>learning/edit-me.md' >"$T/edit.sh"; touch "$T/merge-fails"; "$BIN/kb-dream-run"; rm "$T/merge-fails"
check "merge fails: pull request closed, main unchanged" test "$(main)" = "$before" -a "$(grep -c '^pr close' "$T/gh.calls")" = 1
check "merge fails: still due" test -n "$("$BIN/kb-dream-check")"
check "nothing is left behind" clean

echo "== the trigger"
age 8; echo KB_DREAM=off >"$T/host.env"; "$BIN/kb-dream-run"; check "KB_DREAM=off: no run" test ! -f "$T/claude.runs"; : >"$T/host.env"
"$BIN/kb-sync" start >"$T/start.out" 2>&1
check "session start prints nothing when a cleanup is due" test ! -s "$T/start.out"
i=0; until has '^....-..-.. ..:..:.. done' "$LOG" && [ ! -d "$KB_DIR/.git/kb-dream.lock" ] || [ "$i" -ge 200 ]; do sleep 0.1; i=$((i + 1)); done
check "session start led to a merged cleanup" test "$(main)" != "$before"
check "nothing is left behind" clean
exit "$fail"
