import { type FakeRepo, type Answer, ok, no } from './github/types'
import { account } from './github/account'
import { graphql } from './github/graphql'
import { settingsRoutes } from './github/settings'
import { gitRoutes } from './github/git'
import { historyRoutes } from './github/history'
import { workRoutes } from './github/work'
import { createHash } from 'node:crypto'

/**
 * A small GitHub that answers the HTTP requests DevFlow makes: accounts, repos, git data, issues, PRs, GraphQL.
 * Unit tests plug in `fetch`; the end-to-end tests put a local server in front of `handle`.
 */
const sha1 = (b: Buffer) => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex')

export class FakeGitHub {
  login = 'octo'
  /** Play GitHub refusing a review request. */
  refuseReviewers = false
  /** Review threads resolved (true) or opened again (false), by id. */
  resolved: Record<string, boolean> = {}
  blobs = new Map<string, Buffer>()
  /** Files that can be run, or are links, by path: any mode but 100644. */
  modes: Record<string, string> = {}
  repos = new Map<string, FakeRepo>()
  calls: string[] = []
  query = ''
  /** What a repo has beside its code, by its name: alerts, people, rules, variables, discussions. */
  extra: Record<string, { alerts: Record<string, any[]>; people: any[]; asked: any[]; rules: Record<string, any>; variables: any[]; secrets: any[]; discussions: any[]; autoMerge: Record<string, string> }> = {}
  more(name: string) { return (this.extra[name] ??= { alerts: {}, people: [{ login: this.login, role_name: 'admin' }], asked: [], rules: {}, variables: [], secrets: [], discussions: [], autoMerge: {} }) }
  /** By repo and environment, the newest first. */
  deployments: Record<string, Record<string, { id: number; state: string; sha: string; ref?: string; tag?: string; by?: string; at: string; site?: string; log?: string }[]>> = {}
  boards: Record<string, { title: string; items: any[] }> = {}
  /** Run before a ref is moved, to play "someone else pushed first". */
  beforePush: (() => void) | null = null
  /** Run when a blob is downloaded, to play "edited meanwhile". */
  onBlob: (() => Promise<unknown>) | null = null
  now = () => new Date().toISOString()
  n = 0
  trees = new Map<string, Map<string, string>>()
  loose = new Map<string, { tree: string; message: string; parent: string | null }>()

  addRepo(name: string, opts: Partial<Pick<FakeRepo, 'private' | 'canPush'>> & { files?: Record<string, string> } = {}) {
    const repo: FakeRepo = { name, private: opts.private ?? true, canPush: opts.canPush ?? true, branch: 'main', refs: new Map(), commits: new Map(), issues: [], pulls: [], comments: [], releases: [], checks: [], tags: new Map(), restReleases: [], reviewers: new Map(), labels: [], milestones: [], actions: [], reviews: [], reactions: [], locked: new Set() }
    this.repos.set(name.toLowerCase(), repo)
    if (opts.files) this.push(name, opts.files)
    return repo
  }
  repo(name: string) { return this.repos.get(name.toLowerCase())! }

  /** Commit directly, as another person or computer would. null deletes. */
  push(name: string, files: Record<string, string | Buffer | null>, message = 'edit', branch = 'main') {
    const repo = this.repo(name)
    const parent = repo.refs.get(branch) ?? repo.refs.get('main') ?? null
    const next = new Map(parent ? repo.commits.get(parent)!.files : [])
    for (const [path, content] of Object.entries(files)) {
      if (content === null) next.delete(path)
      else next.set(path, this.blob(Buffer.from(content as string)))
    }
    return this.record(repo, branch, next, message, parent)
  }
  record(repo: FakeRepo, branch: string, files: Map<string, string>, message: string, parent: string | null) {
    const sha = createHash('sha1').update(`c${++this.n}`).digest('hex')
    repo.commits.set(sha, { files, message, date: this.now(), parent })
    this.trees.set(`tree-${sha}`, files)
    repo.refs.set(branch, sha)
    return sha
  }
  blob(b: Buffer) { const sha = sha1(b); this.blobs.set(sha, b); return sha }

