import type { GitHub } from '../client'
import { nodesOf, type Nodes, type RepoAnswer } from '../wire/graph'
import type { RestUser } from '../wire/repos'
import type { RestComment, RestIssue, RestLabel, RestMilestone, RestReactions, RestReview, RestReviewComment } from '../wire/work'
import { gh } from './cache'

/* ── Reviews ── */

export interface ReviewComment {
  id: number; path: string; line: number | null; startLine: number | null; side: 'LEFT' | 'RIGHT'; body: string
  author: string | null; at: string; replyTo: number | null; url: string
}
export interface ReviewThread { id: string; resolved: boolean; outdated: boolean; path: string; line: number | null; commentIds: number[] }
export interface Review { id: number; author: string | null; state: 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED' | 'DISMISSED' | 'PENDING'; body: string; at: string }

export async function reviewComments(repo: string, number: number, client?: GitHub): Promise<ReviewComment[]> {
  const r = await (await gh(client)).page<RestReviewComment>(`/repos/${repo}/pulls/${number}/comments`, 1, 100)
  return r.items.map(c => ({
    id: c.id, path: c.path, line: c.line ?? c.original_line ?? null, startLine: c.start_line ?? null, side: c.side ?? 'RIGHT', body: c.body ?? '',
    author: c.user?.login ?? null, at: c.created_at, replyTo: c.in_reply_to_id ?? null, url: c.html_url,
  }))
}
const THREADS = `query($owner:String!,$name:String!,$n:Int!){repository(owner:$owner,name:$name){pullRequest(number:$n){
  reviewThreads(first:100){nodes{id isResolved isOutdated path line comments(first:100){nodes{databaseId}}}}}}}`
interface ThreadNode { id: string; isResolved?: boolean; isOutdated?: boolean; path: string; line?: number | null; comments?: Nodes<{ databaseId: number }> }
export async function reviewThreads(repo: string, number: number, client?: GitHub): Promise<ReviewThread[]> {
  const [owner, name] = repo.split('/')
  const d = await (await gh(client)).graphql<RepoAnswer<{ pullRequest?: { reviewThreads?: Nodes<ThreadNode> } | null }>>(THREADS, { owner, name, n: number })
  return nodesOf(d?.repository?.pullRequest?.reviewThreads).map(t => ({
    id: t.id, resolved: !!t.isResolved, outdated: !!t.isOutdated, path: t.path, line: t.line ?? null, commentIds: nodesOf(t.comments).map(c => c.databaseId),
  }))
}
export async function reviews(repo: string, number: number, client?: GitHub): Promise<Review[]> {
  const r = await (await gh(client)).page<RestReview>(`/repos/${repo}/pulls/${number}/reviews`, 1, 100)
  return r.items.map(x => ({ id: x.id, author: x.user?.login ?? null, state: x.state, body: x.body ?? '', at: x.submitted_at ?? '' }))
}

/* ── Issues: comments, labels, milestones, people, links ── */

export interface IssueComment { id: number; author: string | null; body: string; at: string; edited: boolean; reactions: Record<string, number> }
const REACTIONS = ['+1', '-1', 'laugh', 'hooray', 'confused', 'heart', 'rocket', 'eyes'] as const
export type Reaction = typeof REACTIONS[number]
const reactionsOf = (r?: RestReactions): Record<string, number> => Object.fromEntries(REACTIONS.filter(k => r?.[k]).map(k => [k, Number(r![k])]))
export async function issueComments(repo: string, number: number, client?: GitHub): Promise<IssueComment[]> {
  const r = await (await gh(client)).page<RestComment>(`/repos/${repo}/issues/${number}/comments`, 1, 100)
  return r.items.map(c => ({ id: c.id, author: c.user?.login ?? null, body: c.body ?? '', at: c.created_at, edited: c.updated_at !== c.created_at, reactions: reactionsOf(c.reactions) }))
}
export interface IssueExtra { locked: boolean; reactions: Record<string, number>; milestone: { number: number; title: string } | null; node: string }
export async function issueExtra(repo: string, number: number, client?: GitHub): Promise<IssueExtra> {
  const i = (await (await gh(client)).call<RestIssue>('GET', `/repos/${repo}/issues/${number}`))!
  return { locked: !!i.locked, reactions: reactionsOf(i.reactions), milestone: i.milestone ? { number: i.milestone.number, title: i.milestone.title } : null, node: i.node_id }
}

export interface Label { name: string; color: string; description: string }
export async function labels(repo: string, client?: GitHub): Promise<Label[]> {
  const g = await gh(client)
  const out: Label[] = []
  for (let page = 1; page <= 5; page++) {
    const r = await g.page<RestLabel>(`/repos/${repo}/labels`, page, 100)
    out.push(...r.items.map(l => ({ name: l.name, color: l.color, description: l.description ?? '' })))
    if (!r.more) break
  }
  return out
}

export interface GhMilestone { number: number; title: string; description: string; state: 'open' | 'closed'; due: string | null; open: number; closed: number; url: string }
export async function milestones(repo: string, client?: GitHub): Promise<GhMilestone[]> {
  const r = await (await gh(client)).page<RestMilestone>(`/repos/${repo}/milestones?state=all&sort=due_on`, 1, 100)
  return r.items.map(m => ({ number: m.number, title: m.title, description: m.description ?? '', state: m.state, due: m.due_on, open: m.open_issues, closed: m.closed_issues, url: m.html_url }))
}

/** Who can be assigned or asked to review: the repo's collaborators (needs push access to list), else nobody known. */
export async function people(repo: string, client?: GitHub): Promise<string[]> {
  const r = await (await gh(client)).call<RestUser[]>('GET', `/repos/${repo}/assignees?per_page=100`, undefined, [403, 404])
  return (r ?? []).map(u => u.login)
}

const LINKS = `query($owner:String!,$name:String!,$n:Int!){repository(owner:$owner,name:$name){issue(number:$n){
  isPinned
  timelineItems(first:50,itemTypes:[CROSS_REFERENCED_EVENT,CONNECTED_EVENT,REFERENCED_EVENT]){nodes{__typename
    ... on CrossReferencedEvent{willCloseTarget source{__typename ... on PullRequest{number title state url repository{nameWithOwner}} ... on Issue{number title state url repository{nameWithOwner}}}}
    ... on ConnectedEvent{subject{__typename ... on PullRequest{number title state url repository{nameWithOwner}}}}}}
  subIssues(first:50){nodes{number title state url}}
  parent{number title url}
}}}`
interface LinkedNode { __typename?: string; number: number; title: string; state: string; url: string; repository?: { nameWithOwner: string } }
interface LinkEvent { __typename: string; willCloseTarget?: boolean; source?: LinkedNode; subject?: LinkedNode }
interface IssueNode { isPinned?: boolean; timelineItems?: Nodes<LinkEvent>; subIssues?: Nodes<LinkedNode>; parent?: IssueLinks['parent'] }
export interface IssueLinks {
  pinned: boolean
  links: { kind: 'pr' | 'issue'; number: number; title: string; state: string; url: string; repo: string; closes: boolean }[]
  subIssues: { number: number; title: string; state: string; url: string }[]
  parent: { number: number; title: string; url: string } | null
}
export async function issueLinks(repo: string, number: number, client?: GitHub): Promise<IssueLinks> {
  const [owner, name] = repo.split('/')
  const d = await (await gh(client)).graphql<RepoAnswer<{ issue?: IssueNode | null }>>(LINKS, { owner, name, n: number }).catch(() => null)
  const i = d?.repository?.issue
  const seen = new Set<string>()
  const links: IssueLinks['links'] = []
  for (const n of nodesOf(i?.timelineItems)) {
    const src = n.source ?? n.subject
    if (!src?.number) continue
    const key = `${src.repository?.nameWithOwner}#${src.number}`
    if (seen.has(key)) continue
    seen.add(key)
    links.push({ kind: src.__typename === 'PullRequest' ? 'pr' : 'issue', number: src.number, title: src.title, state: String(src.state).toLowerCase(), url: src.url, repo: src.repository?.nameWithOwner ?? repo, closes: !!n.willCloseTarget || n.__typename === 'ConnectedEvent' })
  }
  return { pinned: !!i?.isPinned, links, subIssues: nodesOf(i?.subIssues).map(s => ({ number: s.number, title: s.title, state: String(s.state).toLowerCase(), url: s.url })), parent: i?.parent ?? null }
}
