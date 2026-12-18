import { github, type GitHub } from './client'
import type { Branch, Commit, Issue, Pull } from './repo'
import type { Release } from './details'

/**
 * What the GitHub tab reads only when someone opens it: another branch's commits, a commit or a compare with its
 * diff, a pull request's files, the code, tags, releases, Actions runs. Each read is one small request,
 * kept in memory for a while (by its key), and never stored: the snapshot stays the one light background query.
 */

export interface DiffFile {
  filename: string
  previous: string | null
  status: 'added' | 'removed' | 'modified' | 'renamed' | 'copied' | 'changed' | 'unchanged'
  additions: number
  deletions: number
  /** GitHub's unified diff of the file; missing for binary files and very large diffs. */
  patch: string | null
  sha: string | null
}
export interface CommitDetail extends Commit {
  parents: string[]
  additions: number
  deletions: number
  files: DiffFile[]
  verified: boolean
}
export interface Compare {
  status: 'ahead' | 'behind' | 'identical' | 'diverged'
  ahead: number
  behind: number
  commits: Commit[]
  files: DiffFile[]
  url: string
}
export interface TreeItem { path: string; type: 'blob' | 'tree' | 'commit'; sha: string; size: number | null }
export interface Tag { name: string; sha: string }
export interface FileContent { path: string; sha: string; size: number; text: string | null; /** base64, for an image or other binary file. */ base64: string | null }
export interface ReleaseDetail {
  id: number; name: string; tag: string; target: string; body: string; url: string; author: string | null
  draft: boolean; prerelease: boolean; at: string
  assets: { id: number; name: string; size: number; downloads: number; url: string }[]
}

const enc = (path: string) => path.split('/').map(encodeURIComponent).join('/')

export const toDiffFile = (f: any): DiffFile => ({
  filename: f.filename, previous: f.previous_filename ?? null, status: f.status, additions: f.additions ?? 0, deletions: f.deletions ?? 0,
  patch: f.patch ?? null, sha: f.sha ?? null,
})
export const toCommit = (c: any, repo: string): Commit => ({
  sha: c.sha, message: c.commit?.message ?? '', url: c.html_url ?? `https://github.com/${repo}/commit/${c.sha}`,
  author: c.author?.login ?? c.commit?.author?.name ?? null, login: c.author?.login ?? null,
  date: c.commit?.committer?.date ?? c.commit?.author?.date ?? '',
  ...(c.parents ? { parents: c.parents.map((p: any) => p.sha) } : {}),
})

/* ── A small cache: the same read twice in a short while is one request, and both wait for it. ── */
const KEEP = 2 * 60_000
const cache = new Map<string, { at: number; value: Promise<unknown> }>()
export function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < KEEP) return hit.value as Promise<T>
  const value = load()
  cache.set(key, { at: Date.now(), value })
  value.catch(() => { if (cache.get(key)?.value === value) cache.delete(key) })
  return value
}
/** After a change on GitHub: what was read about this repo is read again. */
export const forgetRepo = (repo: string) => { for (const k of cache.keys()) if (k.startsWith(`${repo.toLowerCase()}:`)) cache.delete(k) }
export const readKey = (repo: string, ...parts: (string | number | null | undefined)[]) => [repo.toLowerCase(), ...parts.map(p => p ?? '')].join(':')

const gh = async (client?: GitHub) => client ?? await github()

/* ── Commits, compares, diffs ── */

/** A page of commits on any branch, tag or sha; with `path`, only those that changed it. */
export async function commits(repo: string, ref: string, page = 1, path?: string, client?: GitHub) {
  const r = await (await gh(client)).page(`/repos/${repo}/commits?sha=${encodeURIComponent(ref)}${path ? `&path=${encodeURIComponent(path)}` : ''}`, page, 40)
  return { items: r.items.map(c => toCommit(c, repo)), more: r.more }
}

export async function commit(repo: string, sha: string, client?: GitHub): Promise<CommitDetail> {
  const c = (await (await gh(client)).call(`GET`, `/repos/${repo}/commits/${encodeURIComponent(sha)}`))!
  return {
    ...toCommit(c, repo), parents: (c.parents ?? []).map((p: any) => p.sha), additions: c.stats?.additions ?? 0, deletions: c.stats?.deletions ?? 0,
    files: (c.files ?? []).map(toDiffFile), verified: !!c.commit?.verification?.verified,
  }
}

