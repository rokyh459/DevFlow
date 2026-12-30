import { db } from '../database/db'
import { type GitHub } from './client'
import { github } from './token'
import { GitHubError, splitRepo } from './types'
import type { ContributionDay } from './contributions'
import { commitDays } from './history'
import { nodesOf as nodes, totalOf as total, type Login, type Nodes, type RepoAnswer } from './wire/graph'
import type { RestContributor } from './wire/repos'
import { checksOf, type Checks, type RepoSnapshot } from './repo'

/**
 * The slower half of what DevFlow shows about a repo: history, releases, languages, every check. It is read only
 * while someone looks at the GitHub tab, and kept with the snapshot, so the background refresh stays one light query.
 */

export interface Check { name: string; workflow: string | null; state: 'passing' | 'failing' | 'running' | 'skipped'; url: string | null; seconds: number | null }
export interface Release { name: string; tag: string; url: string; author: string | null; at: string; latest: boolean; prerelease: boolean; draft: boolean }
export interface Week { from: string; to: string; commits: number }
export interface RepoDetails {
  at: string
  homepage: string | null
  topics: string[]
  forks: number
  watchers: number
  closedIssues: number
  mergedPulls: number
  languages: { name: string; color: string | null; percent: number }[]
  totalCommits: number
  totalBranches: number
  totalReleases: number
  /** Commits on the default branch in 7-day steps that end today, oldest first. */
  weeks: Week[]
  /** Commits on the default branch on each of the last 365 days, oldest first. null: GitHub didn't say; missing: read by an older version. */
  days?: ContributionDay[] | null
  /** On the default branch's latest commit: what they add up to, and each of them. */
  checksState: Checks
  checks: Check[]
  totalChecks: number
  /** By commit sha. */
  commits: Record<string, { additions: number; deletions: number; files: number | null; checks: Checks }>
  /** By branch name, against the default branch. */
  branches: Record<string, { ahead: number | null; behind: number | null; checks: Checks }>
  releases: Release[]
  contributors: { login: string; url: string; avatarUrl: string | null; commits: number }[]
}

export const WEEKS = 12

/** The last `WEEKS` runs of seven days, the last one ending tonight. Oldest first. */
export function weekRanges(now = new Date()): { from: Date; to: Date }[] {
  // By calendar day, so a week that crosses a clock change still starts at midnight.
  const midnight = (daysAgo: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1 - daysAgo)
  return Array.from({ length: WEEKS }, (_, i) => WEEKS - 1 - i).map(back => ({ from: midnight((back + 1) * 7), to: new Date(midnight(back * 7).getTime() - 1000) }))
}

const stamp = (d: Date) => d.toISOString().replace(/\.\d+Z$/, 'Z')

const query = (ranges: { from: Date; to: Date }[]) => `query($owner:String!,$name:String!,$base:String!){
  repository(owner:$owner,name:$name){
    homepageUrl forkCount watchers{totalCount}
    repositoryTopics(first:8){nodes{topic{name}}}
    languages(first:6,orderBy:{field:SIZE,direction:DESC}){totalSize edges{size node{name color}}}
    closedIssues:issues(states:CLOSED){totalCount}
    mergedPulls:pullRequests(states:MERGED){totalCount}
    releases(first:30,orderBy:{field:CREATED_AT,direction:DESC}){totalCount nodes{name tagName url isDraft isPrerelease isLatest publishedAt createdAt author{login}}}
    refs(refPrefix:"refs/heads/",first:60,orderBy:{field:TAG_COMMIT_DATE,direction:DESC}){totalCount nodes{name compare(headRef:$base){aheadBy behindBy} target{... on Commit{statusCheckRollup{state}}}}}
    defaultBranchRef{target{... on Commit{
      all:history{totalCount}
      ${ranges.map((r, i) => `w${i}:history(since:"${stamp(r.from)}",until:"${stamp(r.to)}"){totalCount}`).join('\n      ')}
      recent:history(first:40){nodes{oid additions deletions changedFilesIfAvailable statusCheckRollup{state}}}
      statusCheckRollup{state contexts(first:50){totalCount nodes{__typename
        ... on CheckRun{name status conclusion detailsUrl startedAt completedAt checkSuite{workflowRun{workflow{name}}}}
        ... on StatusContext{context state targetUrl}}}}
    }}}
  }
}`

interface Rollup { statusCheckRollup?: { state?: string | null } | null }
interface CheckRun {
  __typename: 'CheckRun'; name: string; status: string; conclusion: string | null; detailsUrl?: string | null; startedAt?: string | null; completedAt?: string | null
  checkSuite?: { workflowRun?: { workflow?: { name: string } } | null } | null
}
interface StatusContext { __typename: 'StatusContext'; context: string; state: string; targetUrl?: string | null }
interface ReleaseNode {
  name?: string | null; tagName: string; url: string; isDraft?: boolean; isPrerelease?: boolean; isLatest?: boolean; publishedAt?: string | null; createdAt: string; author?: Login | null
}
/** Beside these, `w0`, `w1` …: the commits of each week. */
interface TipNode {
  all?: { totalCount: number }; recent?: Nodes<Rollup & { oid: string; additions?: number; deletions?: number; changedFilesIfAvailable?: number | null }>
  statusCheckRollup?: { state?: string | null; contexts?: Nodes<CheckRun | StatusContext> } | null
}
interface DetailsNode {
  homepageUrl?: string | null; forkCount?: number; watchers?: { totalCount: number }; repositoryTopics?: Nodes<{ topic: { name: string } }>
  languages?: { totalSize?: number; edges?: { size: number; node: { name: string; color?: string | null } }[] }
  closedIssues?: { totalCount: number }; mergedPulls?: { totalCount: number }; releases?: Nodes<ReleaseNode>
  refs?: Nodes<{ name: string; compare?: { aheadBy: number; behindBy: number } | null; target?: Rollup | null }>
  defaultBranchRef?: { target?: (TipNode & Record<`w${number}`, { totalCount: number } | undefined>) | null } | null
}

