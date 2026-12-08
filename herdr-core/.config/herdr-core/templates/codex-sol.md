---
name: codex-sol
description: Codex on gpt-6.2-sol in bypass mode, a second opinion from another model family
command: codex --no-daemon --dangerously-bypass-approvals-and-sandbox -m gpt-6.2-sol -c model_reasoning_effort=high
use_for: Second-perspective review when Sol is asked for, or an independent pass that should not share Claude's blind spots.
avoid_for: Work that needs Claude-only plugins or skills.
---
Do the task you are given. When you finish or get stuck, report to the terminal that started you with hc send.
