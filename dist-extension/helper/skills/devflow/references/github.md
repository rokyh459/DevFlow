# The GitHub repo of a project

Everything a person does on github.com for a project's repo can be read with `repo_read` and changed with
`repo_write`. Every change waits for the person in DevFlow, unless they allowed that kind of change for a while.
Some always ask (marked **asks** below). A denied change is an answer: don't make it with `git`, `gh` or another
tool instead.

## Reading: `repo_read`

| `what` | Gives | With |
|---|---|---|
| `file`, `files` | A file's text; the files under a folder, by folder | `path`, `ref` (any branch, tag or commit) |
| `issue`, `pull` | One issue or pull request with its comments (30 a page); an issue's sub-issues and what closes it, a pull request's branches and whether it can be merged | `number`, `page` |
| `diff` | A pull request's changes. A big one starts with its list of files; lock files and builds are only named, unless `path` asks for them | `number`, `path` for one file or folder (much shorter), `offset` for the next part |
| `reviews` | A pull request's reviews, and each line thread with its `threadId` and whether it is resolved | `number` |
| `commits` | The commits of any branch, newest first (40 a page) | `ref`, `path`, `page` |
| `commit` | One commit with its diff | `ref` (the sha), `path` |
| `compare` | What `ref` has that `base` doesn't: ahead/behind, commits and diff | `ref`, `base` (default branch if left out), `path` |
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
Send related changes as one list. Each item is `{ action, input }`, and every input has `projectId`. What the lines don't say:

- **Always ask**, even when the person allowed that kind for the hour: deleting anything, `issue.transfer`, `pr.merge`,
  `pr.automerge`, `pr.review.dismiss`, `alert.close`, `alert.enable`, `access.*`, `branch.protect`, `branch.unprotect`,
  `repo.create`, and renaming or committing to the default branch.
- **Labels** take a colour as `#rrggbb`. **Reviews**: `side` is `RIGHT` for the new version of a line and `LEFT` for the old;
  `threadId` and `commentId` come from `repo_read what=reviews`. A `` ```suggestion `` block replaces the lines it is on.
- **Pull requests**: give `pr.update` and `pr.merge` the head `sha` you saw, so nothing newer is merged unseen.
- **Security**: fix an alert rather than dismiss it, unless the person said so. A secret's value can only be set on GitHub, by
  the person; `variable.set` is for what everyone may read.

## The person's own account

`github_account` reads what belongs to no project. What waits for them: `what` `notifications` (`all: true` for read ones
too), `pulls` and `issues` in every repo (`role` `created`, `assigned`, `review` or `mentioned`; `state`). All of GitHub:
`search` (`kind` `repos`, `issues`, `code` or `users`; `find` takes GitHub's words, like `repo:owner/name is:open`). Boards:
`projects` lists them, `board` (`id`) gives one with its fields and items. And `profile`, `repos`, `stars`, `gists`, `gist`
(`id`), `packages`, `orgs`, `invitations`, `followers`, `following`. `find` filters, `limit` and `page` keep it short.

`github_account_write` changes it behind the same approval; its schema lists the actions. Only do this when the person asked for
it: much of it is public.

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
