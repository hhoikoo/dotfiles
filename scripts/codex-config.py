#!/usr/bin/env python3
"""Merge the dotfiles' Codex settings into ~/.codex/config.toml (or $CODEX_HOME/config.toml).

The file is untracked and also holds per-host entries (trusted projects, plugins, marketplaces), so
this edits it line by line: a wanted key is replaced in place or added to its table, a missing table
is appended, and everything else, comments included, is left as it is. A second run changes nothing.

Usage: scripts/codex-config.py [--check]
  --check   change nothing; exit 1 when a wanted key is missing or different
"""
import os
import re
import sys

# (table, key, TOML value); table "" is the top level
WANTED = [
    ("", "check_for_update_on_startup", "false"),
    ("analytics", "enabled", "false"),
    ("feedback", "enabled", "false"),
    ("otel", "exporter", '"none"'),
    ("otel", "metrics_exporter", '"none"'),
    ("notice", "hide_full_access_warning", "true"),
    ("notice", "hide_world_writable_warning", "true"),
    ("notice", "hide_rate_limit_model_nudge", "true"),
]

HEADER = re.compile(r"^\s*\[\[?([^\]]+)\]\]?\s*(#.*)?$")


def table_of(line):
    m = HEADER.match(line)
    return m.group(1).strip() if m else None


def merge(lines):
    """Return the merged lines."""
    for table, key, value in WANTED:
        want = f"{key} = {value}"
        key_re = re.compile(rf"^\s*{re.escape(key)}\s*=")
        current = ""
        start = None  # index of the table's header, or -1 for the top level
        end = None  # index after the table's last line
        replaced = False
        for i, line in enumerate(lines):
            t = table_of(line)
            if t is not None:
                if current == table and start is not None and end is None:
                    end = i
                current = t
                if t == table and start is None:
                    start = i
                continue
            if current == table and key_re.match(line):
                if line.strip() != want:
                    lines[i] = want
                replaced = True
                break
        if replaced:
            continue
        if table == "":
            first = next((i for i, l in enumerate(lines) if table_of(l) is not None), len(lines))
            lines.insert(first, want)
            if first < len(lines) - 1 and lines[first + 1].strip():
                lines.insert(first + 1, "")
        elif start is None:
            if lines and lines[-1].strip():
                lines.append("")
            lines += [f"[{table}]", want]
        else:
            stop = end if end is not None else len(lines)
            while stop > start + 1 and not lines[stop - 1].strip():
                stop -= 1
            lines.insert(stop, want)
    return lines


def main():
    path = os.path.join(os.environ.get("CODEX_HOME") or os.path.expanduser("~/.codex"), "config.toml")
    old = open(path).read().split("\n") if os.path.exists(path) else []
    if old and old[-1] == "":
        old.pop()
    new = merge(list(old))
    if "--check" in sys.argv:
        sys.exit(0 if new == old else 1)
    if new == old:
        print(f"ok    {path} has the Herdr settings")
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        f.write("\n".join(new) + "\n")
    os.replace(tmp, path)
    print(f"done  {path} updated")


if __name__ == "__main__":
    main()
