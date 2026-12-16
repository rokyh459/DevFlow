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
  /** Check runs on the default branch, in GraphQL's shape. */
  checks: any[]
}

export class FakeGitHub {
  login = 'octo'
  blobs = new Map<string, Buffer>()
  repos = new Map<string, FakeRepo>()
  calls: string[] = []
  /** Run before a ref is moved, to play "someone else pushed first". */
  beforePush: (() => void) | null = null
  /** Run when a blob is downloaded, to play "edited meanwhile". */
  onBlob: (() => Promise<unknown>) | null = null
  now = () => new Date().toISOString()
  private n = 0
  private trees = new Map<string, Map<string, string>>()
  private loose = new Map<string, { tree: string; message: string; parent: string | null }>()

  addRepo(name: string, opts: Partial<Pick<FakeRepo, 'private' | 'canPush'>> & { files?: Record<string, string> } = {}) {
    const repo: FakeRepo = { name, private: opts.private ?? true, canPush: opts.canPush ?? true, branch: 'main', refs: new Map(), commits: new Map(), issues: [], pulls: [], comments: [], releases: [], checks: [] }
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
    const r = await this.handle(init?.method ?? 'GET', u.pathname + u.search, init?.body ? JSON.parse(String(init.body)) : undefined)
    if (r.text !== undefined) return new Response(r.text, { status: r.status, headers: { 'Content-Type': 'text/html' } })
    return new Response(r.status === 204 ? null : JSON.stringify(r.body ?? {}), { status: r.status, headers: { 'Content-Type': 'application/json' } })
  }

