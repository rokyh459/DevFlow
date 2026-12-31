import { type GitHub } from './client'
import { github } from './token'
import { GitHubError } from './types'
import { nodesOf, type Login, type Nodes, type RepoAnswer } from './wire/graph'
import type { RestCollaborator, RestInvitation, RestSubscription } from './wire/repos'
import type { RestSecrets, RestVariables } from './wire/runs'
import type {
  RestClones, RestCodeAlert, RestDependencyAlert, RestPath, RestProtection, RestReferrer, RestSecretAlert, RestViews,
} from './wire/safety'

/** The parts of a repo that aren't code: security alerts, discussions, who may work in it, its rules, and how many come by. Read when opened, never stored. */

const gh = async (client?: GitHub) => client ?? await github()

/* ── Security alerts ── */

export type AlertKind = 'dependency' | 'code' | 'secret'
export interface Alert {
  kind: AlertKind; number: number; open: boolean; /** critical, high, medium, low, or what GitHub calls it. */ severity: string; title: string
  /** The file, and the package or rule. Never the secret itself. */
  where: string; what: string; fixedIn: string | null; url: string; at: string; closedAs: string | null
}
export interface Alerts { items: Alert[]; /** Kinds that are off or not allowed, with GitHub's reason. */ off: Partial<Record<AlertKind, string>>; more: boolean }

interface RestAlerts { dependency: RestDependencyAlert; code: RestCodeAlert; secret: RestSecretAlert }
const TO: { [K in AlertKind]: { path: string; alert(a: RestAlerts[K]): Alert } } = {
  dependency: { path: 'dependabot/alerts', alert: a => ({
    kind: 'dependency', number: a.number, open: a.state === 'open', severity: a.security_advisory?.severity ?? 'unknown', title: a.security_advisory?.summary ?? 'A vulnerable dependency',
    where: a.dependency?.manifest_path ?? '', what: `${a.dependency?.package?.name ?? ''} ${a.security_vulnerability?.vulnerable_version_range ?? ''}`.trim(), fixedIn: a.security_vulnerability?.first_patched_version?.identifier ?? null,
    url: a.html_url, at: a.created_at, closedAs: a.state === 'open' ? null : a.dismissed_reason ?? a.state }) },
  code: { path: 'code-scanning/alerts', alert: a => ({
    kind: 'code', number: a.number, open: a.state === 'open', severity: a.rule?.security_severity_level ?? a.rule?.severity ?? 'unknown', title: a.most_recent_instance?.message?.text || a.rule?.description || a.rule?.id || 'A problem in the code',
    where: [a.most_recent_instance?.location?.path, a.most_recent_instance?.location?.start_line].filter(Boolean).join(':'), what: a.rule?.id ?? '', fixedIn: null, url: a.html_url, at: a.created_at, closedAs: a.state === 'open' ? null : a.dismissed_reason ?? a.state }) },
  secret: { path: 'secret-scanning/alerts', alert: a => ({
    kind: 'secret', number: a.number, open: a.state === 'open', severity: 'critical', title: `${a.secret_type_display_name ?? a.secret_type} in the repo`,
    where: a.first_location_detected?.path ?? '', what: a.secret_type ?? '', fixedIn: null, url: a.html_url, at: a.created_at, closedAs: a.state === 'open' ? null : a.resolution ?? 'resolved' }) },
}
const RANK = ['critical', 'high', 'error', 'medium', 'warning', 'moderate', 'low', 'note']
const rank = (s: string) => { const i = RANK.indexOf(s); return i < 0 ? RANK.length : i }

const alertsOf = async <K extends AlertKind>(g: GitHub, repo: string, kind: K): Promise<Alert[]> =>
  ((await g.call<RestAlerts[K][]>('GET', `/repos/${repo}/${TO[kind].path}?per_page=100`)) ?? []).map(a => TO[kind].alert(a))

/** Every kind of alert GitHub has for a repo, open ones first, the worst on top. A kind that is off is named instead of failing the rest. */
export async function alerts(repo: string, client?: GitHub): Promise<Alerts> {
  const g = await gh(client), off: Alerts['off'] = {}
  let more = false
  const lists = await Promise.all((Object.keys(TO) as AlertKind[]).map(async kind => {
    try {
      const l = await alertsOf(g, repo, kind)
      more ||= l.length === 100
      return l
    } catch (e) {
      // 403 and 404 mean it is off, or not part of the plan. Anything else is a real failure.
      if (!(e instanceof GitHubError) || ![403, 404, 422].includes(e.status) || /hourly limit/.test(e.message)) throw e
      off[kind] = e.message
      return []
    }
  }))
  return { items: lists.flat().sort((a, b) => Number(b.open) - Number(a.open) || rank(a.severity) - rank(b.severity) || b.at.localeCompare(a.at)), off, more }
}
export const alertPath = (kind: AlertKind) => TO[kind].path

/* ── Discussions ── */

