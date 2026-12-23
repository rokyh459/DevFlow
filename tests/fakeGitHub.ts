import { createHash } from 'node:crypto'

/**
 * A small GitHub that answers the HTTP requests DevFlow makes: accounts, repos, git data, issues, PRs, GraphQL.
 * Unit tests plug in `fetch`; the end-to-end tests put a local server in front of `handle`.
 */
const sha1 = (b: Buffer) => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex')

interface FakeRepo {
  name: string; private: boolean; branch: string; canPush: boolean
  refs: Map<string, string>
  commits: Map<string, { files: Map<string, string>; message: string; date: string; parent: string | null }>
  issues: any[]; pulls: any[]; comments: { number: number; body: string }[]; releases: any[]
  tags: Map<string, string>
  /** Releases as the REST API keeps them (the GraphQL `releases` above are what the details read). */
  restReleases: any[]
  reviewers: Map<number, string[]>
  labels: { name: string; color: string; description: string }[]
  milestones: { number: number; title: string; description: string; state: string; due_on: string | null }[]
  /** Calls to the Actions API: what was asked, in order. */
  actions: string[]
  reviews: { number: number; event: string; body?: string; comments: any[] }[]
  reactions: { at: string; content: string }[]
  locked: Set<number>
  /** Check runs on the default branch, in GraphQL's shape. */
  checks: any[]
}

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
  private query = ''
  /** What a repo has beside its code, by its name: alerts, people, rules, variables, discussions. */
  extra: Record<string, { alerts: Record<string, any[]>; people: any[]; asked: any[]; rules: Record<string, any>; variables: any[]; secrets: any[]; discussions: any[]; autoMerge: Record<string, string> }> = {}
  more(name: string) { return (this.extra[name] ??= { alerts: {}, people: [{ login: this.login, role_name: 'admin' }], asked: [], rules: {}, variables: [], secrets: [], discussions: [], autoMerge: {} }) }
  boards: Record<string, { title: string; items: any[] }> = {}
  /** Run before a ref is moved, to play "someone else pushed first". */
  beforePush: (() => void) | null = null
  /** Run when a blob is downloaded, to play "edited meanwhile". */
  onBlob: (() => Promise<unknown>) | null = null
  now = () => new Date().toISOString()
  private n = 0
  private trees = new Map<string, Map<string, string>>()
  private loose = new Map<string, { tree: string; message: string; parent: string | null }>()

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
  private record(repo: FakeRepo, branch: string, files: Map<string, string>, message: string, parent: string | null) {
    const sha = createHash('sha1').update(`c${++this.n}`).digest('hex')
    repo.commits.set(sha, { files, message, date: this.now(), parent })
    this.trees.set(`tree-${sha}`, files)
    repo.refs.set(branch, sha)
    return sha
  }
  private blob(b: Buffer) { const sha = sha1(b); this.blobs.set(sha, b); return sha }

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
  async respond(method: string, url: string, body: any, accept: string): Promise<{ status: number; body?: any; text?: string }> {
    const r = await this.handle(method, url, body)
    if (accept.includes('html') && /\/contents\//.test(url) && r.status === 200 && r.body?.content) {
      const md = Buffer.from(r.body.content, 'base64').toString()
      return { status: 200, text: `<article class="markdown-body">${md.split(/\n{2,}/).map(b => b.startsWith('# ') ? `<h1>${b.slice(2)}</h1>` : `<p>${b.replace(/\n/g, ' ')}</p>`).join('')}</article>` }
    }
    return r
  }

  async handle(method: string, url: string, body?: any): Promise<{ status: number; body?: any; text?: string }> {
    const [pathname, query = ''] = url.split('?')
    const q = new URLSearchParams(query)
    this.calls.push(`${method} ${pathname}`)
    this.query = q.get('q') ?? ''
    const ok = (b: any, status = 200): { status: number; body?: any; text?: string } => ({ status, body: b })
    const no = (status: number, message = 'Not Found'): { status: number; body?: any; text?: string } => ({ status, body: { message } })
    const info = (r: FakeRepo) => ({ full_name: r.name, owner: { login: r.name.split('/')[0], type: r.name.split('/')[0] === this.login ? 'User' : 'Organization' }, default_branch: r.branch, private: r.private, size: 1, permissions: { push: r.canPush, admin: r.canPush }, description: null, pushed_at: this.now(), ...this.me.settings[r.name.toLowerCase()] })

    if (pathname === '/login/device/code') return ok({ device_code: 'dev', user_code: 'ABCD-1234', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 0.05 })
    if (pathname === '/login/oauth/access_token') return ok({ access_token: 'gho_fake' })
    const mine = this.account(method, pathname, body)
    if (mine) return mine
    if (pathname === '/user') return ok({ login: this.login, name: 'Octo Cat', avatar_url: null, html_url: `https://github.com/${this.login}`, followers: this.me.followers.length, following: this.me.following.size, public_repos: this.repos.size, public_gists: this.me.gists.length, ...this.me.profile })
    if (pathname === '/user/repos' && method === 'GET') return ok([...this.repos.values()].map(info))
    if (pathname === '/user/repos') {
      const name = `${this.login}/${body.name}`
      if (this.repos.has(name.toLowerCase())) return no(422, 'name already exists on this account')
      const r = this.addRepo(name, { private: body.private, files: body.auto_init ? { 'README.md': `# ${body.name}\n` } : undefined })
      return ok(info(r), 201)
    }
    if (pathname === '/graphql') return this.graphql(body)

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
    const side = this.more(repo.name)
    let y: RegExpExecArray | null
    if ((y = /^\/(dependabot|code-scanning|secret-scanning)\/alerts(?:\/(\d+))?$/.exec(rest))) {
      const list = side.alerts[y[1]]
      if (!list) return no(403, `${y[1]} is disabled for this repository.`)
      if (!y[2]) return ok(list)
      const a = list.find(a => a.number === Number(y![2]))
      if (method === 'PATCH') Object.assign(a, body)
      return ok(a)
    }
    if (rest === '/vulnerability-alerts') { side.alerts.dependabot = []; return { status: 204 } }
    if (rest === '/automated-security-fixes') return { status: 204 }
    if (rest === '/collaborators') return ok(side.people)
    if (rest === '/invitations') return ok(side.asked)
    if ((y = /^\/invitations\/(\d+)$/.exec(rest))) { const i = side.asked.find(i => i.id === Number(y![1])); if (method === 'PATCH') Object.assign(i, body); else side.asked = side.asked.filter(o => o !== i); return method === 'PATCH' ? ok(i) : { status: 204 } }
    if ((y = /^\/collaborators\/(.+)$/.exec(rest))) {
      const p = side.people.find(p => p.login === y![1])
      if (method === 'DELETE') { side.people = side.people.filter(o => o !== p); return { status: 204 } }
      if (p) { p.role_name = body.permission; return { status: 204 } }
      const i = { id: ++this.n, invitee: { login: y[1] }, permissions: body.permission }
      side.asked.push(i)
      return ok(i, 201)
    }
    if ((y = /^\/branches\/(.+)\/protection$/.exec(rest))) {
      if (method === 'DELETE') { delete side.rules[y[1]]; return { status: 204 } }
      if (method === 'PUT') side.rules[y[1]] = body
      const r = side.rules[y[1]]
      if (!r) return no(404, 'Branch not protected')
      const on = (enabled: boolean) => ({ enabled: !!enabled })
      return ok({ required_status_checks: r.required_status_checks && { ...r.required_status_checks, contexts: r.required_status_checks.checks.map((c: any) => c.context) }, enforce_admins: on(r.enforce_admins), required_pull_request_reviews: r.required_pull_request_reviews, restrictions: r.restrictions,
        required_linear_history: on(r.required_linear_history), allow_force_pushes: on(r.allow_force_pushes), allow_deletions: on(r.allow_deletions), required_conversation_resolution: on(r.required_conversation_resolution), block_creations: on(r.block_creations), lock_branch: on(r.lock_branch), allow_fork_syncing: on(r.allow_fork_syncing) })
    }
    if ((y = /^\/actions\/(variables|secrets)(?:\/(.+))?$/.exec(rest))) {
      const kind = y[1] as 'variables' | 'secrets', it = side[kind].find(v => v.name === y![2])
      if (method === 'POST') { side[kind].push({ ...body, updated_at: this.now() }); return ok({}, 201) }
      if (!y[2]) return ok({ total_count: side[kind].length, [kind]: side[kind] })
      if (!it) return no(404)
      if (method === 'DELETE') side[kind] = side[kind].filter(o => o !== it); else if (method === 'PATCH') Object.assign(it, body)
      return method === 'GET' ? ok(it) : { status: 204 }
    }
    if (/^\/pulls\/\d+\/files$/.test(rest)) return ok([{ filename: 'src/cart.ts', status: 'modified', additions: 1, deletions: 1, sha: 's', patch: '@@ -1,1 +1,1 @@\n-old\n+new' }])
    if ((y = /^\/traffic\/(.+)$/.exec(rest))) return ok(y[1] === 'views' ? { count: 40, uniques: 8, views: [] } : y[1] === 'clones' ? { count: 5, uniques: 2, clones: [] } : y[1] === 'popular/referrers' ? [{ referrer: 'news.example', count: 12 }] : [])
    if (rest === '/readme') {
      const md = repo.refs.size ? this.files(repo.name)['README.md'] : undefined
      return md ? { status: 200, text: `<article class="markdown-body">${md.split(/\n{2,}/).map(b => b.startsWith('# ') ? `<h1>${b.slice(2)}</h1>` : `<p>${b}</p>`).join('')}</article>` } : no(404)
    }
    if (method !== 'GET' && !repo.canPush) return no(403, 'Resource not accessible')
    let x: RegExpExecArray | null
    if (rest === '/branches' && method === 'GET') return ok([...repo.refs.keys()].map(name => ({ name })))
    if ((x = /^\/git\/ref\/heads\/(.+)$/.exec(rest))) {
      if (!repo.refs.size) return no(409, 'Git Repository is empty.')
      const sha = repo.refs.get(x[1])
      return sha ? ok({ object: { sha } }) : no(404)
    }
    if ((x = /^\/git\/commits\/(\w+)$/.exec(rest))) return ok({ tree: { sha: `tree-${x[1]}` } })
    if ((x = /^\/git\/trees\/(.+)$/.exec(rest))) {
      const files = this.trees.get(x[1]) ?? this.trees.get(`tree-${repo.refs.get(x[1]) ?? repo.tags.get(x[1]) ?? x[1]}`)
      if (!files) return no(404)
      return ok({ truncated: false, tree: [...files].map(([path, sha]) => ({ path, sha, type: 'blob', mode: this.modes[path] ?? '100644', size: this.blobs.get(sha)?.length ?? 0 })) })
    }
    if ((x = /^\/git\/blobs\/(\w+)$/.exec(rest))) { await this.onBlob?.(); const b = this.blobs.get(x[1]); return b ? ok({ encoding: 'base64', content: b.toString('base64') }) : no(404) }
    if (rest === '/git/blobs') return ok({ sha: this.blob(Buffer.from(body.content, 'base64')) }, 201)
    if (rest === '/git/trees') {
      const next = new Map(body.base_tree ? this.trees.get(body.base_tree)! : [])
      for (const e of body.tree) {
        if (e.mode && e.mode !== '100644') this.modes[e.path] = e.mode
        if (e.sha === null) { if (!next.delete(e.path)) return no(422, 'GitRPC::BadObjectState') } else next.set(e.path, e.sha ?? this.blob(Buffer.from(e.content)))
      }
      const sha = `tree-t${++this.n}`
      this.trees.set(sha, next)
      return ok({ sha }, 201)
    }
    if (rest === '/git/commits') { const sha = `k${++this.n}`; this.loose.set(sha, { tree: body.tree, message: body.message, parent: body.parents[0] ?? null }); return ok({ sha }, 201) }
    if (rest === '/git/refs' && body.ref.startsWith('refs/tags/')) {
      const name = body.ref.slice('refs/tags/'.length)
      if (repo.tags.has(name)) return no(422, 'Reference already exists')
      repo.tags.set(name, body.sha)
      return ok({}, 201)
    }
    if ((x = /^\/git\/refs\/tags\/(.+)$/.exec(rest)) && method === 'DELETE') { if (!repo.tags.delete(x[1])) return no(422, 'Reference does not exist'); return { status: 204 } }
    if (rest === '/git/refs') {
      const name = body.ref.replace('refs/heads/', '')
      if (repo.refs.has(name)) return no(422, 'Reference already exists')
      // A commit made with the git API (a new branch's first): kept as a pushed one would be.
      const c = this.loose.get(body.sha)
      if (c) {
        this.trees.set(`tree-${body.sha}`, this.trees.get(c.tree)!)
        repo.commits.set(body.sha, { files: this.trees.get(c.tree)!, message: c.message, date: this.now(), parent: c.parent })
      }
      repo.refs.set(name, body.sha)
      return ok({}, 201)
    }
    if ((x = /^\/git\/refs\/heads\/(.+)$/.exec(rest))) {
      if (method === 'DELETE') { repo.refs.delete(x[1]); return { status: 204 } }
      const hook = this.beforePush
      this.beforePush = null
      hook?.()
      const c = this.loose.get(body.sha)!
      if (repo.refs.get(x[1]) !== c.parent) return no(422, 'Update is not a fast forward')
      this.trees.set(`tree-${body.sha}`, this.trees.get(c.tree)!)
      repo.commits.set(body.sha, { files: this.trees.get(c.tree)!, message: c.message, date: this.now(), parent: c.parent })
      repo.refs.set(x[1], body.sha)
      return ok({})
    }
    if ((x = /^\/contents\/(.+)$/.exec(rest))) {
      if (method === 'PUT') { this.push(repo.name, { [x[1]]: Buffer.from(body.content, 'base64') }, body.message, body.branch); return ok({}, 201) }
      const at = q.get('ref') ?? repo.branch
      const sha = repo.commits.get(repo.refs.get(at) ?? at)?.files.get(x[1])
      return sha ? ok({ type: 'file', sha, encoding: 'base64', content: this.blobs.get(sha)!.toString('base64') }) : no(404)
    }
    if (rest === '/stats/contributors') {
      if (!repo.commits.size) return ok([])
      // A made-up but steady history: three people over 40 weeks, so the charts have something to show.
      const end = Math.floor(Date.parse(this.now()) / 604_800_000) * 604_800, people = [this.login, 'marisol-k', 'dev-ana']
      return ok(people.map((login, p) => ({
        author: { login, avatar_url: null }, total: 0,
        weeks: Array.from({ length: 40 }, (_, i) => { const c = (i * (p + 3) + p * 7) % (6 - p) + (p === 0 ? 2 : 0); return { w: end - (39 - i) * 604_800, c, a: c * (40 + p * 25), d: c * (12 + p * 6) } }),
      })).map(x => ({ ...x, total: x.weeks.reduce((n, w) => n + w.c, 0) })))
    }
    if (rest === '/languages') return ok({ TypeScript: 52_000, CSS: 9_000, HTML: 2_400, Shell: 800, Dockerfile: 300 })
    if (rest === '/contributors') return repo.commits.size ? ok([{ login: this.login, avatar_url: null, html_url: `https://github.com/${this.login}`, contributions: repo.commits.size }]) : { status: 204 }
    if (rest === '/commits') {
      const out = []
      const from = q.get('sha'), path = q.get('path')
      for (let s = (from && (repo.refs.get(from) ?? repo.tags.get(from) ?? from)) || (repo.refs.get('main') ?? null); s && repo.commits.has(s); s = repo.commits.get(s)!.parent) {
        const c = repo.commits.get(s)!
        if (!path || c.files.get(path) !== (c.parent ? repo.commits.get(c.parent)!.files.get(path) : undefined)) out.push({ sha: s, commit: { message: c.message, author: { name: 'Octo', date: c.date } }, author: { login: this.login } })
      }
      const per = Number(q.get('per_page') ?? 30), page = Number(q.get('page') ?? 1)
      return ok(q.has('per_page') ? out.slice((page - 1) * per, page * per) : out)
    }
    if ((x = /^\/commits\/(\w+)$/.exec(rest))) {
      const sha = repo.refs.get(x[1]) ?? x[1], c = repo.commits.get(sha)
      if (!c) return no(404)
      const files = this.changes(c.parent ? repo.commits.get(c.parent)!.files : new Map(), c.files)
      return ok({ sha, html_url: `https://github.com/${repo.name}/commit/${sha}`, commit: { message: c.message, author: { name: 'Octo', date: c.date } }, author: { login: this.login },
        parents: c.parent ? [{ sha: c.parent }] : [], stats: { additions: files.reduce((n, f) => n + f.additions, 0), deletions: files.reduce((n, f) => n + f.deletions, 0) }, files })
    }
    if ((x = /^\/compare\/(.+)\.\.\.(.+)$/.exec(rest))) {
      const ancestors = (s: string | null | undefined) => { const out: string[] = []; for (let c = s ?? null; c; c = repo.commits.get(c)?.parent ?? null) out.push(c); return out }
      const b = ancestors(repo.refs.get(x[1])), h = ancestors(repo.refs.get(x[2]))
      if (!b.length || !h.length) return no(404)
      const ahead = h.filter(c => !b.includes(c)), behind = b.filter(c => !h.includes(c))
      return ok({ status: ahead.length && behind.length ? 'diverged' : ahead.length ? 'ahead' : behind.length ? 'behind' : 'identical', ahead_by: ahead.length, behind_by: behind.length, html_url: '',
        commits: ahead.map(sha => ({ sha, commit: { message: repo.commits.get(sha)!.message, author: { date: repo.commits.get(sha)!.date } } })),
        files: this.changes(repo.commits.get(b[0])!.files, repo.commits.get(h[0])!.files) })
    }
    if ((x = /^\/branches\/(.+)\/rename$/.exec(rest))) {
      const sha = repo.refs.get(x[1])
      if (!sha) return no(404)
      repo.refs.delete(x[1]); repo.refs.set(body.new_name, sha)
      if (repo.branch === x[1]) repo.branch = body.new_name
      return ok({ name: body.new_name }, 201)
    }
    if (rest === '/tags') return ok([...repo.tags].map(([name, sha]) => ({ name, commit: { sha } })))
    if (rest === '/releases' && method === 'POST') {
      if (repo.restReleases.some(r => r.tag_name === body.tag_name)) return no(422, 'Validation Failed: tag_name already_exists')
      if (!repo.tags.has(body.tag_name)) repo.tags.set(body.tag_name, repo.refs.get(body.target_commitish ?? 'main')!)
      const r = { id: repo.restReleases.length + 1, tag_name: body.tag_name, target_commitish: body.target_commitish ?? 'main', name: body.name ?? null, body: body.body ?? (body.generate_release_notes ? '## What’s changed\n- things' : ''),
        draft: !!body.draft, prerelease: !!body.prerelease, html_url: `https://github.com/${repo.name}/releases/tag/${body.tag_name}`, author: { login: this.login }, created_at: this.now(), published_at: body.draft ? null : this.now(), assets: [] }
      repo.restReleases.unshift(r)
      return ok(r, 201)
    }
    if (rest === '/releases') return ok(repo.restReleases)
    if (rest === '/releases/generate-notes') return ok({ name: body.tag_name, body: '## What’s changed\n- things' })
    if ((x = /^\/releases\/tags\/(.+)$/.exec(rest))) { const r = repo.restReleases.find(r => r.tag_name === x![1]); return r ? ok(r) : no(404) }
    if ((x = /^\/releases\/(\d+)$/.exec(rest))) {
      const r = repo.restReleases.find(r => r.id === Number(x![1]))
      if (!r) return no(404)
      if (method === 'DELETE') { repo.restReleases.splice(repo.restReleases.indexOf(r), 1); return { status: 204 } }
      for (const k of ['name', 'body', 'draft', 'prerelease'] as const) if (body[k] !== undefined) r[k] = body[k]
      if (body.tag_name) r.tag_name = body.tag_name
      return ok(r)
    }
    if ((x = /^\/pulls\/(\d+)\/update-branch$/.exec(rest))) {
      const p = repo.pulls.find(p => p.number === Number(x![1]))
      if (!p) return no(404)
      if (body.expected_head_sha && body.expected_head_sha !== p.headRefOid) return no(422, 'expected head sha didn’t match current head ref.')
      return ok({ message: 'Updating pull request branch.' }, 202)
    }
    if ((x = /^\/pulls\/(\d+)\/requested_reviewers$/.exec(rest))) {
      if (this.refuseReviewers) return no(422, 'Reviews may only be requested from collaborators.')
      const n = Number(x[1]), now = new Set(repo.reviewers.get(n) ?? [])
      for (const r of body.reviewers ?? []) method === 'DELETE' ? now.delete(r) : now.add(r)
      repo.reviewers.set(n, [...now])
      const p = repo.pulls.find(p => p.number === n)
      if (p) p.reviewRequests = { nodes: [...now].map(login => ({ requestedReviewer: { login } })) }
      return ok({})
    }
    if (rest === '/labels' && method === 'POST') { if (repo.labels.some(l => l.name === body.name)) return no(422, 'Validation Failed: name already_exists'); repo.labels.push({ name: body.name, color: body.color, description: body.description ?? '' }); return ok({}, 201) }
    if (rest === '/labels') return ok(repo.labels)
    if (/^\/assignees(\?|$)/.test(rest)) return ok([this.login, 'marisol-k', 'ana'].map(login => ({ login })))
    if ((x = /^\/labels\/(.+)$/.exec(rest))) {
      const l = repo.labels.find(l => l.name === decodeURIComponent(x![1]))
      if (!l) return no(404)
      if (method === 'DELETE') { repo.labels.splice(repo.labels.indexOf(l), 1); return { status: 204 } }
      if (body.new_name) l.name = body.new_name
      if (body.color) l.color = body.color
      if (body.description !== undefined) l.description = body.description
      return ok(l)
    }
    if (rest.startsWith('/milestones') && method === 'POST') { const m = { number: repo.milestones.length + 1, title: body.title, description: body.description ?? '', state: 'open', due_on: body.due_on ?? null }; repo.milestones.push(m); return ok({ ...m, html_url: '' }, 201) }
    if (rest.startsWith('/milestones?') || rest === '/milestones') return ok(repo.milestones.map(m => ({ ...m, open_issues: 0, closed_issues: 0, html_url: '' })))
    if ((x = /^\/milestones\/(\d+)$/.exec(rest))) {
      const m = repo.milestones.find(m => m.number === Number(x![1]))
      if (!m) return no(404)
      if (method === 'DELETE') { repo.milestones.splice(repo.milestones.indexOf(m), 1); return { status: 204 } }
      for (const k of ['title', 'description', 'state', 'due_on'] as const) if (body[k] !== undefined) (m as any)[k] = body[k]
      return ok(m)
    }
    if ((x = /^\/pulls\/(\d+)\/reviews$/.exec(rest)) && method === 'POST') { repo.reviews.push({ number: Number(x[1]), event: body.event, body: body.body, comments: body.comments ?? [] }); return ok({ id: repo.reviews.length, html_url: '' }) }
    if ((x = /^\/issues\/(\d+)\/lock$/.exec(rest))) { if (method === 'PUT') repo.locked.add(Number(x[1])); else repo.locked.delete(Number(x[1])); return { status: 204 } }
    if ((x = /^\/issues\/(?:comments\/)?(\d+)\/reactions$/.exec(rest))) { repo.reactions.push({ at: rest, content: body.content }); return ok({}, 201) }
    if ((x = /^\/issues\/comments\/(\d+)$/.exec(rest))) {
      const i = Number(x[1]) - 1, c = repo.comments[i]
      if (!c) return no(404)
      if (method === 'DELETE') { repo.comments.splice(i, 1); return { status: 204 } }
      c.body = body.body
      return ok({})
    }
    if ((x = /^\/actions\/(runs\/\d+\/(?:rerun|rerun-failed-jobs|cancel)|jobs\/\d+\/rerun|workflows\/[^/]+\/(?:dispatches|enable|disable))$/.exec(rest))) {
      repo.actions.push(`${method} ${x[1]}${body?.ref ? ` ${body.ref} ${JSON.stringify(body.inputs ?? {})}` : ''}`)
      return { status: 204 }
    }
    if ((x = /^\/actions\/runs\/(\d+)$/.exec(rest)) && method === 'DELETE') { repo.actions.push(`DELETE runs/${x[1]}`); return { status: 204 } }
    if (rest === '/issues') { const i = this.addIssue(repo.name, { title: body.title, body: body.body, assignees: { nodes: (body.assignees ?? []).map((login: string) => ({ login })) }, milestone: body.milestone ?? null, labels: { nodes: (body.labels ?? []).map((name: string) => ({ name, color: 'cccccc' })) } }); return ok({ number: i.number, title: i.title, html_url: i.url }, 201) }
    if ((x = /^\/issues\/(\d+)\/comments$/.exec(rest))) { if (method === 'GET') return ok(repo.comments.filter(c => c.number === Number(x![1])).map((c, i) => ({ id: i + 1, user: { login: this.login }, body: c.body, created_at: this.now() })));
      repo.comments.push({ number: Number(x[1]), body: body.body }); return ok({ html_url: 'https://github.com/c' }, 201) }
    if ((x = /^\/issues\/(\d+)$/.exec(rest))) {
      const i = [...repo.issues, ...repo.pulls].find(i => i.number === Number(x![1]))
      if (!i) return no(404)
      if (method === 'GET') return ok({ number: i.number, title: i.title, body: i.body })
      if (body.state === 'closed') Object.assign(i, { state: 'CLOSED', stateReason: body.state_reason === 'not_planned' ? 'NOT_PLANNED' : 'COMPLETED', closedAt: this.now() })
      if (body.state === 'open') Object.assign(i, { state: 'OPEN', closedAt: null })
      if (body.title) i.title = body.title
      if (body.labels) i.labels = { nodes: body.labels.map((name: string) => ({ name, color: repo.labels.find(l => l.name === name)?.color ?? 'cccccc' })) }
      if (body.assignees) i.assignees = { nodes: body.assignees.map((login: string) => ({ login })) }
      if (body.milestone !== undefined) i.milestone = body.milestone
      return ok({ number: i.number, html_url: i.url })
    }
    if (rest === '/pulls') { const p = this.addPull(repo.name, { title: body.title, body: body.body, headRefName: body.head, baseRefName: body.base, isDraft: body.draft }); return ok({ number: p.number, html_url: p.url }, 201) }
    if ((x = /^\/pulls\/(\d+)(\/merge)?$/.exec(rest))) {
      const p = repo.pulls.find(p => p.number === Number(x![1]))
      if (!p) return no(404)
      if (x[2]) {
        if (body.sha !== p.headRefOid) return no(409, 'Head branch was modified. Review and try the merge again.')
        Object.assign(p, { state: 'MERGED', mergedAt: this.now() })
        const head = repo.refs.get(p.headRefName) // one made by DevFlow has real files
        if (head) this.record(repo, p.baseRefName, repo.commits.get(head)!.files, p.title, repo.refs.get(p.baseRefName) ?? null)
        return ok({ merged: true, sha: 'merged' })
      }
      if (method === 'PATCH') { if (body.title) p.title = body.title; if (body.body !== undefined) p.body = body.body; if (body.base) p.baseRefName = body.base; return ok({ number: p.number }) }
      return ok({ node_id: `PR_${p.number}`, state: p.state === 'OPEN' ? 'open' : 'closed', merged: p.state === 'MERGED', title: p.title, head: { sha: p.headRefOid }, base: { ref: p.baseRefName }, changed_files: p.changedFiles, additions: p.additions, deletions: p.deletions, mergeable: true })
    }
    return no(404, `fake: ${method} ${rest}`)
  }

  /** What changed between two versions of the files, as the REST API describes each file. */
  private changes(before: Map<string, string>, after: Map<string, string>) {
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
  private account(method: string, path: string, body: any): { status: number; body?: any } | null {
    const ok = (b: any = null, status = b === null ? 204 : 200) => ({ status, body: b }), me = this.me
    let x: RegExpExecArray | null
    if (path === '/user' && method === 'PATCH') { Object.assign(me.profile, body); return ok({}) }
    if (path === '/user/social_accounts') {
      if (method === 'POST') me.socials.push(...body.account_urls)
      if (method === 'DELETE') me.socials = me.socials.filter(u => !body.account_urls.includes(u))
      return method === 'DELETE' ? ok() : ok(me.socials.map(url => ({ provider: 'generic', url })))
    }
    if (path === '/user/emails') return ok(me.emails)
    if (path === '/user/email/visibility') { me.emails[0].visibility = body.visibility; return ok(me.emails) }
    if (path === '/user/starred') return ok([...me.starred].map(full_name => ({ full_name, language: 'Go', stargazers_count: 42, pushed_at: this.now() })))
    if ((x = /^\/user\/starred\/(.+)$/.exec(path))) { if (method === 'GET') return me.starred.has(x[1]) ? ok() : { status: 404, body: {} }; method === 'PUT' ? me.starred.add(x[1]) : me.starred.delete(x[1]); return ok() }
    if (path === '/user/followers') return ok(me.followers.map(login => ({ login })))
    if (path === '/user/following') return ok([...me.following].map(login => ({ login })))
    if ((x = /^\/user\/following\/(.+)$/.exec(path))) { method === 'PUT' ? me.following.add(x[1]) : me.following.delete(x[1]); return ok() }
    if (path === '/user/orgs') return ok(me.orgs)
    if (path === `/users/${this.login}/orgs`) return ok(me.publicOrgs)
    if (path === '/user/memberships/orgs') return ok(me.orgInvites)
    if (path === '/user/repository_invitations') return ok(me.repoInvites)
    if ((x = /^\/user\/repository_invitations\/(\d+)$/.exec(path))) {
      const it = me.repoInvites.find(i => i.id === Number(x![1]))
      if (!it) return { status: 404, body: { message: 'Not Found' } }
      me.repoInvites = me.repoInvites.filter(i => i !== it)
      if (method === 'PATCH') this.addRepo(it.repository.full_name, { files: { 'README.md': '# Joined' } })
      return ok()
    }
    if (path === '/notifications' && method === 'GET') return ok(me.notifications)
    if (path === '/notifications' && method === 'PUT') { me.notifications = []; return { status: 205 } }
    if ((x = /^\/notifications\/threads\/(\d+)(\/subscription)?$/.exec(path))) {
      const n = me.notifications.find(n => n.id === x![1])
      if (x[2]) { me.muted.push(x[1]); return ok({ ignored: body.ignored }) }
      if (method === 'GET') return n ? ok(n) : { status: 404, body: {} }
      me.notifications = me.notifications.filter(o => o !== n)
      return { status: method === 'PATCH' ? 205 : 204 }
    }
    if ((x = /^\/search\/(\w+)$/.exec(path))) { me.searched.push(this.query); return ok({ total_count: (me.found[x[1]] ?? []).length, items: me.found[x[1]] ?? [] }) }
    if ((x = /^\/repos\/([^/]+\/[^/]+)\/forks$/.exec(path))) { const name = `${this.login}/${body.name ?? x[1].split('/')[1]}`; this.addRepo(name); return ok({ full_name: name, html_url: `https://github.com/${name}` }) }
    if ((x = /^\/repos\/([^/]+\/[^/]+)\/subscription$/.exec(path))) {
      if (method === 'GET') return me.watching[x[1]] ? ok(me.watching[x[1]]) : { status: 404, body: {} }
      if (method === 'PUT') me.watching[x[1]] = body; else delete me.watching[x[1]]
      return ok({})
    }
    if (path === '/user/packages') return ok(me.packages.splice(0))
    if (path === '/gists' && method === 'GET') return ok(me.gists.map(g => ({ ...g, files: Object.fromEntries(Object.entries<any>(g.files).map(([k, { content: _, ...f }]) => [k, f])) })))
    const fileOf = (filename: string, content: string) => ({ filename, language: /\.md$/.test(filename) ? 'Markdown' : 'TypeScript', size: content.length, content })
    if (path === '/gists') {
      const g = { id: `g${me.gists.length + 1}`, description: body.description, public: body.public, html_url: 'https://gist.github.com/g', updated_at: this.now(), files: Object.fromEntries(Object.entries<any>(body.files).map(([n, f]) => [n, fileOf(n, f.content)])) as any }
      me.gists.unshift(g); return ok(g, 201)
    }
    if ((x = /^\/gists\/(.+)$/.exec(path))) {
      const g = me.gists.find(g => g.id === x![1])
      if (!g) return { status: 404, body: { message: 'Not Found' } }
      if (method === 'DELETE') { me.gists = me.gists.filter(y => y !== g); return ok() }
      if (method === 'PATCH') {
        if (body.description !== undefined) g.description = body.description
        for (const [n, f] of Object.entries<any>(body.files ?? {})) {
          const was = g.files[n]
          delete g.files[n]
          if (f) g.files[f.filename ?? n] = fileOf(f.filename ?? n, f.content ?? was.content)
        }
      }
      return ok(g)
    }
    // A rename (PATCH with a name) is the repo's own route, below.
    if ((x = /^\/repos\/([^/]+\/[^/]+)(\/topics)?$/.exec(path)) && method !== 'GET' && !(method === 'PATCH' && !x[2] && body?.name)) {
      const now = (me.settings[x[1].toLowerCase()] ??= {})
      if (now.archived && body.archived !== false) return { status: 403, body: { message: 'Repository was archived so is read-only.' } }
      Object.assign(now, x[2] ? { topics: body.names } : body)
      return ok({})
    }
    return null
  }

  private graphql({ query, variables }: any) {
    const data = (d: any) => ({ status: 200, body: { data: d } })
    if (/AutoMerge\(/.test(query)) { for (const r of this.repos.values()) if (/enable/.test(query)) this.more(r.name).autoMerge[variables.id] = variables.method; else delete this.more(r.name).autoMerge[variables.id]; return data({ ok: {} }) }
    // Discussions
    const said = (list: any[]) => list.map(c => ({ createdAt: this.now(), isAnswer: false, viewerCanMarkAsAnswer: true, author: { login: this.login }, ...c, replies: { nodes: (c.replies ?? []).map((r: any) => ({ createdAt: this.now(), author: { login: this.login }, ...r })) } }))
    const every = Object.values(this.extra).flatMap(e => e.discussions)
    if (/discussions\(first|discussion\(number/.test(query)) {
      const e = this.more(`${variables.owner}/${variables.name}`)
      const full = (d: any) => ({ id: `D_${d.number}`, closed: false, isAnswered: d.thread.some((c: any) => c.isAnswer), upvoteCount: 0, url: '', updatedAt: this.now(), createdAt: this.now(), author: { login: this.login }, ...d, category: { name: d.category, isAnswerable: d.category === 'Q&A' }, comments: { totalCount: d.thread.length }, thread: { nodes: said(d.thread) } })
      if (variables.number) { const d = e.discussions.find(d => d.number === variables.number); return data({ repository: { discussion: d ? full(d) : null } }) }
      return data({ repository: { id: 'R_1', hasDiscussionsEnabled: true, discussionCategories: { nodes: ['General', 'Q&A'].map(name => ({ id: `C_${name}`, name, isAnswerable: name === 'Q&A' })) }, discussions: { pageInfo: { hasNextPage: false }, nodes: e.discussions.map(full) } } })
    }
    if (/createDiscussion\(/.test(query)) { const i = variables.input, e = Object.values(this.extra).at(-1)!; const d = { number: 100 + every.length, title: i.title, body: i.body, category: i.categoryId.slice(2), thread: [] }; e.discussions.unshift(d); return data({ createDiscussion: { discussion: { number: d.number, url: '' } } }) }
    if (/addDiscussionComment\(/.test(query)) {
      const i = variables.input, d = every.find(d => `D_${d.number}` === i.discussionId), c = { id: `DC_${++this.n}`, body: i.body }
      if (i.replyToId) (d.thread.find((c: any) => c.id === i.replyToId).replies ??= []).push(c); else d.thread.push(c)
      return data({ addDiscussionComment: { comment: { id: c.id, url: '' } } })
    }
    if (/arkDiscussionCommentAsAnswer/.test(query)) { for (const c of every.flatMap(d => d.thread)) if (c.id === variables.id) c.isAnswer = /\{mark/.test(query); return data({ ok: {} }) }
    if (/(close|reopen)Discussion\(/.test(query)) { every.find(d => `D_${d.number}` === variables.id).closed = /closeDiscussion/.test(query); return data({ ok: {} }) }
    // Boards: one field with choices, one with text.
    const fields = { nodes: [{ id: 'F_title', name: 'Title', dataType: 'TITLE' }, { id: 'F_status', name: 'Status', dataType: 'SINGLE_SELECT', options: ['Todo', 'In Progress', 'Done'].map(name => ({ id: `O_${name}`, name, color: 'GRAY' })) }, { id: 'F_note', name: 'Note', dataType: 'TEXT' }] }
    const itemOf = (id: string) => Object.entries(this.boards).flatMap(([b, v]) => v.items.map(i => ({ b, i }))).find(x => x.i.id === id)
    if (/ProjectV2Item\{id project/.test(query)) { const x = itemOf(variables.id); return data({ node: x ? { id: x.i.id, project: { id: x.b, title: this.boards[x.b].title, fields }, content: { title: x.i.title } } : null }) }
    if (/\.\.\. on ProjectV2\{/.test(query)) {
      const b = this.boards[variables.id]
      return data({ node: b ? { id: variables.id, title: b.title, url: '', closed: false, viewerCanUpdate: true, fields, items: { totalCount: b.items.length, pageInfo: { hasNextPage: false }, nodes: b.items.map(i => ({ id: i.id, isArchived: false,
        content: i.repo ? { __typename: 'Issue', title: i.title, number: i.number, url: `https://github.com/${i.repo}/issues/${i.number}`, state: 'OPEN', repository: { nameWithOwner: i.repo }, assignees: { nodes: [] } } : { __typename: 'DraftIssue', title: i.title },
        fieldValues: { nodes: [...(i.status ? [{ name: i.status, field: { name: 'Status' } }] : []), ...(i.note ? [{ text: i.note, field: { name: 'Note' } }] : [])] } })) } } : null })
    }
    if (/updateProjectV2ItemFieldValue|clearProjectV2ItemFieldValue/.test(query)) { const i = variables.input, it = itemOf(i.itemId)!.i; if (i.fieldId === 'F_status') it.status = i.value?.singleSelectOptionId.slice(2); else it.note = i.value?.text; return data({ ok: {} }) }
    if (/addProjectV2DraftIssue|addProjectV2ItemById/.test(query)) {
      const id = `PVTI_${++this.n}`
      this.boards[variables.board].items.push({ id, ...(variables.title ? { title: variables.title } : { title: `#${variables.content}`, repo: 'octo/app', number: 1 }) })
      return data({ addProjectV2DraftIssue: { projectItem: { id } }, addProjectV2ItemById: { item: { id } } })
    }
    if (/deleteProjectV2Item/.test(query)) { const b = this.boards[variables.board]; b.items = b.items.filter(i => i.id !== variables.item); return data({ ok: {} }) }
    if (/viewer\{id\}/.test(query)) return data({ viewer: { id: 'U_1' } })
    if (/createProjectV2\(/.test(query)) { const id = `PVT_${++this.n}`; this.boards[id] = { title: variables.title, items: [] }; this.me.boards.push({ id, number: 1, title: variables.title, url: '', closed: false, public: false, updatedAt: this.now(), items: { totalCount: 0 } }); return data({ createProjectV2: { projectV2: { id, url: '' } } }) }
    if (/updateProjectV2\(/.test(query)) { const i = variables.input; if (i.title) this.boards[i.projectId].title = i.title; return data({ ok: {} }) }
    if (/changeUserStatus/.test(query)) { const i = variables.input; this.me.status = i.emoji || i.message || i.limitedAvailability ? { emoji: i.emoji, emojiHTML: `<div>${i.emoji ?? ''}</div>`, message: i.message, indicatesLimitedAvailability: i.limitedAvailability, expiresAt: i.expiresAt } : null; return { status: 200, body: { data: { changeUserStatus: { status: this.me.status } } } } }
    if (/viewer\{status/.test(query)) return { status: 200, body: { data: { viewer: { status: this.me.status } } } }
    if (/viewer\{projectsV2/.test(query)) return { status: 200, body: { data: { viewer: { projectsV2: { nodes: this.me.boards } } } } }
    if (/viewer\{pronouns/.test(query)) return { status: 200, body: { data: { viewer: { pronouns: '', starredRepositories: { totalCount: this.me.starred.size }, pinnedItems: { nodes: this.me.pins } } } } }
    if (/resolveReviewThread|unresolveReviewThread/.test(query)) {
      this.resolved[variables.id] = !/unresolve/.test(query)
      return { status: 200, body: { data: { ok: { thread: { isResolved: this.resolved[variables.id] } } } } }
    }
    if (/convertPullRequestToDraft|markPullRequestReadyForReview/.test(query)) {
      const n = Number(String(variables.id).replace('PR_', ''))
      for (const r of this.repos.values()) { const p = r.pulls.find(p => p.number === n); if (p) p.isDraft = /convertPullRequestToDraft/.test(query) }
      return { status: 200, body: { data: { ok: { pullRequest: { isDraft: true } } } } }
    }
    if (String(query).includes('contributionsCollection')) {
      // The year asked for, or the one that ends today, in weeks that start on Sunday. There are two whole years before this one.
      const end = variables.to ? Date.parse(variables.to) : Date.now(), length = variables.to ? Math.round((end - Date.parse(variables.from)) / 86_400_000) : 365
      const days = Array.from({ length }, (_, i) => {
        const d = new Date(end - (length - 1 - i) * 86_400_000), n = (i * 7 + (i % 11) * 5) % 13, count = n < 5 || d.getUTCDay() === 0 ? 0 : n - 4
        return { date: d.toISOString().slice(0, 10), weekday: d.getUTCDay(), contributionCount: count, contributionLevel: ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'][Math.ceil(count / 2)] }
      })
      const weeks: any[] = []
      for (const d of days) { if (!weeks.length || d.weekday === 0) weeks.push({ contributionDays: [] }); weeks[weeks.length - 1].contributionDays.push(d) }
      const totals = { totalCommitContributions: 812, totalPullRequestContributions: 64, totalIssueContributions: 21, totalPullRequestReviewContributions: 37 }, year = new Date().getUTCFullYear()
      return { status: 200, body: { data: { viewer: { login: this.login, thisYear: totals, contributionsCollection: { ...totals, contributionYears: [year, year - 1, year - 2],
        contributionCalendar: { totalContributions: days.reduce((sum, d) => sum + d.contributionCount, 0), weeks } } } } } }
    }
    const repo = this.repos.get(`${variables.owner}/${variables.name}`.toLowerCase())
    if (!repo) return { status: 200, body: { data: { repository: null }, errors: [{ type: 'NOT_FOUND', message: 'nope' }] } }
    const commits: any[] = []
    for (let s = repo.refs.get('main') ?? null; s; s = repo.commits.get(s)!.parent) {
      const c = repo.commits.get(s)!
      commits.push({ oid: s, message: c.message, url: `https://github.com/${repo.name}/commit/${s}`, committedDate: c.date, author: { name: 'Octo', user: { login: this.login } } })
    }
    const between = (since: string | null, until: string) => commits.filter(c => (!since || Date.parse(c.committedDate) >= Date.parse(since)) && Date.parse(c.committedDate) <= Date.parse(until))
    if (String(query).includes('before:history')) {
      const nodes = between(variables.since, variables.until), from = Number(variables.after ?? 0)
      return { status: 200, body: { data: { repository: { defaultBranchRef: commits.length ? { target: { before: { totalCount: between(null, variables.before).length },
        page: { totalCount: nodes.length, pageInfo: { hasNextPage: nodes.length > from + 100, endCursor: String(from + 100) }, nodes: nodes.slice(from, from + 100) } } } : null } } } }
    }
    const readme = repo.refs.size ? this.files(repo.name)['README.md'] : undefined
    // The GitHub tab's details: the same repo, asked about its history (w0…w11 are weeks).
    const weeks = Object.fromEntries([...String(query).matchAll(/(w\d+):history\(since:"([^"]+)",until:"([^"]+)"\)/g)]
      .map(([, key, since, until]) => [key, { totalCount: commits.filter(c => Date.parse(c.committedDate) >= Date.parse(since) && Date.parse(c.committedDate) <= Date.parse(until)).length }]))
    const ancestors = (sha: string | null | undefined) => { const out = new Set<string>(); for (let s = sha ?? null; s; s = repo.commits.get(s)?.parent ?? null) out.add(s); return out }
    const main = ancestors(repo.refs.get('main'))
    const compare = (sha: string) => { const own = ancestors(sha); return { aheadBy: [...main].filter(s => !own.has(s)).length, behindBy: [...own].filter(s => !main.has(s)).length } }
    const state = !repo.checks.length ? null : repo.checks.some(c => c.conclusion === 'FAILURE') ? 'FAILURE' : 'SUCCESS'
    return { status: 200, body: { data: { viewer: { login: this.login }, repository: {
      nameWithOwner: repo.name, description: 'A repo', url: `https://github.com/${repo.name}`, isPrivate: repo.private, isArchived: false, viewerPermission: repo.canPush ? 'ADMIN' : 'READ', stargazerCount: 12, pushedAt: this.now(),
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
}