/** What `head` has that `base` doesn't (and the other way round). */
export async function compare(repo: string, base: string, head: string, client?: GitHub): Promise<Compare> {
  const c = (await (await gh(client)).call('GET', `/repos/${repo}/compare/${enc(base)}...${enc(head)}`))!
  return {
    status: c.status, ahead: c.ahead_by ?? 0, behind: c.behind_by ?? 0, url: c.html_url,
    commits: (c.commits ?? []).map((x: any) => toCommit(x, repo)).reverse(), files: (c.files ?? []).map(toDiffFile),
  }
}

/** A pull request's changed files: up to 300 (GitHub gives no more than 3000, and nobody reads them all here). */
export async function pullFiles(repo: string, number: number, client?: GitHub): Promise<DiffFile[]> {
  const g = await gh(client)
  const out: DiffFile[] = []
  for (let page = 1; page <= 3; page++) {
    const r = await g.page(`/repos/${repo}/pulls/${number}/files`, page, 100)
    out.push(...r.items.map(toDiffFile))
    if (!r.more) break
  }
  return out
}

export async function pullCommits(repo: string, number: number, client?: GitHub): Promise<Commit[]> {
  const r = await (await gh(client)).page(`/repos/${repo}/pulls/${number}/commits`, 1, 100)
  return r.items.map(c => toCommit(c, repo))
}

/* ── Code ── */

/** Every file and folder at a branch, tag or sha. `truncated`: the repo is too big for one answer. */
export async function tree(repo: string, ref: string, client?: GitHub): Promise<{ items: TreeItem[]; truncated: boolean }> {
  const t = (await (await gh(client)).call('GET', `/repos/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`, undefined, [404, 409]))
  if (!t) return { items: [], truncated: false }
  return { items: (t.tree ?? []).map((e: any) => ({ path: e.path, type: e.type, sha: e.sha, size: e.size ?? null })), truncated: !!t.truncated }
}

const TEXT_LIMIT = 1_000_000
/** One file at a ref: its text, or base64 for a binary file. null when there is none. */
export async function file(repo: string, path: string, ref: string, client?: GitHub): Promise<FileContent | null> {
  const f = await (await gh(client)).call('GET', `/repos/${repo}/contents/${enc(path)}?ref=${encodeURIComponent(ref)}`, undefined, [404])
  if (!f || Array.isArray(f) || f.type !== 'file') return null
  const base64 = (f.content ?? '').replace(/\s/g, '')
  const bytes = Uint8Array.from(atob(base64), ch => ch.charCodeAt(0))
  // Text when it decodes and has no NUL: the same test git uses.
  let text: string | null = null
  const bytesLong = f.size ?? bytes.length
  if (bytesLong <= TEXT_LIMIT && !bytes.subarray(0, 8000).includes(0)) {
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { text = null }
  }
  return { path: f.path ?? path, sha: f.sha, size: bytesLong, text, base64: text === null ? base64 : null }
}

/* ── Tags and releases ── */

export async function tags(repo: string, page = 1, client?: GitHub) {
  const r = await (await gh(client)).page(`/repos/${repo}/tags`, page, 100)
  return { items: r.items.map((t: any): Tag => ({ name: t.name, sha: t.commit?.sha })), more: r.more }
}

export const toRelease = (r: any): ReleaseDetail => ({
  id: r.id, name: r.name || r.tag_name, tag: r.tag_name, target: r.target_commitish, body: r.body ?? '', url: r.html_url, author: r.author?.login ?? null,
  draft: !!r.draft, prerelease: !!r.prerelease, at: r.published_at ?? r.created_at,
  assets: (r.assets ?? []).map((a: any) => ({ id: a.id, name: a.name, size: a.size, downloads: a.download_count ?? 0, url: a.browser_download_url })),
})
export async function releases(repo: string, page = 1, client?: GitHub) {
  const r = await (await gh(client)).page(`/repos/${repo}/releases`, page, 30)
  return { items: r.items.map(toRelease), more: r.more }
}
export async function releaseByTag(repo: string, tag: string, client?: GitHub): Promise<ReleaseDetail | null> {
  const r = await (await gh(client)).call('GET', `/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`, undefined, [404])
  return r && toRelease(r)
}