  async handle(method: string, url: string, body?: any): Promise<{ status: number; body?: any; text?: string }> {
    const [pathname, query = ''] = url.split('?')
    const q = new URLSearchParams(query)
    this.calls.push(`${method} ${pathname}`)
    const ok = (b: any, status = 200): { status: number; body?: any; text?: string } => ({ status, body: b })
    const no = (status: number, message = 'Not Found'): { status: number; body?: any; text?: string } => ({ status, body: { message } })
    const info = (r: FakeRepo) => ({ full_name: r.name, default_branch: r.branch, private: r.private, permissions: { push: r.canPush }, description: null, pushed_at: this.now() })

    if (pathname === '/login/device/code') return ok({ device_code: 'dev', user_code: 'ABCD-1234', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 0.05 })
    if (pathname === '/login/oauth/access_token') return ok({ access_token: 'gho_fake' })
    if (pathname === '/user') return ok({ login: this.login, name: 'Octo Cat', avatar_url: null })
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
    if (!rest) return ok(info(repo))
    if (rest === '/readme') {
      const md = repo.refs.size ? this.files(repo.name)['README.md'] : undefined
      return md ? { status: 200, text: `<article class="markdown-body">${md.split(/\n{2,}/).map(b => b.startsWith('# ') ? `<h1>${b.slice(2)}</h1>` : `<p>${b}</p>`).join('')}</article>` } : no(404)
    }
    if (method !== 'GET' && !repo.canPush) return no(403, 'Resource not accessible')
    let x: RegExpExecArray | null
    if ((x = /^\/git\/ref\/heads\/(.+)$/.exec(rest))) {
      if (!repo.refs.size) return no(409, 'Git Repository is empty.')
      const sha = repo.refs.get(x[1])
      return sha ? ok({ object: { sha } }) : no(404)
    }
    if ((x = /^\/git\/commits\/(\w+)$/.exec(rest))) return ok({ tree: { sha: `tree-${x[1]}` } })
    if ((x = /^\/git\/trees\/([\w-]+)$/.exec(rest))) return ok({ truncated: false, tree: [...this.trees.get(x[1])!].map(([path, sha]) => ({ path, sha, type: 'blob' })) })
    if ((x = /^\/git\/blobs\/(\w+)$/.exec(rest))) { await this.onBlob?.(); const b = this.blobs.get(x[1]); return b ? ok({ encoding: 'base64', content: b.toString('base64') }) : no(404) }
    if (rest === '/git/blobs') return ok({ sha: this.blob(Buffer.from(body.content, 'base64')) }, 201)
    if (rest === '/git/trees') {
      const next = new Map(this.trees.get(body.base_tree)!)
      for (const e of body.tree) {
        if (e.sha === null) { if (!next.delete(e.path)) return no(422, 'GitRPC::BadObjectState') } else next.set(e.path, e.sha ?? this.blob(Buffer.from(e.content)))
      }
      const sha = `tree-t${++this.n}`
      this.trees.set(sha, next)
      return ok({ sha }, 201)
    }
    if (rest === '/git/commits') { const sha = `k${++this.n}`; this.loose.set(sha, { tree: body.tree, message: body.message, parent: body.parents[0] }); return ok({ sha }, 201) }
    if (rest === '/git/refs') {
      const name = body.ref.replace('refs/heads/', '')
      if (repo.refs.has(name)) return no(422, 'Reference already exists')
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
    if (rest === '/contributors') return repo.commits.size ? ok([{ login: this.login, avatar_url: null, html_url: `https://github.com/${this.login}`, contributions: repo.commits.size }]) : { status: 204 }
    if (rest === '/commits') {
      const out = []
      for (let s = repo.refs.get('main') ?? null; s; s = repo.commits.get(s)!.parent) {
        const c = repo.commits.get(s)!
        if (c.files.get(q.get('path')!) !== (c.parent ? repo.commits.get(c.parent)!.files.get(q.get('path')!) : undefined)) out.push({ sha: s, commit: { message: c.message, author: { date: c.date } } })
      }
      return ok(out)
    }
    if (rest === '/issues') { const i = this.addIssue(repo.name, { title: body.title, body: body.body, labels: { nodes: (body.labels ?? []).map((name: string) => ({ name, color: 'cccccc' })) } }); return ok({ number: i.number, title: i.title, html_url: i.url }, 201) }
    if ((x = /^\/issues\/(\d+)\/comments$/.exec(rest))) { if (method === 'GET') return ok(repo.comments.filter(c => c.number === Number(x![1])).map((c, i) => ({ id: i + 1, user: { login: this.login }, body: c.body, created_at: this.now() })));
      repo.comments.push({ number: Number(x[1]), body: body.body }); return ok({ html_url: 'https://github.com/c' }, 201) }
    if ((x = /^\/issues\/(\d+)$/.exec(rest))) {
      const i = [...repo.issues, ...repo.pulls].find(i => i.number === Number(x![1]))
      if (!i) return no(404)
      if (method === 'GET') return ok({ number: i.number, title: i.title, body: i.body })
      if (body.state === 'closed') Object.assign(i, { state: 'CLOSED', stateReason: body.state_reason === 'not_planned' ? 'NOT_PLANNED' : 'COMPLETED', closedAt: this.now() })
      if (body.state === 'open') Object.assign(i, { state: 'OPEN', closedAt: null })
      if (body.title) i.title = body.title
      return ok({ number: i.number, html_url: i.url })
    }
    if (rest === '/pulls') { const p = this.addPull(repo.name, { title: body.title, body: body.body, headRefName: body.head, baseRefName: body.base, isDraft: body.draft }); return ok({ number: p.number, html_url: p.url }, 201) }
    if ((x = /^\/pulls\/(\d+)(\/merge)?$/.exec(rest))) {
      const p = repo.pulls.find(p => p.number === Number(x![1]))
      if (!p) return no(404)
      if (x[2]) {
        if (body.sha !== p.headRefOid) return no(409, 'Head branch was modified. Review and try the merge again.')
        Object.assign(p, { state: 'MERGED', mergedAt: this.now() })
        return ok({ merged: true, sha: 'merged' })
      }
      return ok({ state: p.state === 'OPEN' ? 'open' : 'closed', merged: p.state === 'MERGED', title: p.title, head: { sha: p.headRefOid }, base: { ref: p.baseRefName }, changed_files: p.changedFiles, additions: p.additions, deletions: p.deletions, mergeable: true })
    }
    return no(404, `fake: ${method} ${rest}`)
  }

  private graphql({ query, variables }: any) {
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