const runState = (c: CheckRun): Check['state'] => {
  if (c.status !== 'COMPLETED') return 'running'
  if (c.conclusion === 'SUCCESS') return 'passing'
  return ['NEUTRAL', 'SKIPPED', 'STALE'].includes(c.conclusion ?? '') ? 'skipped' : 'failing'
}

const readCheck = (c: CheckRun | StatusContext): Check => {
  if (c.__typename === 'StatusContext') return { name: c.context, workflow: null, state: checksOf(c.state) ?? 'running', url: c.targetUrl ?? null, seconds: null }
  const state = runState(c)
  const took = c.startedAt && c.completedAt ? Math.round((Date.parse(c.completedAt) - Date.parse(c.startedAt)) / 1000) : 0
  return { name: c.name, workflow: c.checkSuite?.workflowRun?.workflow?.name ?? null, state, url: c.detailsUrl ?? null, seconds: took > 0 && state !== 'skipped' ? took : null }
}

/** Failing first: the order people need them in. */
const URGENCY: Check['state'][] = ['failing', 'running', 'passing', 'skipped']

export async function fetchDetails(snap: Pick<RepoSnapshot, 'repo' | 'defaultBranch'>, client?: GitHub): Promise<RepoDetails> {
  const gh = client ?? await github()
  const { owner, repo: name } = splitRepo(snap.repo)
  const ranges = weekRanges()
  const [data, people, days] = await Promise.all([
    gh.graphql<RepoAnswer<DetailsNode>>(query(ranges), { owner, name, base: snap.defaultBranch ?? 'HEAD' }),
    // Not in GraphQL. GitHub refuses it for some very large repos: then the rest still shows.
    gh.call<RestContributor[]>('GET', `/repos/${owner}/${name}/contributors?per_page=8`).catch(() => null),
    commitDays(gh, snap.repo).catch(() => null),
  ])
  const r = data?.repository
  if (!r) throw new GitHubError('GitHub’s answer was empty.', 502)
  const tip = r.defaultBranchRef?.target
  const size = r.languages?.totalSize || 1
  return {
    at: new Date().toISOString(),
    homepage: /^https?:\/\//i.test(r.homepageUrl ?? '') ? r.homepageUrl! : null,
    topics: nodes(r.repositoryTopics).map(t => t.topic.name),
    forks: r.forkCount ?? 0, watchers: total(r.watchers), closedIssues: total(r.closedIssues), mergedPulls: total(r.mergedPulls),
    languages: (r.languages?.edges ?? []).map(e => ({ name: e.node.name, color: e.node.color ?? null, percent: (e.size / size) * 100 })),
    totalCommits: total(tip?.all), totalBranches: total(r.refs), totalReleases: total(r.releases),
    weeks: tip ? ranges.map((w, i) => ({ from: w.from.toISOString(), to: w.to.toISOString(), commits: total(tip[`w${i}`]) })) : [],
    days,
    checksState: checksOf(tip?.statusCheckRollup?.state),
    checks: nodes(tip?.statusCheckRollup?.contexts).map(readCheck).sort((a, b) => URGENCY.indexOf(a.state) - URGENCY.indexOf(b.state)),
    totalChecks: total(tip?.statusCheckRollup?.contexts),
    commits: Object.fromEntries(nodes(tip?.recent).map(c => [c.oid, { additions: c.additions ?? 0, deletions: c.deletions ?? 0, files: c.changedFilesIfAvailable ?? null, checks: checksOf(c.statusCheckRollup?.state) }])),
    // compare() starts from the branch: what the default branch is ahead by is what this branch is behind by.
    branches: Object.fromEntries(nodes(r.refs).map(b => [b.name, { ahead: b.compare?.behindBy ?? null, behind: b.compare?.aheadBy ?? null, checks: checksOf(b.target?.statusCheckRollup?.state) }])),
    releases: nodes(r.releases).map(x => ({ name: x.name || x.tagName, tag: x.tagName, url: x.url, author: x.author?.login ?? null, at: x.publishedAt ?? x.createdAt, latest: !!x.isLatest, prerelease: !!x.isPrerelease, draft: !!x.isDraft })),
    contributors: (Array.isArray(people) ? people : []).filter(p => p?.login).map(p => ({ login: p.login, url: p.html_url ?? `https://github.com/${p.login}`, avatarUrl: p.avatar_url ?? null, commits: p.contributions })),
  }
}

const inFlight = new Map<string, Promise<void>>()

/** Read the details of a repo and keep them with its snapshot. */
export function refreshDetails(snap: RepoSnapshot, client?: GitHub): Promise<void> {
  const key = `${snap.repo}@${snap.at}`
  const existing = inFlight.get(key)
  if (existing) return existing
  const job = fetchDetails(snap, client).then(async details => { await db.repoCache.update(snap.repo, { details }) }).finally(() => inFlight.delete(key))
  inFlight.set(key, job)
  return job
}