/* ── Lists past the snapshot's latest ── */

export async function issuesPage(repo: string, page: number, client?: GitHub) {
  const r = await (await gh(client)).page(`/repos/${repo}/issues?state=all&sort=updated`, page, 50)
  // GitHub's issues include pull requests: those are listed with the pull requests.
  return { items: r.items.filter((i: any) => !i.pull_request).map(toIssue), more: r.more }
}
export async function pullsPage(repo: string, page: number, client?: GitHub) {
  const r = await (await gh(client)).page(`/repos/${repo}/pulls?state=all&sort=updated&direction=desc`, page, 50)
  return { items: r.items.map(toPull), more: r.more }
}
export async function branchesPage(repo: string, page: number, client?: GitHub) {
  const r = await (await gh(client)).page(`/repos/${repo}/branches`, page, 100)
  return { items: r.items.map(toBranch), more: r.more }
}
export async function releasesPage(repo: string, page: number, client?: GitHub) {
  const r = await releases(repo, page, client)
  return { items: r.items.map(toReleaseRow), more: r.more }
}

/** The notes GitHub would write for a release on `tag` (from `target` when the tag is new), since the previous one. */
export async function generateNotes(repo: string, tag: string, target?: string, previous?: string, client?: GitHub): Promise<{ name: string; body: string }> {
  const r = (await (await gh(client)).call('POST', `/repos/${repo}/releases/generate-notes`, { tag_name: tag, target_commitish: target, previous_tag_name: previous }))!
  return { name: r.name ?? tag, body: r.body ?? '' }
}

/* ── REST answers in the snapshot's shapes, for rows past its latest ── */

export const toIssue = (i: any): Issue => ({
  number: i.number, title: i.title, body: i.body ?? '', url: i.html_url, state: i.state === 'open' ? 'open' : 'closed',
  reason: i.state_reason === 'not_planned' || i.state_reason === 'duplicate' ? 'not_planned' : i.state === 'closed' ? 'completed' : null,
  author: i.user?.login ?? null, assignees: (i.assignees ?? []).map((a: any) => a.login), labels: (i.labels ?? []).map((l: any) => ({ name: l.name, color: l.color })),
  comments: i.comments ?? 0, createdAt: i.created_at, updatedAt: i.updated_at, closedAt: i.closed_at,
})
export const toPull = (p: any): Pull => ({
  number: p.number, title: p.title, body: p.body ?? '', url: p.html_url, state: p.merged_at ? 'merged' : p.state === 'open' ? 'open' : 'closed', draft: !!p.draft,
  author: p.user?.login ?? null, head: p.head?.ref ?? '', headSha: p.head?.sha ?? '', base: p.base?.ref ?? '', additions: p.additions ?? 0, deletions: p.deletions ?? 0, files: p.changed_files ?? 0,
  review: null, mergeable: null, checks: null, reviewers: (p.requested_reviewers ?? []).map((r: any) => r.login),
  labels: (p.labels ?? []).map((l: any) => ({ name: l.name, color: l.color })), comments: 0,
  createdAt: p.created_at, updatedAt: p.updated_at, mergedAt: p.merged_at, closedAt: p.closed_at,
})
export const toBranch = (b: any): Branch => ({ name: b.name, sha: b.commit?.sha ?? '', date: '', message: '' })
export const toReleaseRow = (r: ReleaseDetail): Release => ({ name: r.name, tag: r.tag, url: r.url, author: r.author, at: r.at, latest: false, prerelease: r.prerelease, draft: r.draft })

/* ── Reviews ── */

