import { db } from '../database/db'
import type { TaskLink } from '../model/schemas'
import { type GitHub } from './client'
import { github } from './token'
import { splitRepo } from './types'
import type { RepoDetails } from './details'
import { nodesOf as nodes, type GitAuthor, type Login, type Nodes } from './wire/graph'

/** What DevFlow knows about a connected repo: one GraphQL answer, kept on this device only. */

export type Checks = 'passing' | 'failing' | 'running' | null
export interface Commit {
  sha: string; message: string; url: string; author: string | null; date: string
  /** The author's GitHub account; null when the commit's email belongs to none. Missing in older snapshots. */
  login?: string | null
  /** The commits it was made on (two or more for a merge). Only in lists read from REST. */
  parents?: string[]
}
export interface Branch { name: string; sha: string; date: string; message: string }
export interface Issue {
  number: number; title: string; body: string; url: string; state: 'open' | 'closed'; reason: 'completed' | 'not_planned' | null
  author: string | null; assignees: string[]; labels: { name: string; color: string }[]; comments: number
  createdAt: string; updatedAt: string; closedAt: string | null
}
export interface Pull {
  number: number; title: string; body: string; url: string; state: 'open' | 'merged' | 'closed'; draft: boolean
  author: string | null; head: string; headSha: string; base: string; additions: number; deletions: number; files: number
  review: 'approved' | 'changes' | 'required' | null; mergeable: boolean | null; checks: Checks; reviewers: string[]
  createdAt: string; updatedAt: string; mergedAt: string | null; closedAt: string | null
  /** Missing in older snapshots. */
  labels?: { name: string; color: string }[]; comments?: number
}
export interface RepoSnapshot {
  repo: string
  at: string
  viewer: string
  canPush: boolean
  description: string | null
  url: string
  private: boolean
  archived: boolean
  stars: number
  language: { name: string; color: string | null } | null
  license: string | null
  pushedAt: string | null
  defaultBranch: string | null
  readme: string | null
  openIssues: number
  openPulls: number
  commits: Commit[]
  branches: Branch[]
  issues: Issue[]
  pulls: Pull[]
  error?: string | null
  /** Read when the GitHub tab is opened (details.ts). */
  details?: RepoDetails | null
}

const QUERY = `query($owner:String!,$name:String!){
  viewer{login}
  repository(owner:$owner,name:$name){
    nameWithOwner description url isPrivate isArchived viewerPermission stargazerCount pushedAt
    primaryLanguage{name color} licenseInfo{spdxId}
    defaultBranchRef{name target{... on Commit{history(first:40){nodes{oid message url committedDate author{name user{login}}}}}}}
    refs(refPrefix:"refs/heads/",first:60,orderBy:{field:TAG_COMMIT_DATE,direction:DESC}){nodes{name target{oid ... on Commit{committedDate messageHeadline}}}}
    openIssues:issues(states:OPEN){totalCount}
    openPulls:pullRequests(states:OPEN){totalCount}
    issues(first:60,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{number title body url state stateReason createdAt updatedAt closedAt author{login} assignees(first:10){nodes{login}} labels(first:10){nodes{name color}} comments{totalCount}}}
    pullRequests(first:40,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{number title body url state isDraft createdAt updatedAt mergedAt closedAt author{login} headRefName headRefOid baseRefName additions deletions changedFiles reviewDecision mergeable reviewRequests(first:10){nodes{requestedReviewer{... on User{login}}}} labels(first:10){nodes{name color}} comments{totalCount} commits(last:1){nodes{commit{statusCheckRollup{state}}}}}}
    readme:object(expression:"HEAD:README.md"){... on Blob{text}}
  }
}`

interface Rollup { statusCheckRollup?: { state?: string | null } | null }
interface Written { number: number; title: string; body?: string | null; url: string; author?: Login | null; labels?: Nodes<{ name: string; color: string }>; createdAt: string; updatedAt: string; closedAt: string | null }
interface IssueNode extends Written { state: string; stateReason?: string | null; assignees?: Nodes<Login>; comments: { totalCount: number } }
interface PullNode extends Written {
  state: string; isDraft: boolean; mergedAt: string | null; headRefName: string; headRefOid: string; baseRefName: string; additions: number; deletions: number; changedFiles: number
  reviewDecision?: string | null; mergeable?: string; reviewRequests?: Nodes<{ requestedReviewer?: Partial<Login> | null }>; comments?: { totalCount: number }; commits?: Nodes<{ commit?: Rollup }>
}
interface RepoNode {
  nameWithOwner: string; description: string | null; url: string; isPrivate: boolean; isArchived: boolean; viewerPermission: string; stargazerCount: number; pushedAt: string | null
  primaryLanguage: RepoSnapshot['language']; licenseInfo?: { spdxId?: string | null } | null; readme?: { text?: string | null } | null
  defaultBranchRef?: { name: string; target?: { history?: Nodes<{ oid: string; message: string; url: string; committedDate: string; author?: GitAuthor | null }> } } | null
  refs?: Nodes<{ name: string; target: { oid: string; committedDate?: string; messageHeadline?: string } }>
  openIssues: { totalCount: number }; openPulls: { totalCount: number }; issues?: Nodes<IssueNode>; pullRequests?: Nodes<PullNode>
}
const REVIEWS: Record<string, Pull['review']> = { APPROVED: 'approved', CHANGES_REQUESTED: 'changes', REVIEW_REQUIRED: 'required' }

