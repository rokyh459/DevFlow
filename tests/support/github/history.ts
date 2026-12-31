import { type Routes, ok, no } from './types'

/** What happened to the code: contributors, commits, comparisons, tags and releases. */
export const historyRoutes: Routes = (hub, { repo, method, rest, q, body }) => {
  let x: RegExpExecArray | null
  if (rest === '/stats/contributors') {
    if (!repo.commits.size) return ok([])
    // A made-up but steady history: three people over 40 weeks, so the charts have something to show.
    const end = Math.floor(Date.parse(hub.now()) / 604_800_000) * 604_800, people = [hub.login, 'marisol-k', 'dev-ana']
    return ok(people.map((login, p) => ({
      author: { login, avatar_url: null }, total: 0,
      weeks: Array.from({ length: 40 }, (_, i) => { const c = (i * (p + 3) + p * 7) % (6 - p) + (p === 0 ? 2 : 0); return { w: end - (39 - i) * 604_800, c, a: c * (40 + p * 25), d: c * (12 + p * 6) } }),
    })).map(x => ({ ...x, total: x.weeks.reduce((n, w) => n + w.c, 0) })))
  }
  if (rest === '/languages') return ok({ TypeScript: 52_000, CSS: 9_000, HTML: 2_400, Shell: 800, Dockerfile: 300 })
  if (rest === '/contributors') return repo.commits.size ? ok([{ login: hub.login, avatar_url: null, html_url: `https://github.com/${hub.login}`, contributions: repo.commits.size }]) : { status: 204 }
  if (rest === '/commits') {
    const out = []
    const from = q.get('sha'), path = q.get('path')
    for (let s = (from && (repo.refs.get(from) ?? repo.tags.get(from) ?? from)) || (repo.refs.get('main') ?? null); s && repo.commits.has(s); s = repo.commits.get(s)!.parent) {
      const c = repo.commits.get(s)!
      if (!path || c.files.get(path) !== (c.parent ? repo.commits.get(c.parent)!.files.get(path) : undefined)) out.push({ sha: s, commit: { message: c.message, author: { name: 'Octo', date: c.date } }, author: { login: hub.login } })
    }
    const per = Number(q.get('per_page') ?? 30), page = Number(q.get('page') ?? 1)
    return ok(q.has('per_page') ? out.slice((page - 1) * per, page * per) : out)
  }
  if ((x = /^\/commits\/(\w+)$/.exec(rest))) {
    const sha = repo.refs.get(x[1]) ?? x[1], c = repo.commits.get(sha)
    if (!c) return no(404)
    const files = hub.changes(c.parent ? repo.commits.get(c.parent)!.files : new Map(), c.files)
    return ok({ sha, html_url: `https://github.com/${repo.name}/commit/${sha}`, commit: { message: c.message, author: { name: 'Octo', date: c.date } }, author: { login: hub.login },
      parents: c.parent ? [{ sha: c.parent }] : [], stats: { additions: files.reduce((n, f) => n + f.additions, 0), deletions: files.reduce((n, f) => n + f.deletions, 0) }, files })
  }
  if ((x = /^\/compare\/(.+)\.\.\.(.+)$/.exec(rest))) {
    const ancestors = (s: string | null | undefined) => { const out: string[] = []; for (let c = s ?? null; c; c = repo.commits.get(c)?.parent ?? null) out.push(c); return out }
    const b = ancestors(repo.refs.get(x[1])), h = ancestors(repo.refs.get(x[2]))
    if (!b.length || !h.length) return no(404)
    const ahead = h.filter(c => !b.includes(c)), behind = b.filter(c => !h.includes(c))
    return ok({ status: ahead.length && behind.length ? 'diverged' : ahead.length ? 'ahead' : behind.length ? 'behind' : 'identical', ahead_by: ahead.length, behind_by: behind.length, html_url: '',
      commits: ahead.map(sha => ({ sha, commit: { message: repo.commits.get(sha)!.message, author: { date: repo.commits.get(sha)!.date } } })),
      files: hub.changes(repo.commits.get(b[0])!.files, repo.commits.get(h[0])!.files) })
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
      draft: !!body.draft, prerelease: !!body.prerelease, html_url: `https://github.com/${repo.name}/releases/tag/${body.tag_name}`, author: { login: hub.login }, created_at: hub.now(), published_at: body.draft ? null : hub.now(), assets: [] }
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
  return null
}
