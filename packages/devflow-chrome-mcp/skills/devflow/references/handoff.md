# Finishing and handing over

The next one to read this has none of your context: no chat, no open files, no memory of what failed.

**`task_finish`** when it is done. `summary` says what changed and how you checked it. If the task has an acceptance
list, go through it honestly: `acceptanceMet: true` means you checked each item. Use `to: "In Review"` when a person
has to look first. If a PR is open, DevFlow marks the task Done by itself when it is merged.

**`task_handoff`** when you stop early, run out of room, or are blocked:

- `done`: what works now, and where (files, commits).
- `next`: the very next action, concrete enough to start at once.
- `watchOut`: what you tried that failed and why, tests that are red, anything you are not sure of.
- `branch`: where the work is. Push it, or say that it is only on this machine.

Good: "Device flow works end to end (`src/auth.ts`, tests pass). Next: show the expiry countdown in `SignIn.tsx`. Watch
out: GitHub answers `slow_down` if polled faster than `interval`; don't retry on a fixed timer."

Not useful: "Made good progress on auth. Continue from here."
