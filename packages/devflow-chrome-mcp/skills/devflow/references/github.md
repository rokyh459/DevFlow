# The GitHub repo of a project

Everything a person does on github.com for a project's repo can be read with `repo_read` and changed with
`repo_write`. Every change waits for the person in DevFlow, unless they allowed that kind of change for a while.
Some always ask (marked **asks** below). A denied change is an answer: don't make it with `git`, `gh` or another
tool instead.

## Reading: `repo_read`

| `what` | Gives | With |
|---|---|---|
| `file`, `files` | A file's text; the files under a folder | `path`, `ref` (any branch, tag or commit) |
| `issue`, `pull` | One issue or pull request with its comments | `number` |
| `diff` | A pull request's changes | `number`, `offset` for the next part |
| `reviews` | A pull request's reviews, and each line thread with its `threadId` and whether it is resolved | `number` |
| `commits` | The commits of any branch, newest first (40 a page) | `ref`, `path`, `page` |
| `commit` | One commit with its diff | `ref` (the sha) |
| `compare` | What `ref` has that `base` doesn't: ahead/behind, commits and diff | `ref`, `base` (default branch if left out) |
| `tags`, `releases` | Tags; releases with their notes | `page` |
| `labels`, `milestones` | The repo's labels; its milestones with their numbers | |
| `runs` | Workflow runs, newest first | `ref` (a branch), `page` |
| `run` | One run's jobs and the steps that failed, with the end of each failed job's log | `number` (the run id) |

`repo_activity` gives the repo's latest state across issues, pull requests, branches and checks in one call. Start there.

## Changing: `repo_write`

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

## The person's own account

`github_account` reads what belongs to no project: `what` is `profile`, `repos`, `stars`, `gists`, `gist` (`id`),
`projects`, `packages`, `orgs`, `followers` or `following`; `find` filters. `github_account_write` changes it behind
the same approval: `account.profile.edit`, `account.status.set`, `account.social.edit`, `account.email.visibility`,
`account.star` and `account.follow` (`on: false` takes it back), `account.gist.create`, `account.gist.edit`,
`account.gist.delete`, `account.repo.create`, `account.repo.edit` (description, website, topics, visibility, archive,
features). Only do this when the person asked for it: most of it is public.

## Recipes

- **A failing check on a pull request.** `repo_read what=runs ref=<branch>`, then `what=run number=<id>` for the
  failed job's log. Fix it, push, and if the failure was flaky, `run.rerun` with `failedOnly: true`.
- **Review a pull request.** `what=pull` and `what=diff` (or `what=reviews` to see what others said), then one
  `pr.review` with every line comment in it, rather than many `pr.line.comment` calls.
- **Answer review comments.** `what=reviews`, fix the code, then `pr.line.reply` on each thread and
  `pr.thread.resolve` on the ones dealt with, all in one `repo_write`.
- **Ship a release.** `what=compare base=<last tag> ref=<default branch>` to see what's new, then `release.create`
  with `notes: true`.
