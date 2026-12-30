import { type Routes, no, ok } from './types'

/** Who may do what in a repo: alerts, people, rules, variables, and its numbers. */
export const settingsRoutes: Routes = (hub, { repo, method, rest, body }) => {
  const side = hub.more(repo.name)
  let y: RegExpExecArray | null
  if ((y = /^\/(dependabot|code-scanning|secret-scanning)\/alerts(?:\/(\d+))?$/.exec(rest))) {
    const list = side.alerts[y[1]]
    if (!list) return no(403, `${y[1]} is disabled for hub repository.`)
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
    const i = { id: ++hub.n, invitee: { login: y[1] }, permissions: body.permission }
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
    if (method === 'POST') { side[kind].push({ ...body, updated_at: hub.now() }); return ok({}, 201) }
    if (!y[2]) return ok({ total_count: side[kind].length, [kind]: side[kind] })
    if (!it) return no(404)
    if (method === 'DELETE') side[kind] = side[kind].filter(o => o !== it); else if (method === 'PATCH') Object.assign(it, body)
    return method === 'GET' ? ok(it) : { status: 204 }
  }
  if (/^\/pulls\/\d+\/files$/.test(rest)) return ok([{ filename: 'src/cart.ts', status: 'modified', additions: 1, deletions: 1, sha: 's', patch: '@@ -1,1 +1,1 @@\n-old\n+new' }])
  if ((y = /^\/traffic\/(.+)$/.exec(rest))) return ok(y[1] === 'views' ? { count: 40, uniques: 8, views: [] } : y[1] === 'clones' ? { count: 5, uniques: 2, clones: [] } : y[1] === 'popular/referrers' ? [{ referrer: 'news.example', count: 12 }] : [])
  if (rest === '/readme') {
    const md = repo.refs.size ? hub.files(repo.name)['README.md'] : undefined
    return md ? { status: 200, text: `<article class="markdown-body">${md.split(/\n{2,}/).map(b => b.startsWith('# ') ? `<h1>${b.slice(2)}</h1>` : `<p>${b}</p>`).join('')}</article>` } : no(404)
  }
  return null
}
