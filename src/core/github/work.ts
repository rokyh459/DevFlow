import { github, type GitHub } from './client'

/** What waits for the person across every repo: notifications, issues and pull requests, search, and the boards they plan on. Never stored. */

const gh = async (client?: GitHub) => client ?? await github()

/* ── Notifications ── */

export interface Notification {
  id: string; repo: string; title: string; type: string; number: number | null; url: string
  reason: string; unread: boolean; at: string
}
/** What each reason GitHub gives means for the person. */
export const REASONS: Record<string, string> = {
  review_requested: 'Your review is asked for', mention: 'You were mentioned', team_mention: 'Your team was mentioned', assign: 'Assigned to you', author: 'You opened it', comment: 'You commented',
  subscribed: 'You watch this repo', state_change: 'You changed its state', ci_activity: 'A workflow run finished', security_alert: 'Security alert', approval_requested: 'A deployment waits for you', manual: 'You subscribed',
  invitation: 'You accepted an invitation', security_advisory_credit: 'Credited in an advisory', member_feature_requested: 'A feature was asked for',
}
/** The API names the thing by its API address; people need the page. */
const pageOf = (repo: string, type: string, api: string | null) => {
  const last = api?.split('/').pop() ?? '', at = `https://github.com/${repo}`
  if (type === 'Issue' && last) return `${at}/issues/${last}`
  if (type === 'PullRequest' && last) return `${at}/pull/${last}`
  if (type === 'Commit' && last) return `${at}/commit/${last}`
  return at + ({ Release: '/releases', Discussion: '/discussions', CheckSuite: '/actions', WorkflowRun: '/actions', RepositoryVulnerabilityAlert: '/security/dependabot', RepositoryDependabotAlertsThread: '/security/dependabot' }[type] ?? '')
}
export const toNotification = (n: any): Notification => {
  const repo = n.repository.full_name, type = n.subject.type, last = n.subject.url?.split('/').pop()
  return {
    id: n.id, repo, title: n.subject.title, type, number: (type === 'Issue' || type === 'PullRequest') && /^\d+$/.test(last ?? '') ? Number(last) : null,
    url: pageOf(repo, type, n.subject.url ?? null), reason: n.reason, unread: !!n.unread, at: n.updated_at,
  }
}
export async function notifications(page = 1, all = false, client?: GitHub) {
  const r = await (await gh(client)).page(`/notifications${all ? '?all=true' : ''}`, page, 50)
  return { items: r.items.map(toNotification), more: r.more }
}

/* ── Issues and pull requests of every repo ── */

export interface WorkItem {
  repo: string; number: number; title: string; pull: boolean; state: 'open' | 'closed' | 'merged'; draft: boolean
  author: string | null; labels: { name: string; color: string }[]; comments: number; url: string; updatedAt: string
}
const toWork = (i: any): WorkItem => ({
  repo: i.repository_url.split('/').slice(-2).join('/'), number: i.number, title: i.title, pull: !!i.pull_request, state: i.pull_request?.merged_at ? 'merged' : i.state, draft: !!i.draft,
  author: i.user?.login ?? null, labels: (i.labels ?? []).map((l: any) => ({ name: l.name, color: l.color })), comments: i.comments ?? 0, url: i.html_url, updatedAt: i.updated_at,
})
export const ROLES = { created: 'author:@me', assigned: 'assignee:@me', review: 'review-requested:@me', mentioned: 'mentions:@me' } as const
export type Role = keyof typeof ROLES
/** The person's own part in issues or pull requests, wherever they are. */
export const mine = (kind: 'issue' | 'pr', role: Role, state: 'open' | 'closed', page = 1, client?: GitHub) =>
  search('issues', `is:${kind} is:${state} archived:false ${ROLES[role]} sort:updated-desc`, page, client) as Promise<Found<WorkItem>>

/* ── Search ── */

export interface FoundRepo { repo: string; about: string; language: string | null; stars: number; private: boolean; archived: boolean; url: string; updatedAt: string }
export interface FoundCode { repo: string; path: string; url: string; /** The lines around what was found. */ lines: string[] }
export interface FoundUser { login: string; avatar: string | null; org: boolean; url: string }
export interface Found<T> { total: number; items: T[]; more: boolean }
export const SEARCHES = ['repos', 'issues', 'code', 'users'] as const
export type SearchKind = typeof SEARCHES[number]
export interface SearchItems { repos: FoundRepo; issues: WorkItem; code: FoundCode; users: FoundUser }
const FOUND = 30

