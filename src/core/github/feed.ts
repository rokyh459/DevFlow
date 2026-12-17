import type { RepoSnapshot } from './repo'

/** What happened in the connected repos, newest first, from what DevFlow already keeps about them. */
export interface GitHubEvent {
  id: string; repo: string; at: string; by: string | null
  kind: 'commit' | 'pull-opened' | 'pull-merged' | 'pull-closed' | 'issue-opened' | 'issue-closed'
  title: string; number: number | null; url: string
  /** Commits by one person in a row are one line: how many. */
  count: number
}

export function githubEvents(snaps: RepoSnapshot[], limit: number): GitHubEvent[] {
  const all = snaps.flatMap(({ repo, commits, pulls, issues }) => {
    const event = (kind: GitHubEvent['kind'], at: string, by: string | null, x: { title: string; url: string; number?: number }, key: string | number): GitHubEvent =>
      ({ id: `${repo}:${kind}:${key}`, repo, at, by, kind, title: x.title, url: x.url, number: x.number ?? null, count: 1 })
    return [
      ...commits.map(c => event('commit', c.date, c.login ?? c.author, { title: c.message.split('\n')[0], url: c.url }, c.sha)),
      ...pulls.flatMap(p => [event('pull-opened', p.createdAt, p.author, p, p.number),
        ...(p.mergedAt ? [event('pull-merged', p.mergedAt, null, p, p.number)] : p.closedAt ? [event('pull-closed', p.closedAt, null, p, p.number)] : [])]),
      ...issues.flatMap(i => [event('issue-opened', i.createdAt, i.author, i, i.number), ...(i.closedAt ? [event('issue-closed', i.closedAt, null, i, i.number)] : [])]),
    ]
  }).filter(e => e.at).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  const out: GitHubEvent[] = []
  for (const e of all) {
    const last = out[out.length - 1]
    if (last?.kind === 'commit' && e.kind === 'commit' && last.repo === e.repo && last.by === e.by) { last.count++; continue }
    if (out.length === limit) break
    out.push(e)
  }
  return out
}
