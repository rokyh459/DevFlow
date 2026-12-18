# The GitHub repo of a project

Everything a person does on github.com for a project's repo can be read with `repo_read` and changed with
`repo_write`. Every change waits for the person in DevFlow, unless they allowed that kind of change for a while.
Some always ask (marked **asks** below). A denied change is an answer: don't make it with `git`, `gh` or another
tool instead.

## Reading: `repo_read`

| `what` | Gives | With |
|---|---|---|
| `file`, `files` | A file's text; the files under a folder | `path`, `ref` (any branch, tag or commit) |
| `issue`, `pull` | One issue or pull request with its comments (30 a page); an issue's sub-issues and what closes it, a pull request's branches and whether it can be merged | `number`, `page` |
| `diff` | A pull request's changes. A big one starts with its list of files | `number`, `path` for one file or folder (much shorter), `offset` for the next part |
| `reviews` | A pull request's reviews, and each line thread with its `threadId` and whether it is resolved | `number` |
| `commits` | The commits of any branch, newest first (40 a page) | `ref`, `path`, `page` |
| `commit` | One commit with its diff | `ref` (the sha) |
| `compare` | What `ref` has that `base` doesn't: ahead/behind, commits and diff | `ref`, `base` (default branch if left out) |
| `tags`, `releases` | Tags; releases with their notes | `page` |
| `labels`, `milestones` | The repo's labels; its milestones with their numbers | |
| `workflows` | The workflows, and what those started by hand ask for | `ref` |
| `runs` | Workflow runs, newest first | `ref` (a branch), `page` |
| `run` | One run's jobs and the steps that failed, with the end of each failed job's log | `number` (the run id) |
| `log` | One job's whole log, failed or not | `number` (the job id, from `run`), `offset` |
| `alerts` | Security alerts: vulnerable dependencies, code scanning, leaked secrets (never the secret) | |
| `discussions`, `discussion` | The discussions; one with its answers and their ids | `page`; `number` |
| `insights` | Who wrote it, its languages, visitors of the last 14 days | |
| `access` | Who may work in the repo, and who is invited | |
| `protection` | The rules of a branch | `ref` (default branch if left out) |
| `variables` | Actions variables with their values, secrets by name only | |

`projectId` can also be `owner/name`, to read any repo the person can see. `repo_activity` gives the repo's latest state across issues, pull requests, branches and checks in one call. Start there.

## Changing: `repo_write`

The tool's schema has one line per action with everything it takes; input that doesn't fit is answered with that line.
Send related changes as one list. Each item is `{ action, input }`, and every input has `projectId`.

**Issues.** `issue.open` (title, body, labels, assignees, milestone, taskId), `issue.edit` (title, body, labels,
assignees, milestone; null clears it), `issue.comment`, `issue.comment.edit`, `issue.comment.delete` (**asks**),
`issue.close` (reason `completed`, `not_planned` or `duplicate`), `issue.reopen`, `issue.lock` (reason),
`issue.pin`, `issue.react` (`+1`, `heart`, `rocket` …; `commentId` for a comment), `issue.sub` (add/remove
sub-issue numbers), `issue.transfer` (to a repo of the same owner, **asks**), `task.publish` (a task as an issue).

**Labels and milestones.** `label.create` (name, color `#rrggbb`, description), `label.edit` (`to` renames),
`label.delete` (**asks**), `milestone.create` (title, due `YYYY-MM-DD`), `milestone.edit` (`state: closed` closes
it), `milestone.delete` (**asks**).

**Branches and tags.** `branch.create` (from a branch, or `sha` to restore a deleted one; `taskId` names it after a
task), `branch.rename` (**asks** for the default branch), `branch.delete` (**asks**), `tag.create`, `tag.delete` (**asks**).

**Files.** `files.commit` (whole files onto a branch; `content: null` deletes; **asks** on the default branch).

**Pull requests.** `pr.open` (also takes `reviewers`, `assignees`, `labels`, `draft`, `taskId`), `pr.edit` (title, body, base), `pr.draft` (`draft: false` marks it ready),
`pr.update` (bring the base branch in; give the head `sha` you saw), `pr.reviewers` (add/remove logins or
`teams`), `pr.merge` (method, head `sha`).

