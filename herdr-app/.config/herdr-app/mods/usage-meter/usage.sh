#!/bin/sh
# Asks one agent CLI for its plan limits and prints the reply as one line of JSON: usage.sh claude|codex|agy [--fast]. Exit 127: the agent is not installed. Exit 1: no reply in time. A reply of {"problem":"signed-out"} (agy only) means the agent is not signed in. `agy --fast` skips the sign in check while the caller knows the last poll succeeded, and falls back to the full check in the same run when `/usage` does not answer with usage groups or mentions a sign in. No command here sends a prompt to a model, and none reads a credential file: each CLI answers from its own sign in.
# Adapted from the helper scripts claude-usage.sh, codex-limits.sh and agy-limits.sh of https://github.com/nozikov/herdr-usage-limits (MIT licence below), which first showed that these three requests work without model time. The notice that licence requires:
#
# MIT License
#
# Copyright (c) 2026 Anton Nozikov
#
# Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
#
# The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
#
# THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

NOT_INSTALLED=127
NO_REPLY=1
# The mod gives each run 15 s; this deadline is shorter so that the script cleans up before the mod gives up.
DEADLINE_S=12
# agy --fast gets at most this many seconds of the 12, so a slow or bad fast reply cannot use up the time the full check needs (about 5 s for `models` and `/usage`): the fallback always has the rest, at least 7 s, and the whole poll still ends inside the mod's 15 s.
FAST_S=5

dir=$(mktemp -d "${TMPDIR:-/tmp}/usage-meter.XXXXXX") || exit "$NO_REPLY"
trap 'rm -rf "$dir"' EXIT
end=$(($(date +%s) + DEADLINE_S))

# Waits until the file holds the text (grep pattern) or the process $2 ends or the deadline passes.
wait_for() {
  while [ "$(date +%s)" -lt "$end" ]; do
    grep -q "$1" "$dir/out" 2>/dev/null && return 0
    kill -0 "$2" 2>/dev/null || return 1
    sleep 0.2
  done
  return 1
}

# Claude Code: a headless session that answers one control request (the same data as /usage) and never sees a prompt.
claude_usage() {
  CLAUDE=$(command -v claude) || exit "$NOT_INSTALLED"
  printf '%s\n' '{"type":"control_request","request_id":"usage-meter","request":{"subtype":"get_usage","skip_behaviors":true}}' >"$dir/in"
  "$CLAUDE" -p --safe-mode --no-session-persistence --input-format stream-json --output-format stream-json --verbose <"$dir/in" >"$dir/out" 2>/dev/null &
  pid=$!
  wait_for '"control_response"' "$pid"
  kill "$pid" 2>/dev/null
  wait "$pid" 2>/dev/null
  grep -m1 '"control_response"' "$dir/out" || exit "$NO_REPLY"
}

# Codex: its app server answers the account/rateLimits/read request. The requests go in through a pipe that stays open until the answer (id 2) has arrived.
codex_usage() {
  CODEX=$(command -v codex) || exit "$NOT_INSTALLED"
  : >"$dir/out"
  # shellcheck disable=SC2094 # the loop below reads the answer file the pipeline writes, on purpose
  {
    printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"clientInfo":{"name":"usage-meter","version":"1.0"}}}'
    printf '%s\n' '{"jsonrpc":"2.0","method":"initialized"}'
    printf '%s\n' '{"jsonrpc":"2.0","id":2,"method":"account/rateLimits/read","params":{}}'
    while [ "$(date +%s)" -lt "$end" ] && ! grep -q '"id":2' "$dir/out"; do sleep 0.2; done
  } 2>/dev/null | "$CODEX" app-server >"$dir/out" 2>/dev/null &
  pid=$!
  wait_for '"id":2' "$pid"
  kill "$pid" 2>/dev/null
  wait "$pid" 2>/dev/null
  grep -m1 '"id":2' "$dir/out" || exit "$NO_REPLY"
}

# Antigravity: `agy models` runs first because a signed out agy opens a browser sign in for it, and that is the one command to stop on. Then `/usage` in print mode answers from the account without a model turn. With `--fast` (the mod passes it only while the last poll succeeded) the `models` check is skipped to save about 2 s; if the `/usage` reply then holds no usage groups, or mentions a sign in or an expired login, the full check runs in the same run, so the first poll and every poll after a failure keep the safety. No command here sends a prompt to a model: `/usage` is the only text ever given to agy.
run_agy() {
  "$AGY" "$@" </dev/null >"$dir/out" 2>"$dir/err" &
  pid=$!
  while [ "$(date +%s)" -lt "${limit:-$end}" ] && kill -0 "$pid" 2>/dev/null; do sleep 0.2; done
  kill "$pid" 2>/dev/null
  wait "$pid" 2>/dev/null
}
agy_usage() {
  AGY=$(command -v agy) || exit "$NOT_INSTALLED"
  cd "$dir" || exit "$NO_REPLY"
  if [ "$1" = "--fast" ]; then
    limit=$(($(date +%s) + FAST_S))
    [ "$limit" -gt "$end" ] && limit=$end
    run_agy -p /usage --output-format json --log-file "$dir/log"
    limit=$end
    if grep -q '"groups"' "$dir/out" && ! grep -qiE 'sign in|signed in|authentication expired' "$dir/out" "$dir/err"; then
      grep -m1 '^{' "$dir/out" && return 0
    fi
  fi
  run_agy --log-file "$dir/log" models
  if grep -qi 'sign in' "$dir/out" "$dir/err"; then
    printf '%s\n' '{"problem":"signed-out"}'
    exit 0
  fi
  grep -q 'Neon\|Carbon\|Claude\|Gemini' "$dir/out" || exit "$NO_REPLY"
  run_agy -p /usage --output-format json --log-file "$dir/log"
  grep -m1 '^{' "$dir/out" || exit "$NO_REPLY"
}

case "$1" in
  claude) claude_usage ;;
  codex) codex_usage ;;
  agy) agy_usage "$2" ;;
  *) exit "$NO_REPLY" ;;
esac
