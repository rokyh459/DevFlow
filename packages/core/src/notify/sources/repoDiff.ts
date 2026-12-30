import type { RepoSnapshot } from '../../github/repo'
import type { NotifyInput } from '../notify'

/*
 * What changed in a project's repo between two reads of it: pull requests opened, merged, closed, reviewed or
 * failing, and issues opened. Pure; refreshRepo sends what it finds. The person's own doings aren't told back
 * to them. With no earlier read there is nothing to compare, so nothing is sent.
 */

export function repoNotices(projectId: string, prev: RepoSnapshot | null, next: RepoSnapshot): NotifyInput[] {
  if (!prev) return []
  const out: NotifyInput[] = []
  const me = next.viewer.toLowerCase()
  const others = (login: string | null) => !!login && login.toLowerCase() !== me
  const before = new Map(prev.pulls.map(p => [p.number, p]))
  const say = (kind: string, number: number, pull: boolean, event: string, title: string, body: string, url: string) => out.push({
    kind, projectId, url, title, body: `${body} · ${next.repo} #${number}`,
    dedupeKey: `repo:${next.repo}#${number}:${event}`.toLowerCase(), ref: `${next.repo}#${number}`.toLowerCase(),
    route: `projects/${projectId}?${pull ? 'pr' : 'issue'}=${number}`,
  })
  for (const p of next.pulls) {
    const was = before.get(p.number)
    if (!was) {
      // Only new since the last read: the list holds the 40 most recently updated, so an old one can come into it.
      if (p.state === 'open' && p.createdAt > prev.at && others(p.author)) say('repo.pr_opened', p.number, true, 'opened', p.title, `${p.author} opened a pull request${p.draft ? ' (draft)' : ''}`, p.url)
      continue
    }
    if (was.state === 'open' && p.state === 'merged') say('repo.pr_merged', p.number, true, 'merged', p.title, 'Merged', p.url)
    else if (was.state === 'open' && p.state === 'closed') say('repo.pr_closed', p.number, true, `closed:${p.closedAt}`, p.title, 'Closed without merging', p.url)
    if (p.state !== 'open') continue
    if (p.review !== was.review && p.review === 'changes') say('repo.changes_requested', p.number, true, `changes:${p.updatedAt}`, p.title, 'Changes requested', p.url)
    if (p.review !== was.review && p.review === 'approved') say('repo.approved', p.number, true, `approved:${p.updatedAt}`, p.title, 'Approved', p.url)
    if (p.checks === 'failing' && was.checks !== 'failing') say('repo.checks_failing', p.number, true, `failing:${p.headSha}`, p.title, 'Checks fail', p.url)
  }
  const known = new Set(prev.issues.map(i => i.number))
  for (const i of next.issues) {
    if (!known.has(i.number) && i.state === 'open' && i.createdAt > prev.at && others(i.author)) say('repo.issue_opened', i.number, false, 'opened', i.title, `${i.author} opened an issue`, i.url)
  }
  return out
}