/** GitHub's own search, with its qualifiers (repo:, language:, is:open …). It gives at most 1,000 results. */
export async function search<K extends SearchKind>(kind: K, q: string, page = 1, client?: GitHub): Promise<Found<SearchItems[K]>> {
  const g = await gh(client)
  const path = `/search/${kind === 'repos' ? 'repositories' : kind}?q=${encodeURIComponent(q)}${kind === 'issues' ? '&advanced_search=true' : ''}&per_page=${FOUND}&page=${page}`
  // Code comes with the lines that matched only in this media type.
  const r = kind === 'code' ? await (await g.fetchAs(path, 'application/vnd.github.text-match+json'))?.json() : await g.call('GET', path)
  const to: Record<SearchKind, (x: any) => unknown> = {
    issues: toWork,
    repos: (x): FoundRepo => ({ repo: x.full_name, about: x.description ?? '', language: x.language ?? null, stars: x.stargazers_count ?? 0, private: !!x.private, archived: !!x.archived, url: x.html_url, updatedAt: x.pushed_at ?? x.updated_at ?? '' }),
    code: (x): FoundCode => ({ repo: x.repository.full_name, path: x.path, url: x.html_url, lines: (x.text_matches ?? []).slice(0, 2).map((m: any) => String(m.fragment).trim().slice(0, 400)) }),
    users: (x): FoundUser => ({ login: x.login, avatar: x.avatar_url ?? null, org: x.type === 'Organization', url: x.html_url }),
  }
  const total = r?.total_count ?? 0
  return { total, items: (r?.items ?? []).map(to[kind]) as SearchItems[K][], more: page * FOUND < Math.min(total, 1000) }
}

/* ── Boards (GitHub Projects) ── */

export interface BoardField { id: string; name: string; type: 'choice' | 'text' | 'number' | 'date' | 'iteration'; options: { id: string; name: string; color: string }[] }
export interface BoardItem {
  id: string; kind: 'issue' | 'pr' | 'draft' | 'hidden'; title: string; repo: string | null; number: number | null; state: string | null; url: string | null
  assignees: string[]; /** By the field's name. */ values: Record<string, string>
}
export interface BoardView { id: string; title: string; about: string; url: string; closed: boolean; canEdit: boolean; fields: BoardField[]; items: BoardItem[]; total: number }

const BOARD = `query($id:ID!,$after:String){node(id:$id){... on ProjectV2{id title shortDescription url closed viewerCanUpdate
  fields(first:50){nodes{__typename ... on ProjectV2FieldCommon{id name dataType}
    ... on ProjectV2SingleSelectField{options{id name color}} ... on ProjectV2IterationField{configuration{iterations{id title}}}}}
  items(first:100,after:$after){totalCount pageInfo{hasNextPage endCursor} nodes{id isArchived
    content{__typename ... on Issue{title number url state repository{nameWithOwner} assignees(first:5){nodes{login}}}
      ... on PullRequest{title number url state repository{nameWithOwner} assignees(first:5){nodes{login}}} ... on DraftIssue{title}}
    fieldValues(first:20){nodes{__typename
      ... on ProjectV2ItemFieldSingleSelectValue{name field{... on ProjectV2FieldCommon{name}}}
      ... on ProjectV2ItemFieldTextValue{text field{... on ProjectV2FieldCommon{name}}}
      ... on ProjectV2ItemFieldNumberValue{number field{... on ProjectV2FieldCommon{name}}}
      ... on ProjectV2ItemFieldDateValue{date field{... on ProjectV2FieldCommon{name}}}
      ... on ProjectV2ItemFieldIterationValue{title field{... on ProjectV2FieldCommon{name}}}}}}}}}}`
const TYPES: Record<string, BoardField['type']> = { SINGLE_SELECT: 'choice', TEXT: 'text', NUMBER: 'number', DATE: 'date', ITERATION: 'iteration' }

/** A board with its first 500 items. */
export async function board(id: string, client?: GitHub): Promise<BoardView> {
  const g = await gh(client)
  let after: string | null = null, first: any = null
  const nodes: any[] = []
  for (let i = 0; i < 5; i++) {
    const b: any = (await g.graphql(BOARD, { id, after })).node
    if (!b?.fields) throw new Error('GitHub can’t find that board, or your account can’t see it.')
    first ??= b
    nodes.push(...b.items.nodes)
    if (!b.items.pageInfo?.hasNextPage) break
    after = b.items.pageInfo.endCursor
  }
  return {
    id: first.id, title: first.title, about: first.shortDescription ?? '', url: first.url, closed: !!first.closed, canEdit: first.viewerCanUpdate !== false, total: first.items.totalCount,
    fields: first.fields.nodes.filter((f: any) => TYPES[f?.dataType]).map((f: any): BoardField => ({
      id: f.id, name: f.name, type: TYPES[f.dataType], options: f.options ?? (f.configuration?.iterations ?? []).map((i: any) => ({ id: i.id, name: i.title, color: 'GRAY' })),
    })),
    items: nodes.filter(n => n && !n.isArchived).map((n): BoardItem => {
      const c = n.content
      return {
        id: n.id, kind: c?.__typename === 'Issue' ? 'issue' : c?.__typename === 'PullRequest' ? 'pr' : c?.__typename === 'DraftIssue' ? 'draft' : 'hidden', title: c?.title ?? 'Something your account can’t see',
        repo: c?.repository?.nameWithOwner ?? null, number: c?.number ?? null, state: c?.state?.toLowerCase() ?? null, url: c?.url ?? null, assignees: (c?.assignees?.nodes ?? []).map((a: any) => a.login),
        values: Object.fromEntries(n.fieldValues.nodes.filter((v: any) => v?.field?.name && v.field.name !== 'Title').map((v: any) => [v.field.name, String(v.name ?? v.text ?? v.number ?? v.date ?? v.title ?? '')])),
      }
    }),
  }
}
/** The board's columns: its Status field, or the first field with choices. */
export const columnsOf = (b: BoardView) => b.fields.find(f => f.type === 'choice' && f.name === 'Status') ?? b.fields.find(f => f.type === 'choice') ?? null
