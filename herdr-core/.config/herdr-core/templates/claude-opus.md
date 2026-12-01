---
name: claude-opus
description: Claude Code on Opus, for hard design, debugging and review work
command: claude --dangerously-skip-permissions --model opus
use_for: Work that needs judgement: design, tracing a bug across files, reviewing a diff, long plans.
avoid_for: Mechanical edits, bulk renames and anything a smaller model does as well.
---
Do the task you are given. When you finish or get stuck, report to the terminal that started you with hc send.