`pr.automerge` has GitHub merge it once its reviews and checks pass (`on: false` takes it back, **asks**).

**Reviews.** `pr.review`: `event` `APPROVE`, `REQUEST_CHANGES` or `COMMENT`, a `body`, and `comments` on lines
(`path`, `line`, `side` `RIGHT` for the new version or `LEFT` for the old, `startLine` for several lines). A
```` ```suggestion ```` block in a comment proposes the replacement for those lines. `pr.line.comment` comments on
a line right away, `pr.line.reply` answers a thread (`commentId` of its first comment), `pr.thread.resolve`
(`threadId` from `repo_read what=reviews`; `resolved: false` opens it again), `pr.review.dismiss` (**asks**).

**Releases.** `release.create` (tag, target, `notes: true` lets GitHub write them from what was merged, name,
body, draft, prerelease, latest), `release.edit`, `release.delete` (**asks**).

**Actions.** `run.rerun` (`failedOnly`, or `jobId` for one job; `debug`), `run.cancel`, `run.delete` (**asks**),
`workflow.dispatch` (workflow id or file name, `ref`, `inputs` as strings), `workflow.enable` (`enabled: false`
turns it off).

**Discussions.** `discussion.open` (title, body, `category` by name), `discussion.comment` (`replyTo` a comment's id),
`discussion.answer` (`commentId`; `on: false` takes it back), `discussion.close` (`closed: false` opens it again).

**Security.** `alert.close` (`kind` `dependency`, `code` or `secret`, number, `reason` `wont_fix`, `false_positive`,
`used_in_tests` or `fixed`, **asks**), `alert.reopen`, `alert.enable` (`fixes: true` lets Dependabot open pull requests, **asks**).
Fix an alert rather than dismiss it, unless the person said so.

**Settings.** `access.set` (login, `access` `pull`, `triage`, `push`, `maintain` or `admin`; invites someone new, **asks**),
`access.remove` (**asks**), `branch.protect` (only the rules you give change, **asks**), `branch.unprotect` (**asks**),
`variable.set` (never a secret: everyone who can write to the repo can read it), `variable.delete` (`secret: true` for a
secret, **asks**). A secret's value can only be set on GitHub, by the person.

## The person's own account

`github_account` reads what belongs to no project. What waits for them: `what` `notifications` (`all: true` for read ones
too), `pulls` and `issues` in every repo (`role` `created`, `assigned`, `review` or `mentioned`; `state`). All of GitHub:
`search` (`kind` `repos`, `issues`, `code` or `users`; `find` takes GitHub's words, like `repo:owner/name is:open`). Boards:
`projects` lists them, `board` (`id`) gives one with its fields and items. And `profile`, `repos`, `stars`, `gists`, `gist`
(`id`), `packages`, `orgs`, `invitations`, `followers`, `following`. `find` filters, `limit` and `page` keep it short.

`github_account_write` changes it behind the same approval: `account.notification.read` (`done: true` takes it out of the
inbox), `.mute`, `.clear`; `account.board.create`, `.edit`, `.add` (an issue, a pull request or a draft), `.set` (a field by name,
like Status to Done), `.remove`; `account.star`, `account.watch`, `account.fork`, `account.follow`, `account.invitation.answer`;
`account.repo.create`, `account.repo.edit`; `account.gist.create`, `.edit`, `.delete`; `account.profile.edit`,
`account.status.set`, `account.social.edit`, `account.email.visibility`. Only do this when the person asked for it: much of it is public.

## Recipes

- **What should I look at?** `github_account what=notifications`, and `what=pulls role=review` for reviews asked of the person.
- **A failing check on a pull request.** `repo_read what=runs ref=<branch>`, then `what=run number=<id>` for the
  failed job's log. Fix it, push, and if the failure was flaky, `run.rerun` with `failedOnly: true`.
- **Review a pull request.** `what=pull` and `what=diff` (or `what=reviews` to see what others said), then one
  `pr.review` with every line comment in it, rather than many `pr.line.comment` calls.
- **Answer review comments.** `what=reviews`, fix the code, then `pr.line.reply` on each thread and
  `pr.thread.resolve` on the ones dealt with, all in one `repo_write`.
- **Ship a release.** `what=compare base=<last tag> ref=<default branch>` to see what's new, then `release.create`
  with `notes: true`.