export interface ReviewComment {
  id: number; path: string; line: number | null; startLine: number | null; side: 'LEFT' | 'RIGHT'; body: string
  author: string | null; at: string; replyTo: number | null; url: string
}
export interface ReviewThread { id: string; resolved: boolean; outdated: boolean; path: string; line: number | null; commentIds: number[] }
export interface Review { id: number; author: string | null; state: 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED' | 'DISMISSED' | 'PENDING'; body: string; at: string }

export async function reviewComments(repo: string, number: number, client?: GitHub): Promise<ReviewComment[]> {
  const r = await (await gh(client)).page(`/repos/${repo}/pulls/${number}/comments`, 1, 100)
  return r.items.map((c: any) => ({
    id: c.id, path: c.path, line: c.line ?? c.original_line ?? null, startLine: c.start_line ?? null, side: c.side ?? 'RIGHT', body: c.body ?? '',
    author: c.user?.login ?? null, at: c.created_at, replyTo: c.in_reply_to_id ?? null, url: c.html_url,
  }))
}
const THREADS = `query($owner:String!,$name:String!,$n:Int!){repository(owner:$owner,name:$name){pullRequest(number:$n){
  reviewThreads(first:100){nodes{id isResolved isOutdated path line comments(first:100){nodes{databaseId}}}}}}}`
export async function reviewThreads(repo: string, number: number, client?: GitHub): Promise<ReviewThread[]> {
  const [owner, name] = repo.split('/')
  const d = await (await gh(client)).graphql(THREADS, { owner, name, n: number })
  return (d?.repository?.pullRequest?.reviewThreads?.nodes ?? []).filter(Boolean).map((t: any) => ({
    id: t.id, resolved: !!t.isResolved, outdated: !!t.isOutdated, path: t.path, line: t.line ?? null, commentIds: (t.comments?.nodes ?? []).map((c: any) => c.databaseId),
  }))
}
export async function reviews(repo: string, number: number, client?: GitHub): Promise<Review[]> {
  const r = await (await gh(client)).page(`/repos/${repo}/pulls/${number}/reviews`, 1, 100)
  return r.items.map((x: any) => ({ id: x.id, author: x.user?.login ?? null, state: x.state, body: x.body ?? '', at: x.submitted_at ?? '' }))
}

/* ── Issues: comments, labels, milestones, people, links ── */

export interface IssueComment { id: number; author: string | null; body: string; at: string; edited: boolean; reactions: Record<string, number> }
const REACTIONS = ['+1', '-1', 'laugh', 'hooray', 'confused', 'heart', 'rocket', 'eyes'] as const
export type Reaction = typeof REACTIONS[number]
const reactionsOf = (r: any): Record<string, number> => Object.fromEntries(REACTIONS.filter(k => r?.[k]).map(k => [k, r[k]]))
export async function issueComments(repo: string, number: number, client?: GitHub): Promise<IssueComment[]> {
  const r = await (await gh(client)).page(`/repos/${repo}/issues/${number}/comments`, 1, 100)
  return r.items.map((c: any) => ({ id: c.id, author: c.user?.login ?? null, body: c.body ?? '', at: c.created_at, edited: c.updated_at !== c.created_at, reactions: reactionsOf(c.reactions) }))
}
export interface IssueExtra { locked: boolean; reactions: Record<string, number>; milestone: { number: number; title: string } | null; node: string }
export async function issueExtra(repo: string, number: number, client?: GitHub): Promise<IssueExtra> {
  const i = (await (await gh(client)).call('GET', `/repos/${repo}/issues/${number}`))!
  return { locked: !!i.locked, reactions: reactionsOf(i.reactions), milestone: i.milestone ? { number: i.milestone.number, title: i.milestone.title } : null, node: i.node_id }
}

export interface Label { name: string; color: string; description: string }
export async function labels(repo: string, client?: GitHub): Promise<Label[]> {
  const g = await gh(client)
  const out: Label[] = []
  for (let page = 1; page <= 5; page++) {
    const r = await g.page(`/repos/${repo}/labels`, page, 100)
    out.push(...r.items.map((l: any) => ({ name: l.name, color: l.color, description: l.description ?? '' })))
    if (!r.more) break
  }
  return out
}

export interface GhMilestone { number: number; title: string; description: string; state: 'open' | 'closed'; due: string | null; open: number; closed: number; url: string }
export async function milestones(repo: string, client?: GitHub): Promise<GhMilestone[]> {
  const r = await (await gh(client)).page(`/repos/${repo}/milestones?state=all&sort=due_on`, 1, 100)
  return r.items.map((m: any) => ({ number: m.number, title: m.title, description: m.description ?? '', state: m.state, due: m.due_on, open: m.open_issues, closed: m.closed_issues, url: m.html_url }))
}

/** Who can be assigned or asked to review: the repo's collaborators (needs push access to list), else nobody known. */
export async function people(repo: string, client?: GitHub): Promise<string[]> {
  const r = await (await gh(client)).call<any[]>('GET', `/repos/${repo}/assignees?per_page=100`, undefined, [403, 404])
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
export interface IssueLinks {
  pinned: boolean
  links: { kind: 'pr' | 'issue'; number: number; title: string; state: string; url: string; repo: string; closes: boolean }[]
  subIssues: { number: number; title: string; state: string; url: string }[]
  parent: { number: number; title: string; url: string } | null
}
export async function issueLinks(repo: string, number: number, client?: GitHub): Promise<IssueLinks> {
  const [owner, name] = repo.split('/')
  const d = await (await gh(client)).graphql(LINKS, { owner, name, n: number }).catch(() => null)
  const i = d?.repository?.issue
  const seen = new Set<string>()
  const links: IssueLinks['links'] = []
  for (const n of i?.timelineItems?.nodes ?? []) {
    const src = n?.source ?? n?.subject
    if (!src?.number) continue
    const key = `${src.repository?.nameWithOwner}#${src.number}`
    if (seen.has(key)) continue
    seen.add(key)
    links.push({ kind: src.__typename === 'PullRequest' ? 'pr' : 'issue', number: src.number, title: src.title, state: String(src.state).toLowerCase(), url: src.url, repo: src.repository?.nameWithOwner ?? repo, closes: !!n.willCloseTarget || n.__typename === 'ConnectedEvent' })
  }
  return { pinned: !!i?.isPinned, links, subIssues: (i?.subIssues?.nodes ?? []).filter(Boolean).map((s: any) => ({ number: s.number, title: s.title, state: String(s.state).toLowerCase(), url: s.url })), parent: i?.parent ?? null }
}

/* ── Actions ── */

export interface Workflow { id: number; name: string; path: string; state: 'active' | 'disabled_manually' | 'disabled_inactivity' | string; url: string }
export interface Run {
  id: number; name: string; title: string; workflowId: number; branch: string | null; sha: string; event: string; actor: string | null
  status: 'queued' | 'in_progress' | 'completed' | 'waiting' | 'requested' | 'pending' | string
  conclusion: 'success' | 'failure' | 'cancelled' | 'skipped' | 'timed_out' | 'action_required' | 'neutral' | 'startup_failure' | null | string
  number: number; attempt: number; at: string; updated: string; url: string; pr: number | null
}
export interface Job { id: number; name: string; status: string; conclusion: string | null; started: string | null; completed: string | null; url: string; steps: { number: number; name: string; status: string; conclusion: string | null; started: string | null; completed: string | null }[] }
export interface Artifact { id: number; name: string; size: number; expired: boolean; at: string }

export async function workflows(repo: string, client?: GitHub): Promise<Workflow[]> {
  const r = await (await gh(client)).page(`/repos/${repo}/actions/workflows`, 1, 100)
  return r.items.map((w: any) => ({ id: w.id, name: w.name, path: w.path, state: w.state, url: w.html_url }))
}
const toRun = (r: any): Run => ({
  id: r.id, name: r.name ?? '', title: r.display_title ?? r.head_commit?.message?.split('\n')[0] ?? '', workflowId: r.workflow_id, branch: r.head_branch ?? null, sha: r.head_sha,
  event: r.event, actor: r.triggering_actor?.login ?? r.actor?.login ?? null, status: r.status, conclusion: r.conclusion, number: r.run_number, attempt: r.run_attempt ?? 1,
  at: r.run_started_at ?? r.created_at, updated: r.updated_at, url: r.html_url, pr: r.pull_requests?.[0]?.number ?? null,
})
export async function runs(repo: string, page = 1, filter: { workflow?: number; branch?: string; status?: string } = {}, client?: GitHub) {
  const q = new URLSearchParams()
  if (filter.branch) q.set('branch', filter.branch)
  if (filter.status) q.set('status', filter.status)
  const base = filter.workflow ? `/repos/${repo}/actions/workflows/${filter.workflow}/runs` : `/repos/${repo}/actions/runs`
  const r = await (await gh(client)).page(`${base}${q.size ? `?${q}` : ''}`, page, 30)
  return { items: r.items.map(toRun), more: r.more }
}
export async function run(repo: string, id: number, client?: GitHub): Promise<Run> {
  return toRun((await (await gh(client)).call('GET', `/repos/${repo}/actions/runs/${id}`))!)
}
export async function jobs(repo: string, id: number, client?: GitHub): Promise<Job[]> {
  const r = await (await gh(client)).page(`/repos/${repo}/actions/runs/${id}/jobs`, 1, 100)
  return r.items.map((j: any) => ({
    id: j.id, name: j.name, status: j.status, conclusion: j.conclusion, started: j.started_at, completed: j.completed_at, url: j.html_url,
    steps: (j.steps ?? []).map((s: any) => ({ number: s.number, name: s.name, status: s.status, conclusion: s.conclusion, started: s.started_at, completed: s.completed_at })),
  }))
}
/** A job's log as text (GitHub sends a link to it, which fetch follows). */
export async function jobLog(repo: string, jobId: number, client?: GitHub): Promise<string> {
  const res = await (await gh(client)).fetchAs(`/repos/${repo}/actions/jobs/${jobId}/logs`, 'application/vnd.github+json')
  return res ? await res.text() : ''
}
export async function artifacts(repo: string, runId: number, client?: GitHub): Promise<Artifact[]> {
  const r = await (await gh(client)).page(`/repos/${repo}/actions/runs/${runId}/artifacts`, 1, 100)
  return r.items.map((a: any) => ({ id: a.id, name: a.name, size: a.size_in_bytes, expired: !!a.expired, at: a.created_at }))
}
/** An artifact's zip, to save. */
export async function artifactZip(repo: string, id: number, client?: GitHub): Promise<Blob | null> {
  const res = await (await gh(client)).fetchAs(`/repos/${repo}/actions/artifacts/${id}/zip`, 'application/vnd.github+json')
  return res ? await res.blob() : null
}
/** What a manual run asks for: the `workflow_dispatch` inputs of a workflow file. */
export interface DispatchInput { key: string; description: string; required: boolean; default: string; type: string; options: string[] }
export async function dispatchInputs(repo: string, path: string, ref: string, client?: GitHub): Promise<DispatchInput[] | null> {
  const f = await file(repo, path, ref, client)
  if (!f?.text) return null
  const { parse } = await import('yaml')
  const doc = parse(f.text) ?? {}
  const on = doc.on ?? doc.true // YAML 1.1 reads a bare `on:` as true
  const wd = typeof on === 'string' ? (on === 'workflow_dispatch' ? {} : null) : Array.isArray(on) ? (on.includes('workflow_dispatch') ? {} : null) : on && 'workflow_dispatch' in on ? (on.workflow_dispatch ?? {}) : null
  if (!wd) return null
  return Object.entries<any>(wd.inputs ?? {}).map(([key, v]) => ({
    key, description: v?.description ?? '', required: !!v?.required, default: v?.default === undefined ? '' : String(v.default), type: v?.type ?? 'string', options: (v?.options ?? []).map(String),
  }))
}
/** A step's part of a job log: lines between ##[group] and ##[endgroup] fold under their title. */
export function logSections(text: string): { title: string | null; lines: string[] }[] {
  const out: { title: string | null; lines: string[] }[] = [{ title: null, lines: [] }]
  for (const raw of text.split('\n')) {
    const line = raw.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z /, '').replace(/\r$/, '')
    const g = /^##\[group\](.*)$/.exec(line)
    if (g) { out.push({ title: g[1], lines: [] }); continue }
    if (/^##\[endgroup\]/.test(line)) { out.push({ title: null, lines: [] }); continue }
    out[out.length - 1].lines.push(line)
  }
  return out.filter(s => s.title !== null || s.lines.some(l => l.trim()))
}

/* ── Insights ── */

export interface Contributor { login: string; avatar: string | null; commits: number; additions: number; deletions: number; weeks: { at: number; commits: number; additions: number; deletions: number }[] }
/**
 * Who wrote the default branch: each person's commits and lines added and removed, as GitHub counts them.
 * GitHub works the numbers out the first time they're asked for (202), so this asks again for a while.
 */
export async function contributorStats(repo: string, client?: GitHub, wait = (ms: number) => new Promise(r => setTimeout(r, ms))): Promise<Contributor[] | null> {
  const g = await gh(client)
  for (let attempt = 0; attempt < 6; attempt++) {
    const r = await g.call<any>('GET', `/repos/${repo}/stats/contributors`)
    if (Array.isArray(r)) {
      return r.filter(c => c?.author).map(c => ({
        login: c.author.login, avatar: c.author.avatar_url ?? null, commits: c.total ?? 0,
        additions: (c.weeks ?? []).reduce((n: number, w: any) => n + (w.a ?? 0), 0),
        deletions: (c.weeks ?? []).reduce((n: number, w: any) => n + (w.d ?? 0), 0),
        weeks: (c.weeks ?? []).map((w: any) => ({ at: w.w * 1000, commits: w.c ?? 0, additions: w.a ?? 0, deletions: w.d ?? 0 })),
      })).sort((a, b) => b.additions - a.additions)
    }
    await wait(1500 * (attempt + 1))
  }
  return null
}

/** Who made the commits of any branch, from its latest commits (up to 500): for branches GitHub has no stats for. */
export async function branchAuthors(repo: string, ref: string, client?: GitHub): Promise<{ login: string; commits: number }[]> {
  const counts = new Map<string, number>()
  for (let page = 1; page <= 5; page++) {
    const r = await commits(repo, ref, page, undefined, client)
    for (const c of r.items) { const who = c.author ?? 'Someone'; counts.set(who, (counts.get(who) ?? 0) + 1) }
    if (!r.more) break
  }
  return [...counts].map(([login, n]) => ({ login, commits: n })).sort((a, b) => b.commits - a.commits)
}


/* ── The last commit of each file in a folder, as GitHub's file list shows it ── */

export interface LastCommit { sha: string; message: string; date: string; author: string | null; login: string | null }
export interface FolderCommits { head: LastCommit | null; total: number; byPath: Record<string, LastCommit> }
const LAST = 'oid messageHeadline committedDate author{name user{login}}'
const toLast = (n: any): LastCommit | null => n ? { sha: n.oid, message: n.messageHeadline ?? '', date: n.committedDate, author: n.author?.user?.login ?? n.author?.name ?? null, login: n.author?.user?.login ?? null } : null

/**
 * For a folder at a ref: its latest commit, how many commits touched it, and the latest commit of each path in it.
 * One GraphQL request for every 60 paths.
 */
export async function folderCommits(repo: string, ref: string, folder: string, paths: string[], client?: GitHub): Promise<FolderCommits> {
  const [owner, name] = repo.split('/')
  const g = await gh(client)
  const byPath: Record<string, LastCommit> = {}
  let head: LastCommit | null = null, total = 0
  const chunks: string[][] = []
  for (let i = 0; i < Math.max(paths.length, 1); i += 60) chunks.push(paths.slice(i, i + 60))
  await Promise.all(chunks.map(async (chunk, ci) => {
    const fields = chunk.map((p, i) => `f${i}:history(first:1,path:${JSON.stringify(p)}){nodes{${LAST}}}`).join(' ')
    const here = ci === 0 ? `top:history(first:1${folder ? `,path:${JSON.stringify(folder)}` : ''}){totalCount nodes{${LAST}}}` : ''
    const q = `query($owner:String!,$name:String!,$ref:String!){repository(owner:$owner,name:$name){object(expression:$ref){... on Commit{${here} ${fields}}}}}`
    const d = await g.graphql(q, { owner, name, ref })
    const o = d?.repository?.object
    if (!o) return
    if (o.top) { head = toLast(o.top.nodes?.[0]); total = o.top.totalCount ?? 0 }
    chunk.forEach((p, i) => { const c = toLast(o[`f${i}`]?.nodes?.[0]); if (c) byPath[p] = c })
  }))
  return { head, total, byPath }
}

/** The languages of the code, in bytes, biggest first. */
export async function languages(repo: string, client?: GitHub): Promise<{ name: string; bytes: number }[]> {
  const r = (await (await gh(client)).call<Record<string, number>>('GET', `/repos/${repo}/languages`)) ?? {}
  return Object.entries(r).map(([name, bytes]) => ({ name, bytes })).sort((a, b) => b.bytes - a.bytes)
}
