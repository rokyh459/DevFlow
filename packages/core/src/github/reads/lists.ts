import type { GitHub } from '../client'
import type { Branch, Issue, Pull } from '../repo'
import type { Release } from '../details'
import type { RestBranch } from '../wire/code'
import type { RestIssue, RestPull } from '../wire/work'
import { gh } from './cache'
import { releases, type ReleaseDetail } from './releases'

/* ── Lists past the snapshot's latest ── */

export async function issuesPage(repo: string, page: number, client?: GitHub) {
  const r = await (await gh(client)).page<RestIssue>(`/repos/${repo}/issues?state=all&sort=updated`, page, 50)
  // GitHub's issues include pull requests: those are listed with the pull requests.
  return { items: r.items.filter(i => !i.pull_request).map(toIssue), more: r.more }
}
export async function pullsPage(repo: string, page: number, client?: GitHub) {
  const r = await (await gh(client)).page<RestPull>(`/repos/${repo}/pulls?state=all&sort=updated&direction=desc`, page, 50)
  return { items: r.items.map(toPull), more: r.more }
}
export async function branchesPage(repo: string, page: number, client?: GitHub) {
  const r = await (await gh(client)).page<RestBranch>(`/repos/${repo}/branches`, page, 100)
  return { items: r.items.map(toBranch), more: r.more }
}
export async function releasesPage(repo: string, page: number, client?: GitHub) {
  const r = await releases(repo, page, client)
  return { items: r.items.map(toReleaseRow), more: r.more }
}

/* ── REST answers in the snapshot's shapes, for rows past its latest ── */

export const toIssue = (i: RestIssue): Issue => ({
  number: i.number, title: i.title, body: i.body ?? '', url: i.html_url, state: i.state === 'open' ? 'open' : 'closed',
  reason: i.state_reason === 'not_planned' || i.state_reason === 'duplicate' ? 'not_planned' : i.state === 'closed' ? 'completed' : null,
  author: i.user?.login ?? null, assignees: (i.assignees ?? []).map(a => a.login), labels: (i.labels ?? []).map(l => ({ name: l.name, color: l.color })),
  comments: i.comments ?? 0, createdAt: i.created_at, updatedAt: i.updated_at, closedAt: i.closed_at,
})
export const toPull = (p: RestPull): Pull => ({
  number: p.number, title: p.title, body: p.body ?? '', url: p.html_url, state: p.merged_at ? 'merged' : p.state === 'open' ? 'open' : 'closed', draft: !!p.draft,
  author: p.user?.login ?? null, head: p.head?.ref ?? '', headSha: p.head?.sha ?? '', base: p.base?.ref ?? '', additions: p.additions ?? 0, deletions: p.deletions ?? 0, files: p.changed_files ?? 0,
  review: null, mergeable: null, checks: null, reviewers: (p.requested_reviewers ?? []).map(r => r.login),
  labels: (p.labels ?? []).map(l => ({ name: l.name, color: l.color })), comments: 0,
  createdAt: p.created_at, updatedAt: p.updated_at, mergedAt: p.merged_at, closedAt: p.closed_at,
})
export const toBranch = (b: RestBranch): Branch => ({ name: b.name, sha: b.commit?.sha ?? '', date: '', message: '' })
export const toReleaseRow = (r: ReleaseDetail): Release => ({ name: r.name, tag: r.tag, url: r.url, author: r.author, at: r.at, latest: false, prerelease: r.prerelease, draft: r.draft })
