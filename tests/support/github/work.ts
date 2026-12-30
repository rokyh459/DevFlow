import { type Routes, no, ok } from './types'

/** Issues, pull requests, labels, milestones and runs. */
export const workRoutes: Routes = (hub, { repo, method, rest, body }) => {
  let x: RegExpExecArray | null
  if ((x = /^\/pulls\/(\d+)\/update-branch$/.exec(rest))) {
    const p = repo.pulls.find(p => p.number === Number(x![1]))
    if (!p) return no(404)
    if (body.expected_head_sha && body.expected_head_sha !== p.headRefOid) return no(422, 'expected head sha didn’t match current head ref.')
    return ok({ message: 'Updating pull request branch.' }, 202)
  }
  if ((x = /^\/pulls\/(\d+)\/requested_reviewers$/.exec(rest))) {
    if (hub.refuseReviewers) return no(422, 'Reviews may only be requested from collaborators.')
    const n = Number(x[1]), now = new Set(repo.reviewers.get(n) ?? [])
    for (const r of body.reviewers ?? []) method === 'DELETE' ? now.delete(r) : now.add(r)
    repo.reviewers.set(n, [...now])
    const p = repo.pulls.find(p => p.number === n)
    if (p) p.reviewRequests = { nodes: [...now].map(login => ({ requestedReviewer: { login } })) }
    return ok({})
  }
  if (rest === '/labels' && method === 'POST') { if (repo.labels.some(l => l.name === body.name)) return no(422, 'Validation Failed: name already_exists'); repo.labels.push({ name: body.name, color: body.color, description: body.description ?? '' }); return ok({}, 201) }
  if (rest === '/labels') return ok(repo.labels)
  if (/^\/assignees(\?|$)/.test(rest)) return ok([hub.login, 'marisol-k', 'ana'].map(login => ({ login })))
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
  if (rest === '/issues') { const i = hub.addIssue(repo.name, { title: body.title, body: body.body, assignees: { nodes: (body.assignees ?? []).map((login: string) => ({ login })) }, milestone: body.milestone ?? null, labels: { nodes: (body.labels ?? []).map((name: string) => ({ name, color: 'cccccc' })) } }); return ok({ number: i.number, title: i.title, html_url: i.url }, 201) }
  if ((x = /^\/issues\/(\d+)\/comments$/.exec(rest))) { if (method === 'GET') return ok(repo.comments.filter(c => c.number === Number(x![1])).map((c, i) => ({ id: i + 1, user: { login: hub.login }, body: c.body, created_at: hub.now() })));
    repo.comments.push({ number: Number(x[1]), body: body.body }); return ok({ html_url: 'https://github.com/c' }, 201) }
  if ((x = /^\/issues\/(\d+)$/.exec(rest))) {
    const i = [...repo.issues, ...repo.pulls].find(i => i.number === Number(x![1]))
    if (!i) return no(404)
    if (method === 'GET') return ok({ number: i.number, title: i.title, body: i.body })
    if (body.state === 'closed') Object.assign(i, { state: 'CLOSED', stateReason: body.state_reason === 'not_planned' ? 'NOT_PLANNED' : 'COMPLETED', closedAt: hub.now() })
    if (body.state === 'open') Object.assign(i, { state: 'OPEN', closedAt: null })
    if (body.title) i.title = body.title
    if (body.labels) i.labels = { nodes: body.labels.map((name: string) => ({ name, color: repo.labels.find(l => l.name === name)?.color ?? 'cccccc' })) }
    if (body.assignees) i.assignees = { nodes: body.assignees.map((login: string) => ({ login })) }
    if (body.milestone !== undefined) i.milestone = body.milestone
    return ok({ number: i.number, html_url: i.url })
  }
  if (rest === '/pulls') { const p = hub.addPull(repo.name, { title: body.title, body: body.body, headRefName: body.head, baseRefName: body.base, isDraft: body.draft }); return ok({ number: p.number, html_url: p.url }, 201) }
  if ((x = /^\/pulls\/(\d+)(\/merge)?$/.exec(rest))) {
    const p = repo.pulls.find(p => p.number === Number(x![1]))
    if (!p) return no(404)
    if (x[2]) {
      if (body.sha !== p.headRefOid) return no(409, 'Head branch was modified. Review and try the merge again.')
      Object.assign(p, { state: 'MERGED', mergedAt: hub.now() })
      const head = repo.refs.get(p.headRefName) // one made by DevFlow has real files
      if (head) hub.record(repo, p.baseRefName, repo.commits.get(head)!.files, p.title, repo.refs.get(p.baseRefName) ?? null)
      return ok({ merged: true, sha: 'merged' })
    }
    if (method === 'PATCH') { if (body.title) p.title = body.title; if (body.body !== undefined) p.body = body.body; if (body.base) p.baseRefName = body.base; return ok({ number: p.number }) }
    return ok({ node_id: `PR_${p.number}`, state: p.state === 'OPEN' ? 'open' : 'closed', merged: p.state === 'MERGED', title: p.title, head: { sha: p.headRefOid }, base: { ref: p.baseRefName }, changed_files: p.changedFiles, additions: p.additions, deletions: p.deletions, mergeable: true })
  }
  return null
}
