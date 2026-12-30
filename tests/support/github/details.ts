import { FakeGitHub } from '../fakeGitHub'
import type { Answer } from './types'

/** A repo’s details, as the GitHub tab and the overview ask for them. */
export function repoDetails(hub: FakeGitHub, { query, variables }: any): Answer {
  const repo = hub.repos.get(`${variables.owner}/${variables.name}`.toLowerCase())
  if (!repo) return { status: 200, body: { data: { repository: null }, errors: [{ type: 'NOT_FOUND', message: 'nope' }] } }
  const commits: any[] = []
  for (let s = repo.refs.get('main') ?? null; s; s = repo.commits.get(s)!.parent) {
    const c = repo.commits.get(s)!
    commits.push({ oid: s, message: c.message, url: `https://github.com/${repo.name}/commit/${s}`, committedDate: c.date, author: { name: 'Octo', user: { login: hub.login } } })
  }
  const between = (since: string | null, until: string) => commits.filter(c => (!since || Date.parse(c.committedDate) >= Date.parse(since)) && Date.parse(c.committedDate) <= Date.parse(until))
  if (String(query).includes('before:history')) {
    const nodes = between(variables.since, variables.until), from = Number(variables.after ?? 0)
    return { status: 200, body: { data: { repository: { defaultBranchRef: commits.length ? { target: { before: { totalCount: between(null, variables.before).length },
      page: { totalCount: nodes.length, pageInfo: { hasNextPage: nodes.length > from + 100, endCursor: String(from + 100) }, nodes: nodes.slice(from, from + 100) } } } : null } } } }
  }
  const readme = repo.refs.size ? hub.files(repo.name)['README.md'] : undefined
  // The GitHub tab's details: the same repo, asked about its history (w0…w11 are weeks).
  const weeks = Object.fromEntries([...String(query).matchAll(/(w\d+):history\(since:"([^"]+)",until:"([^"]+)"\)/g)]
    .map(([, key, since, until]) => [key, { totalCount: commits.filter(c => Date.parse(c.committedDate) >= Date.parse(since) && Date.parse(c.committedDate) <= Date.parse(until)).length }]))
  const ancestors = (sha: string | null | undefined) => { const out = new Set<string>(); for (let s = sha ?? null; s; s = repo.commits.get(s)?.parent ?? null) out.add(s); return out }
  const main = ancestors(repo.refs.get('main'))
  const compare = (sha: string) => { const own = ancestors(sha); return { aheadBy: [...main].filter(s => !own.has(s)).length, behindBy: [...own].filter(s => !main.has(s)).length } }
  const state = !repo.checks.length ? null : repo.checks.some(c => c.conclusion === 'FAILURE') ? 'FAILURE' : 'SUCCESS'
  return { status: 200, body: { data: { viewer: { login: hub.login }, repository: {
    nameWithOwner: repo.name, description: 'A repo', url: `https://github.com/${repo.name}`, isPrivate: repo.private, isArchived: false, viewerPermission: repo.canPush ? 'ADMIN' : 'READ', stargazerCount: 12, pushedAt: hub.now(),
    primaryLanguage: { name: 'TypeScript', color: '#3178c6' }, licenseInfo: { spdxId: 'MIT' },
    defaultBranchRef: repo.refs.size ? { name: 'main', target: { history: { nodes: commits }, all: { totalCount: commits.length }, ...weeks,
      recent: { nodes: commits.slice(0, 40).map(c => ({ oid: c.oid, additions: 12, deletions: 3, changedFilesIfAvailable: 2, statusCheckRollup: state && { state } })) },
      statusCheckRollup: state && { state, contexts: { totalCount: repo.checks.length, nodes: repo.checks } } } } : null,
    homepageUrl: null, forkCount: 3, watchers: { totalCount: 2 }, repositoryTopics: { nodes: [] }, languages: { totalSize: 1000, edges: [{ size: 900, node: { name: 'TypeScript', color: '#3178c6' } }, { size: 100, node: { name: 'CSS', color: '#663399' } }] },
    closedIssues: { totalCount: repo.issues.filter(i => i.state !== 'OPEN').length }, mergedPulls: { totalCount: repo.pulls.filter(p => p.state === 'MERGED').length }, releases: { totalCount: repo.releases.length, nodes: repo.releases },
    refs: { totalCount: repo.refs.size, nodes: [...repo.refs].map(([name, oid]) => ({ name, compare: compare(oid), target: { oid, committedDate: repo.commits.get(oid)?.date, messageHeadline: repo.commits.get(oid)?.message } })) },
    openIssues: { totalCount: repo.issues.filter(i => i.state === 'OPEN').length }, openPulls: { totalCount: repo.pulls.filter(p => p.state === 'OPEN').length },
    issues: { nodes: repo.issues }, pullRequests: { nodes: repo.pulls }, readme: readme ? { text: readme } : null,
  } } } }
}
