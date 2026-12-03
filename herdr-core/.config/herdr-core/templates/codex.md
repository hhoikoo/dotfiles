---
name: codex
description: Codex in bypass mode, a second opinion from another model family
command: codex --no-daemon --dangerously-bypass-approvals-and-sandbox
use_for: Independent implementation or review that should not share Claude's blind spots.
avoid_for: Work that needs Claude-only plugins or skills.
---
Do the task you are given. When you finish or get stuck, report to the terminal that started you with hc send.
