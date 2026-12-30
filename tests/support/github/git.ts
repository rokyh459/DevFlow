import { type Routes, ok, no } from './types'

/** A repo’s code: branches, blobs, trees, commits and files. */
export const gitRoutes: Routes = async (hub, { repo, method, rest, q, body }) => {
  let x: RegExpExecArray | null
  if (rest === '/branches' && method === 'GET') return ok([...repo.refs.keys()].map(name => ({ name })))
  if ((x = /^\/git\/ref\/heads\/(.+)$/.exec(rest))) {
    if (!repo.refs.size) return no(409, 'Git Repository is empty.')
    const sha = repo.refs.get(x[1])
    return sha ? ok({ object: { sha } }) : no(404)
  }
  if ((x = /^\/git\/commits\/(\w+)$/.exec(rest))) return ok({ tree: { sha: `tree-${x[1]}` } })
  if ((x = /^\/git\/trees\/(.+)$/.exec(rest))) {
    const files = hub.trees.get(x[1]) ?? hub.trees.get(`tree-${repo.refs.get(x[1]) ?? repo.tags.get(x[1]) ?? x[1]}`)
    if (!files) return no(404)
    return ok({ truncated: false, tree: [...files].map(([path, sha]) => ({ path, sha, type: 'blob', mode: hub.modes[path] ?? '100644', size: hub.blobs.get(sha)?.length ?? 0 })) })
  }
  if ((x = /^\/git\/blobs\/(\w+)$/.exec(rest))) { await hub.onBlob?.(); const b = hub.blobs.get(x[1]); return b ? ok({ encoding: 'base64', content: b.toString('base64') }) : no(404) }
  if (rest === '/git/blobs') return ok({ sha: hub.blob(Buffer.from(body.content, 'base64')) }, 201)
  if (rest === '/git/trees') {
    const next = new Map(body.base_tree ? hub.trees.get(body.base_tree)! : [])
    for (const e of body.tree) {
      if (e.mode && e.mode !== '100644') hub.modes[e.path] = e.mode
      if (e.sha === null) { if (!next.delete(e.path)) return no(422, 'GitRPC::BadObjectState') } else next.set(e.path, e.sha ?? hub.blob(Buffer.from(e.content)))
    }
    const sha = `tree-t${++hub.n}`
    hub.trees.set(sha, next)
    return ok({ sha }, 201)
  }
  if (rest === '/git/commits') { const sha = `k${++hub.n}`; hub.loose.set(sha, { tree: body.tree, message: body.message, parent: body.parents[0] ?? null }); return ok({ sha }, 201) }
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
    const c = hub.loose.get(body.sha)
    if (c) {
      hub.trees.set(`tree-${body.sha}`, hub.trees.get(c.tree)!)
      repo.commits.set(body.sha, { files: hub.trees.get(c.tree)!, message: c.message, date: hub.now(), parent: c.parent })
    }
    repo.refs.set(name, body.sha)
    return ok({}, 201)
  }
  if ((x = /^\/git\/refs\/heads\/(.+)$/.exec(rest))) {
    if (method === 'DELETE') { repo.refs.delete(x[1]); return { status: 204 } }
    const hook = hub.beforePush
    hub.beforePush = null
    hook?.()
    const c = hub.loose.get(body.sha)!
    if (repo.refs.get(x[1]) !== c.parent) return no(422, 'Update is not a fast forward')
    hub.trees.set(`tree-${body.sha}`, hub.trees.get(c.tree)!)
    repo.commits.set(body.sha, { files: hub.trees.get(c.tree)!, message: c.message, date: hub.now(), parent: c.parent })
    repo.refs.set(x[1], body.sha)
    return ok({})
  }
  if ((x = /^\/contents\/(.+)$/.exec(rest))) {
    if (method === 'PUT') { hub.push(repo.name, { [x[1]]: Buffer.from(body.content, 'base64') }, body.message, body.branch); return ok({}, 201) }
    const at = q.get('ref') ?? repo.branch
    const sha = repo.commits.get(repo.refs.get(at) ?? at)?.files.get(x[1])
    return sha ? ok({ type: 'file', sha, encoding: 'base64', content: hub.blobs.get(sha)!.toString('base64') }) : no(404)
  }
  return null
}