export interface Discussion { number: number; title: string; category: string; answerable: boolean; answered: boolean; closed: boolean; author: string | null; comments: number; votes: number; url: string; updatedAt: string }
export interface DiscussionComment { id: string; author: string | null; body: string; at: string; answer: boolean; canAnswer: boolean; replies: { id: string; author: string | null; body: string; at: string }[] }
export interface DiscussionDetail extends Discussion { id: string; body: string; at: string; thread: DiscussionComment[] }
export interface Discussions { on: boolean; items: Discussion[]; more: boolean; next: string | null; categories: { id: string; name: string; about: string; answerable: boolean }[]; repoId: string }

const ROW = 'number title closed isAnswered upvoteCount url updatedAt category{name isAnswerable} author{login} comments{totalCount}'
const LIST = `query($owner:String!,$name:String!,$after:String){repository(owner:$owner,name:$name){id hasDiscussionsEnabled
  discussionCategories(first:25){nodes{id name description isAnswerable}}
  discussions(first:30,after:$after,orderBy:{field:UPDATED_AT,direction:DESC}){pageInfo{hasNextPage endCursor} nodes{${ROW}}}}}`
const ONE = `query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){discussion(number:$number){id body createdAt ${ROW}
  thread:comments(first:100){nodes{id body createdAt isAnswer viewerCanMarkAsAnswer author{login} replies(first:50){nodes{id body createdAt author{login}}}}}}}}`
interface CommentNode { id: string; body: string; createdAt: string; author?: Login | null }
interface DiscussionNode {
  id: string; number: number; title: string; body?: string; createdAt: string; closed?: boolean; isAnswered?: boolean | null; upvoteCount?: number; url: string; updatedAt: string
  category?: { name: string; isAnswerable?: boolean } | null; author?: Login | null; comments?: { totalCount: number }
  /** Only when one discussion is read. */
  thread?: Nodes<CommentNode & { isAnswer?: boolean; viewerCanMarkAsAnswer?: boolean; replies?: Nodes<CommentNode> }>
}
interface DiscussionsNode {
  id: string; hasDiscussionsEnabled?: boolean; discussions?: Nodes<DiscussionNode>
  discussionCategories?: Nodes<{ id: string; name: string; description?: string | null; isAnswerable?: boolean }>
}
const toDiscussion = (d: DiscussionNode): Discussion => ({
  number: d.number, title: d.title, category: d.category?.name ?? '', answerable: !!d.category?.isAnswerable, answered: !!d.isAnswered, closed: !!d.closed, author: d.author?.login ?? null,
  comments: d.comments?.totalCount ?? 0, votes: d.upvoteCount ?? 0, url: d.url, updatedAt: d.updatedAt,
})
const named = (repo: string) => { const [owner, name] = repo.split('/'); return { owner, name } }

export async function discussions(repo: string, after: string | null = null, client?: GitHub): Promise<Discussions> {
  const r = (await (await gh(client)).graphql<{ repository: DiscussionsNode }>(LIST, { ...named(repo), after })).repository, d = r.discussions
  return {
    on: !!r.hasDiscussionsEnabled, repoId: r.id, items: nodesOf(d).map(toDiscussion), more: !!d?.pageInfo?.hasNextPage, next: d?.pageInfo?.endCursor ?? null,
    categories: nodesOf(r.discussionCategories).map(c => ({ id: c.id, name: c.name, about: c.description ?? '', answerable: !!c.isAnswerable })),
  }
}
export async function discussion(repo: string, number: number, client?: GitHub): Promise<DiscussionDetail> {
  const d = (await (await gh(client)).graphql<RepoAnswer<{ discussion?: DiscussionNode | null }>>(ONE, { ...named(repo), number })).repository?.discussion
  if (!d) throw new GitHubError(`There is no discussion #${number}.`, 404)
  return {
    ...toDiscussion(d), id: d.id, body: d.body ?? '', at: d.createdAt,
    thread: nodesOf(d.thread).map((c): DiscussionComment => ({
      id: c.id, author: c.author?.login ?? null, body: c.body, at: c.createdAt, answer: !!c.isAnswer, canAnswer: !!c.viewerCanMarkAsAnswer,
      replies: nodesOf(c.replies).map(r => ({ id: r.id, author: r.author?.login ?? null, body: r.body, at: r.createdAt })),
    })),
  }
}

/* ── Who may work in it ── */

export const ACCESS = ['pull', 'triage', 'push', 'maintain', 'admin'] as const
export type Access = typeof ACCESS[number]
export const ACCESS_NAMES: Record<string, string> = { pull: 'Read', triage: 'Triage', push: 'Write', maintain: 'Maintain', admin: 'Admin' }
/** GitHub says "write" where it takes "push". */
const toAccess = (role: string) => ({ read: 'pull', write: 'push' }[role] ?? role)
export interface Collaborator { login: string; avatar: string | null; access: string; /** Asked, but hasn't said yes yet: the invitation's id. */ invitation: number | null }
export async function collaborators(repo: string, client?: GitHub): Promise<Collaborator[]> {
  const g = await gh(client)
  const [people, asked] = await Promise.all([
    g.call<RestCollaborator[]>('GET', `/repos/${repo}/collaborators?per_page=100`), g.call<RestInvitation[]>('GET', `/repos/${repo}/invitations?per_page=100`).catch(() => []),
  ])
  return [
    ...(people ?? []).map((p): Collaborator => ({ login: p.login, avatar: p.avatar_url ?? null, access: toAccess(p.role_name ?? 'pull'), invitation: null })),
    ...(asked ?? []).flatMap(({ invitee, permissions, id }) => (invitee ? [{
      login: invitee.login, avatar: invitee.avatar_url ?? null, access: toAccess(permissions ?? 'pull'), invitation: id }] : [])),
  ]
}

