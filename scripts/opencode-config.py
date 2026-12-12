#!/usr/bin/env python3
"""Merge the dotfiles' opencode entries into ~/.config/opencode/opencode.jsonc (or $XDG_CONFIG_HOME/opencode).

The file is untracked and also holds per-host settings, so this only adds what is missing: the rules files
as instructions, and the agent-marketplace plugin with cold-reader in its omitInstructions option (opencode
drops unknown keys from agent files, so the plugin is told which agents run without the global instructions).
Everything else is kept. A file with comments or
trailing commas is not valid JSON; it is left alone with a warning. A second run changes nothing.

Usage: scripts/opencode-config.py [--check]
  --check   change nothing; exit 1 when an entry is missing or the file cannot be read
"""
import json
import os
import sys

SCHEMA = "https://opencode.ai/config.json"
INSTRUCTIONS = "~/.config/opencode/rules/*.md"
PLUGIN = "github:hhoikoo/agent-marketplace#main"
OMIT_INSTRUCTIONS = ["cold-reader"]


def config_path():
    base = os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config")
    return os.path.join(base, "opencode", "opencode.jsonc")


def merge(config):
    """Return the merged config and whether it changed."""
    changed = False
    instructions = config.setdefault("instructions", [])
    plugins = config.setdefault("plugins", [])
    for key, values in (("instructions", instructions), ("plugins", plugins)):
        if not isinstance(values, list):
            raise ValueError(f"{key} is not a list")
    if INSTRUCTIONS not in instructions:
        instructions.append(INSTRUCTIONS)
        changed = True
    index = next((i for i, p in enumerate(plugins) if p == PLUGIN or (isinstance(p, dict) and p.get("package") == PLUGIN)), None)
    if index is None:
        plugins.append({"package": PLUGIN})
        index = len(plugins) - 1
        changed = True
    elif plugins[index] == PLUGIN:
        plugins[index] = {"package": PLUGIN}
        changed = True
    options = plugins[index].setdefault("options", {})
    omit = options.setdefault("omitInstructions", [])
    for agent in OMIT_INSTRUCTIONS:
        if agent not in omit:
            omit.append(agent)
            changed = True
    return config, changed


def main():
    check = "--check" in sys.argv
    path = config_path()
    if os.path.exists(path):
        try:
            with open(path) as f:
                config = json.load(f)
        except ValueError as err:
            print(f"warn  {path} is not plain JSON ({err}); add {INSTRUCTIONS} to instructions and {PLUGIN} to plugins by hand", file=sys.stderr)
            sys.exit(1)
    else:
        config = {"$schema": SCHEMA}
    try:
        config, changed = merge(config)
    except ValueError as err:
        print(f"warn  {path}: {err}", file=sys.stderr)
        sys.exit(1)
    if check:
        sys.exit(1 if changed else 0)
    if not changed:
        print(f"ok    {path} has the rules and the agent-marketplace plugin")
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(config, f, indent=2)
        f.write("\n")
    os.replace(tmp, path)
    print(f"done  {path} updated")


if __name__ == "__main__":
    main()