  files(name: string, branch = 'main'): Record<string, string> {
    const repo = this.repo(name)
    const head = repo.refs.get(branch)
    return head ? Object.fromEntries([...repo.commits.get(head)!.files].map(([p, s]) => [p, this.blobs.get(s)!.toString()])) : {}
  }
  raw(name: string, path: string) { const r = this.repo(name); return this.blobs.get(r.commits.get(r.refs.get('main')!)!.files.get(path)!)! }

  addPull(name: string, p: Record<string, unknown>) {
    const repo = this.repo(name)
    const pull = {
      number: repo.issues.length + repo.pulls.length + 1, title: '', body: '', state: 'OPEN', isDraft: false, createdAt: this.now(), updatedAt: this.now(), mergedAt: null, closedAt: null,
      author: { login: this.login }, headRefName: 'x', headRefOid: `head${++this.n}`.padEnd(40, '0'), baseRefName: 'main', additions: 10, deletions: 2, changedFiles: 1, reviewDecision: null, mergeable: 'MERGEABLE',
      reviewRequests: { nodes: [] }, commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] }, url: '', ...p,
    }
    pull.url = `https://github.com/${name}/pull/${pull.number}`
    repo.pulls.unshift(pull)
    return pull
  }
  addIssue(name: string, i: Record<string, unknown>) {
    const repo = this.repo(name)
    const issue = {
      number: repo.issues.length + repo.pulls.length + 1, title: '', body: '', state: 'OPEN', stateReason: null, createdAt: this.now(), updatedAt: this.now(), closedAt: null, author: { login: this.login },
      assignees: { nodes: [] }, labels: { nodes: [] }, comments: { totalCount: 0 }, url: '', ...i,
    }
    issue.url = `https://github.com/${name}/issues/${issue.number}`
    repo.issues.unshift(issue)
    return issue
  }

  fetch: typeof fetch = async (url, init) => {
    const u = new URL(String(url))
    const r = await this.respond(init?.method ?? 'GET', u.pathname + u.search, init?.body ? JSON.parse(String(init.body)) : undefined, new Headers(init?.headers).get('Accept') ?? '')
    if (r.text !== undefined) return new Response(r.text, { status: r.status, headers: { 'Content-Type': 'text/html' } })
    return new Response(r.status === 204 || r.status === 205 ? null : JSON.stringify(r.body ?? {}), { status: r.status, headers: { 'Content-Type': 'application/json' } })
  }

  /** `handle`, with what the Accept header changes: a Markdown file asked for as HTML is rendered, roughly as GitHub would. */
  async respond(method: string, url: string, body: any, accept: string): Promise<Answer> {
    const r = await this.handle(method, url, body)
    if (accept.includes('html') && /\/contents\//.test(url) && r.status === 200 && r.body?.content) {
      const md = Buffer.from(r.body.content, 'base64').toString()
      return { status: 200, text: `<article class="markdown-body">${md.split(/\n{2,}/).map(b => b.startsWith('# ') ? `<h1>${b.slice(2)}</h1>` : `<p>${b.replace(/\n/g, ' ')}</p>`).join('')}</article>` }
    }
    return r
  }

  async handle(method: string, url: string, body?: any): Promise<Answer> {
    const [pathname, query = ''] = url.split('?')
    const q = new URLSearchParams(query)
    this.calls.push(`${method} ${pathname}`)
    this.query = q.get('q') ?? ''
    const info = (r: FakeRepo) => ({ full_name: r.name, owner: { login: r.name.split('/')[0], type: r.name.split('/')[0] === this.login ? 'User' : 'Organization' }, default_branch: r.branch, private: r.private, size: 1, permissions: { push: r.canPush, admin: r.canPush }, description: null, pushed_at: this.now(), ...this.me.settings[r.name.toLowerCase()] })

    if (pathname === '/login/device/code') return ok({ device_code: 'dev', user_code: 'ABCD-1234', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 0.05 })
    if (pathname === '/login/oauth/access_token') return ok({ access_token: 'gho_fake' })
    const mine = account(this, method, pathname, body)
    if (mine) return mine
    if (pathname === '/user') return ok({ login: this.login, name: 'Octo Cat', avatar_url: null, html_url: `https://github.com/${this.login}`, followers: this.me.followers.length, following: this.me.following.size, public_repos: this.repos.size, public_gists: this.me.gists.length, ...this.me.profile })
    if (pathname === '/user/repos' && method === 'GET') return ok([...this.repos.values()].map(info))
    if (pathname === '/user/repos') {
      const name = `${this.login}/${body.name}`
      if (this.repos.has(name.toLowerCase())) return no(422, 'name already exists on this account')
      const r = this.addRepo(name, { private: body.private, files: body.auto_init ? { 'README.md': `# ${body.name}\n` } : undefined })
      return ok(info(r), 201)
    }
    if (pathname === '/graphql') return graphql(this, body)

    const m = /^\/repos\/([^/]+\/[^/]+)(\/.*)?$/.exec(pathname)
    const repo = m && this.repos.get(m[1].toLowerCase())
    if (!repo) return no(404)
    const rest = decodeURIComponent(m![2] ?? '')
    // Renaming: the repo answers to its new name.
    if (!rest && method === 'PATCH' && body?.name) {
      const name = `${repo.name.split('/')[0]}/${body.name}`
      if (this.repos.has(name.toLowerCase())) return no(422, 'name already exists on this account')
      this.repos.delete(repo.name.toLowerCase())
      repo.name = name
      this.repos.set(name.toLowerCase(), repo)
      return ok(info(repo))
    }
    if (!rest) return ok(info(repo))
    const call = { repo, method, rest, q, body }, settings = await settingsRoutes(this, call)
    if (settings) return settings
    if (method !== 'GET' && !repo.canPush) return no(403, 'Resource not accessible')
    for (const routes of [gitRoutes, historyRoutes, workRoutes]) { const answer = await routes(this, call); if (answer) return answer }
    return no(404, `fake: ${method} ${rest}`)
  }

  /** What changed between two versions of the files, as the REST API describes each file. */
  changes(before: Map<string, string>, after: Map<string, string>) {
    const lines = (sha?: string) => (sha ? this.blobs.get(sha)!.toString().split('\n') : [])
    const out: any[] = []
    for (const path of new Set([...before.keys(), ...after.keys()])) {
      const a = before.get(path), b = after.get(path)
      if (a === b) continue
      // GitHub counts and gives no lines for a binary file.
      const binary = [...lines(a), ...lines(b)].some(l => l.includes('\u0000')), old = binary ? [] : lines(a), now = binary ? [] : lines(b)
      out.push({ filename: path, status: !a ? 'added' : !b ? 'removed' : 'modified', sha: b ?? null, additions: now.length, deletions: old.length,
        patch: binary ? undefined : `@@ -${old.length ? 1 : 0},${old.length} +${now.length ? 1 : 0},${now.length} @@\n${[...old.map(l => `-${l}`), ...now.map(l => `+${l}`)].join('\n')}` })
    }
    return out
  }

  /** The signed-in person's own account. */
  me = {
    profile: {} as Record<string, any>, status: null as any, socials: [] as string[], starred: new Set<string>(), followers: ['ana', 'marisol-k'], following: new Set(['ana']),
    notifications: [] as any[], muted: [] as string[], searched: [] as string[], found: {} as Record<string, any[]>, watching: {} as Record<string, any>,
    gists: [] as any[], repoInvites: [] as any[], orgInvites: [] as any[], orgs: [] as any[], publicOrgs: [] as any[], boards: [] as any[], packages: [] as any[], pins: [] as any[], emails: [{ email: 'octo@example.com', primary: true, verified: true, visibility: 'private' }], settings: {} as Record<string, any>,
  }
}