/* ── Branch protection ── */

export interface Protection {
  on: boolean; /** How many must approve a pull request; null: none needed. */ reviews: number | null; staleReviews: boolean; checks: string[]; upToDate: boolean
  conversations: boolean; linear: boolean; admins: boolean; forcePush: boolean; deletion: boolean
}
export const UNPROTECTED: Protection = { on: false, reviews: null, staleReviews: false, checks: [], upToDate: false, conversations: false, linear: false, admins: false, forcePush: true, deletion: true }
export const protectionPath = (repo: string, branch: string) => `/repos/${repo}/branches/${encodeURIComponent(branch)}/protection`
export async function rawProtection(repo: string, branch: string, client?: GitHub): Promise<RestProtection | null> {
  try { return await (await gh(client)).call<RestProtection>('GET', protectionPath(repo, branch)) } catch (e) {
    // Not protected is a 404 too; a branch that isn't there says something else.
    if (e instanceof GitHubError && e.status === 404) return null
    throw e
  }
}
export async function protection(repo: string, branch: string, client?: GitHub): Promise<Protection> {
  const p = await rawProtection(repo, branch, client)
  if (!p) return UNPROTECTED
  const rv = p.required_pull_request_reviews, ck = p.required_status_checks
  return {
    on: true, reviews: rv ? rv.required_approving_review_count ?? 0 : null, staleReviews: !!rv?.dismiss_stale_reviews, checks: ck?.contexts ?? [], upToDate: !!ck?.strict,
    conversations: !!p.required_conversation_resolution?.enabled, linear: !!p.required_linear_history?.enabled, admins: !!p.enforce_admins?.enabled, forcePush: !!p.allow_force_pushes?.enabled, deletion: !!p.allow_deletions?.enabled,
  }
}

/* ── What workflows are given ── */

export interface Variable { name: string; value: string; updatedAt: string }
/** Variables with their values, and only the names of secrets: GitHub never gives those back. */
export async function variables(repo: string, client?: GitHub): Promise<{ variables: Variable[]; secrets: { name: string; updatedAt: string }[] }> {
  const g = await gh(client)
  const [v, s] = await Promise.all([g.call<RestVariables>('GET', `/repos/${repo}/actions/variables?per_page=30`), g.call<RestSecrets>('GET', `/repos/${repo}/actions/secrets?per_page=100`)])
  return {
    variables: (v?.variables ?? []).map(x => ({ name: x.name, value: x.value, updatedAt: x.updated_at })),
    secrets: (s?.secrets ?? []).map(x => ({ name: x.name, updatedAt: x.updated_at })),
  }
}

/* ── Visitors, and how the person follows the repo ── */

export interface Traffic { views: number; visitors: number; clones: number; cloners: number; days: { at: string; views: number; clones: number }[]; from: { name: string; views: number }[]; pages: { path: string; views: number }[] }
/** The last 14 days, which is all GitHub keeps. Only for people who can push. */
export async function traffic(repo: string, client?: GitHub): Promise<Traffic> {
  const g = await gh(client), at = `/repos/${repo}/traffic`
  const [v, c, from, pages] = await Promise.all([
    g.call<RestViews>('GET', `${at}/views`), g.call<RestClones>('GET', `${at}/clones`),
    g.call<RestReferrer[]>('GET', `${at}/popular/referrers`), g.call<RestPath[]>('GET', `${at}/popular/paths`),
  ])
  const clones = new Map((c?.clones ?? []).map(d => [d.timestamp, d.count])), views = new Map((v?.views ?? []).map(d => [d.timestamp, d.count]))
  return {
    views: v?.count ?? 0, visitors: v?.uniques ?? 0, clones: c?.count ?? 0, cloners: c?.uniques ?? 0,
    days: [...new Set([...views.keys(), ...clones.keys()])].sort().map(d => ({ at: d, views: views.get(d) ?? 0, clones: clones.get(d) ?? 0 })),
    from: (from ?? []).map(r => ({ name: r.referrer, views: r.count })), pages: (pages ?? []).map(p => ({ path: p.path, views: p.count })),
  }
}

export interface Standing { starred: boolean; watching: 'all' | 'ignore' | 'default' }
export async function standing(repo: string, client?: GitHub): Promise<Standing> {
  const g = await gh(client)
  const [star, sub] = await Promise.all([
    g.call('GET', `/user/starred/${repo}`).then(() => true, e => { if ((e as GitHubError).status === 404) return false; throw e }),
    g.call<RestSubscription>('GET', `/repos/${repo}/subscription`, undefined, [404]),
  ])
  return { starred: star, watching: sub?.ignored ? 'ignore' : sub?.subscribed ? 'all' : 'default' }
}
