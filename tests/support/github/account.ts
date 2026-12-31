import { FakeGitHub } from '../fakeGitHub'
import type { Answer } from './types'

/** The signed-in person’s own account. */
export function account(hub: FakeGitHub, method: string, path: string, body: any): Answer | null {
  const ok = (b: any = null, status = b === null ? 204 : 200) => ({ status, body: b }), me = hub.me
  let x: RegExpExecArray | null
  if (path === '/user' && method === 'PATCH') { Object.assign(me.profile, body); return ok({}) }
  if (path === '/user/social_accounts') {
    if (method === 'POST') me.socials.push(...body.account_urls)
    if (method === 'DELETE') me.socials = me.socials.filter(u => !body.account_urls.includes(u))
    return method === 'DELETE' ? ok() : ok(me.socials.map(url => ({ provider: 'generic', url })))
  }
  if (path === '/user/emails') return ok(me.emails)
  if (path === '/user/email/visibility') { me.emails[0].visibility = body.visibility; return ok(me.emails) }
  if (path === '/user/starred') return ok([...me.starred].map(full_name => ({ full_name, language: 'Go', stargazers_count: 42, pushed_at: hub.now() })))
  if ((x = /^\/user\/starred\/(.+)$/.exec(path))) { if (method === 'GET') return me.starred.has(x[1]) ? ok() : { status: 404, body: {} }; method === 'PUT' ? me.starred.add(x[1]) : me.starred.delete(x[1]); return ok() }
  if (path === '/user/followers') return ok(me.followers.map(login => ({ login })))
  if (path === '/user/following') return ok([...me.following].map(login => ({ login })))
  if ((x = /^\/user\/following\/(.+)$/.exec(path))) { method === 'PUT' ? me.following.add(x[1]) : me.following.delete(x[1]); return ok() }
  if (path === '/user/orgs') return ok(me.orgs)
  if (path === `/users/${hub.login}/orgs`) return ok(me.publicOrgs)
  if (path === '/user/memberships/orgs') return ok(me.orgInvites)
  if (path === '/user/repository_invitations') return ok(me.repoInvites)
  if ((x = /^\/user\/repository_invitations\/(\d+)$/.exec(path))) {
    const it = me.repoInvites.find(i => i.id === Number(x![1]))
    if (!it) return { status: 404, body: { message: 'Not Found' } }
    me.repoInvites = me.repoInvites.filter(i => i !== it)
    if (method === 'PATCH') hub.addRepo(it.repository.full_name, { files: { 'README.md': '# Joined' } })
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
  if ((x = /^\/search\/(\w+)$/.exec(path))) { me.searched.push(hub.query); return ok({ total_count: (me.found[x[1]] ?? []).length, items: me.found[x[1]] ?? [] }) }
  if ((x = /^\/repos\/([^/]+\/[^/]+)\/forks$/.exec(path))) { const name = `${hub.login}/${body.name ?? x[1].split('/')[1]}`; hub.addRepo(name); return ok({ full_name: name, html_url: `https://github.com/${name}` }) }
  if ((x = /^\/repos\/([^/]+\/[^/]+)\/subscription$/.exec(path))) {
    if (method === 'GET') return me.watching[x[1]] ? ok(me.watching[x[1]]) : { status: 404, body: {} }
    if (method === 'PUT') me.watching[x[1]] = body; else delete me.watching[x[1]]
    return ok({})
  }
  if (path === '/user/packages') return ok(me.packages.splice(0))
  if (path === '/gists' && method === 'GET') return ok(me.gists.map(g => ({ ...g, files: Object.fromEntries(Object.entries<any>(g.files).map(([k, { content: _, ...f }]) => [k, f])) })))
  const fileOf = (filename: string, content: string) => ({ filename, language: /\.md$/.test(filename) ? 'Markdown' : 'TypeScript', size: content.length, content })
  if (path === '/gists') {
    const g = { id: `g${me.gists.length + 1}`, description: body.description, public: body.public, html_url: 'https://gist.github.com/g', updated_at: hub.now(), files: Object.fromEntries(Object.entries<any>(body.files).map(([n, f]) => [n, fileOf(n, f.content)])) as any }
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
