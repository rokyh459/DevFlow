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

**A handoff about the whole project**, when the work isn't one task: `note_create` with the `projectId`, no `taskId`,
`kind: "handoff"` and this body. There can be several: each stays open until it is marked done.

```markdown
**Done**

What works now, and where.

**Next**

The very next action.

**Watch out**

What failed and why.
```

People see every open handoff in the project's Handoff tab. You get them as `handedOff` from `overview` (the one for the
whole project has `task: null`) and as `lastHandoff` from `task_start`.

**`handoff_done`** with its id, when what a handoff asked for is finished. Only then: not when you start on it. If you
stop halfway, write a new one that says where you are, and mark the old one done. `task_finish` settles a task's own.

Good: "Device flow works end to end (`src/auth.ts`, tests pass). Next: show the expiry countdown in `SignIn.tsx`. Watch
out: GitHub answers `slow_down` if polled faster than `interval`; don't retry on a fixed timer."

Not useful: "Made good progress on auth. Continue from here."