export const checksOf = (state?: string | null): Checks => {
  if (!state) return null
  if (state === 'SUCCESS') return 'passing'
  return state === 'FAILURE' || state === 'ERROR' ? 'failing' : 'running'
}

export async function fetchSnapshot(repo: string, client?: GitHub): Promise<RepoSnapshot> {
  const gh = client ?? await github()
  const { owner, repo: name } = splitRepo(repo)
  const data = await gh.graphql<{ viewer: Login; repository: RepoNode }>(QUERY, { owner, name })
  const r = data.repository
  return {
    repo: r.nameWithOwner, at: new Date().toISOString(), viewer: data.viewer.login, canPush: ['ADMIN', 'MAINTAIN', 'WRITE'].includes(r.viewerPermission),
    description: r.description, url: r.url, private: r.isPrivate, archived: r.isArchived, stars: r.stargazerCount, pushedAt: r.pushedAt,
    language: r.primaryLanguage, license: r.licenseInfo?.spdxId ?? null, defaultBranch: r.defaultBranchRef?.name ?? null, readme: r.readme?.text ?? null,
    openIssues: r.openIssues.totalCount, openPulls: r.openPulls.totalCount,
    commits: nodes(r.defaultBranchRef?.target?.history).map(c => ({ sha: c.oid, message: c.message, url: c.url, date: c.committedDate, author: c.author?.user?.login ?? c.author?.name ?? null, login: c.author?.user?.login ?? null })),
    branches: nodes(r.refs).map(b => ({ name: b.name, sha: b.target.oid, date: b.target.committedDate ?? '', message: b.target.messageHeadline ?? '' })),
    issues: nodes(r.issues).map(i => ({
      number: i.number, title: i.title, body: i.body ?? '', url: i.url, state: i.state === 'OPEN' ? 'open' : 'closed',
      reason: i.stateReason === 'NOT_PLANNED' || i.stateReason === 'DUPLICATE' ? 'not_planned' : i.state === 'CLOSED' ? 'completed' : null,
      author: i.author?.login ?? null, assignees: nodes(i.assignees).map(a => a.login), labels: nodes(i.labels), comments: i.comments.totalCount,
      createdAt: i.createdAt, updatedAt: i.updatedAt, closedAt: i.closedAt,
    })),
    pulls: nodes(r.pullRequests).map(p => ({
      number: p.number, title: p.title, body: p.body ?? '', url: p.url, state: p.state.toLowerCase() as Pull['state'], draft: p.isDraft, author: p.author?.login ?? null,
      head: p.headRefName, headSha: p.headRefOid, base: p.baseRefName, additions: p.additions, deletions: p.deletions, files: p.changedFiles,
      review: REVIEWS[p.reviewDecision ?? ''] ?? null,
      mergeable: p.mergeable === 'MERGEABLE' ? true : p.mergeable === 'CONFLICTING' ? false : null,
      checks: checksOf(nodes(p.commits)[0]?.commit?.statusCheckRollup?.state),
      reviewers: nodes(p.reviewRequests).map(x => x.requestedReviewer?.login).filter(l => !!l) as string[],
      labels: nodes(p.labels), comments: p.comments?.totalCount ?? 0, createdAt: p.createdAt, updatedAt: p.updatedAt, mergedAt: p.mergedAt, closedAt: p.closedAt,
    })),
    error: null,
  }
}

export { cachedSnapshot } from './cached'

export const linkUrl = (l: TaskLink) =>
  `https://github.com/${l.repo}/${l.kind === 'issue' ? `issues/${l.ref}` : l.kind === 'pr' ? `pull/${l.ref}` : l.kind === 'commit' ? `commit/${l.ref}` : `tree/${l.ref}`}`

/** What a github.com address points at. */
export function parseGitHubUrl(url: string): { repo: string; kind: 'repo' | 'issue' | 'pr' | 'commit' | 'branch'; ref: string | null } | null {
  let u: URL
  try { u = new URL(url) } catch { return null }
  if (u.hostname !== 'github.com') return null
  const [owner, name, section, ref, ...rest] = u.pathname.split('/').filter(Boolean)
  const notOwners = ['settings', 'orgs', 'notifications', 'marketplace', 'explore', 'topics', 'search', 'login', 'sponsors', 'features', 'issues', 'pulls', 'new', 'trending', 'collections', 'users', 'about', 'apps']
  if (!owner || !name || notOwners.includes(owner)) return null
  const repo = `${owner}/${name}`
  if (section === 'issues' && /^\d+$/.test(ref ?? '')) return { repo, kind: 'issue', ref }
  if (section === 'pull' && /^\d+$/.test(ref ?? '')) return { repo, kind: 'pr', ref }
  if (section === 'commit' && ref) return { repo, kind: 'commit', ref }
  if (section === 'tree' && ref) return { repo, kind: 'branch', ref: decodeURIComponent([ref, ...rest].join('/')) }
  return { repo, kind: 'repo', ref: null }
}
