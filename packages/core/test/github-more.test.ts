import { describe, expect, it } from 'vitest'
import { agentTools, toolList } from '../../../tests/support/agentTools'
import { runRepoAction } from '@devflow/core/actions/repoActions'
import * as safety from '@devflow/core/github/safety'
import * as work from '@devflow/core/github/work'
import { client, ctx, db, project } from '../../../tests/support/helpers'

const tools = agentTools({ openPage: () => {} })
const agent = { name: 'Claude', session: 's' }
const call = (name: string, input: unknown) => tools.find(t => t.name === name)!.run(input, agent) as Promise<any>
const act = (name: string, input: Record<string, unknown>) => runRepoAction(name, input, 'octo') as Promise<any>
/** Ask as an agent; the request that then waits for the person. */
const asked = async (tool: string, action: string, input: object) => {
  void call(tool, { changes: [{ action, input }] }).catch(() => {})
  await expect.poll(async () => (await db.approvals.toArray()).length).toBe(1)
  const [a] = await db.approvals.toArray()
  await db.approvals.update(a.id, { status: 'denied' })
  return a
}
const note = (id: string, title: string, more = {}) => ({ id, unread: true, reason: 'mention', updated_at: '2026-01-01T00:00:00Z', repository: { full_name: 'ana/shop' }, subject: { title, type: 'PullRequest', url: 'https://api.github.com/repos/ana/shop/pulls/7' }, ...more })
const found = (number: number, title: string) => ({ number, title, state: 'open', repository_url: 'https://api.github.com/repos/ana/shop', user: { login: 'ana' }, labels: [{ name: 'bug', color: 'f00' }], comments: 2, html_url: 'u', updated_at: '2026-01-01T00:00:00Z' })

describe('what waits for the person', () => {
  it('reads notifications with the page each is about, and finishes or mutes them', async () => {
    ctx.gh.me.notifications = [note('1', 'Fix the cart'), note('2', 'v2', { subject: { title: 'v2', type: 'Release', url: null } }), note('3', 'Noise')]
    expect((await work.notifications(1, false, client())).items.map(n => [n.number, n.url])).toEqual([[7, 'https://github.com/ana/shop/pull/7'], [null, 'https://github.com/ana/shop/releases'], [7, 'https://github.com/ana/shop/pull/7']])
    await act('account.notification.read', { ids: ['1'] }); await act('account.notification.mute', { id: '3' })
    expect([ctx.gh.me.notifications.map(n => n.id), ctx.gh.me.muted]).toEqual([['2'], ['3']])
    await act('account.notification.clear', {})
    expect(ctx.gh.me.notifications).toEqual([])
  })
  it('finds the person’s own issues and pull requests in every repo, and searches', async () => {
    ctx.gh.me.found = { issues: [found(7, 'Cart')], code: [{ path: 'src/a.ts', html_url: 'u', repository: { full_name: 'ana/shop' }, text_matches: [{ fragment: 'const a = 1' }] }] }
    expect((await work.mine('pr', 'review', 'open', 1, client())).items[0]).toMatchObject({ repo: 'ana/shop', number: 7, author: 'ana', state: 'open' })
    expect(ctx.gh.me.searched[0]).toContain('is:pr is:open archived:false review-requested:@me')
    expect((await work.search('code', 'a', 1, client())).items).toEqual([{ repo: 'ana/shop', path: 'src/a.ts', url: 'u', lines: ['const a = 1'] }])
  })
  it('works a board: adds, moves by name, says which choices there are, takes off', async () => {
    ctx.gh.boards.PVT_1 = { title: 'Launch', items: [{ id: 'PVTI_a', title: 'Ship it', repo: 'octo/app', number: 3, status: 'Todo' }] }
    await act('account.board.set', { item: 'PVTI_a', value: 'done' })
    const { result } = await act('account.board.add', { board: 'PVT_1', title: 'A draft' })
    const b = await work.board('PVT_1', client())
    expect([work.columnsOf(b)?.name, b.items.map(i => [i.kind, i.title, i.values.Status])]).toEqual(['Status', [['issue', 'Ship it', 'Done'], ['draft', 'A draft', undefined]]])
    await expect(act('account.board.set', { item: 'PVTI_a', value: 'Nope' })).rejects.toThrow(/Todo, In Progress, Done/)
    await act('account.board.remove', { item: result.item })
    expect(ctx.gh.boards.PVT_1.items).toHaveLength(1)
  })
  it('watches and forks', async () => {
    await act('account.watch', { repo: 'ana/shop', watching: 'ignore' }); await act('account.star', { repo: 'ana/shop' })
    expect(await safety.standing('ana/shop', client())).toEqual({ starred: true, watching: 'ignore' })
    await act('account.watch', { repo: 'ana/shop', watching: 'default' }); await act('account.fork', { repo: 'ana/shop', name: 'mine' })
    expect([ctx.gh.me.watching, !!ctx.gh.repo('octo/mine')]).toEqual([{}, true])
  })
})

describe('the rest of a repo', () => {
  const setup = async () => { ctx.gh.addRepo('octo/app', { files: { 'a.md': 'a' } }); return { p: await project({ repo: 'octo/app' }), side: ctx.gh.more('octo/app') } }
  it('shows the worst alert first, names what is off, and never gives the secret', async () => {
    const { p, side } = await setup()
    side.alerts = {
      dependabot: [{ number: 1, state: 'open', security_advisory: { severity: 'low', summary: 'Slow' }, dependency: { package: { name: 'x' } }, created_at: '1' }, { number: 2, state: 'open', security_advisory: { severity: 'critical', summary: 'Bad' }, dependency: {}, created_at: '1' }],
      'secret-scanning': [{ number: 1, state: 'resolved', resolution: 'revoked', secret_type: 'token', secret: 'ghp_verysecret', created_at: '1' }],
    }
    const a = await safety.alerts('octo/app', client())
    expect([a.items.map(x => [x.kind, x.number, x.open]), Object.keys(a.off)]).toEqual([[['dependency', 2, true], ['dependency', 1, true], ['secret', 1, false]], ['code']])
    expect(JSON.stringify(await call('repo_read', { projectId: p.id, what: 'alerts' }))).not.toContain('ghp_')
    await act('alert.close', { projectId: p.id, kind: 'dependency', number: 2, reason: 'wont_fix' })
    expect(side.alerts.dependabot[1]).toMatchObject({ state: 'dismissed', dismissed_reason: 'tolerable_risk' })
    await act('alert.reopen', { projectId: p.id, kind: 'dependency', number: 2 })
    expect(side.alerts.dependabot[1].state).toBe('open')
    await expect(act('alert.close', { projectId: p.id, kind: 'code', number: 1, reason: 'fixed' })).rejects.toThrow(/closes by itself/)
  })
  it('starts, answers and closes a discussion', async () => {
    const { p, side } = await setup()
    const { result } = await act('discussion.open', { projectId: p.id, title: 'How?', body: 'So?', category: 'q&a' })
    const n = result.number
    const c = (await act('discussion.comment', { projectId: p.id, number: n, body: 'Like this' })).result
    await act('discussion.comment', { projectId: p.id, number: n, body: 'Thanks', replyTo: c.id }); await act('discussion.answer', { projectId: p.id, commentId: c.id }); await act('discussion.close', { projectId: p.id, number: n })
    expect(await safety.discussion('octo/app', n, client())).toMatchObject({ category: 'Q&A', answered: true, closed: true, thread: [{ body: 'Like this', answer: true, replies: [{ body: 'Thanks' }] }] })
    await expect(act('discussion.open', { projectId: p.id, title: 'x', body: 'x', category: 'Nope' })).rejects.toThrow(/General, Q&A/)
    expect(side.discussions).toHaveLength(1)
  })
  it('invites, changes an invitation, and removes', async () => {
    const { p, side } = await setup()
    await act('access.set', { projectId: p.id, login: 'ana', access: 'pull' }); await act('access.set', { projectId: p.id, login: 'ana', access: 'push' })
    expect(await safety.collaborators('octo/app', client())).toMatchObject([{ login: 'octo', access: 'admin', invitation: null }, { login: 'ana', access: 'push' }])
    expect(side.asked).toHaveLength(1)
    await act('access.remove', { projectId: p.id, login: 'ana' })
    expect(side.asked).toEqual([])
  })
  it('changes one rule of a branch and sends the others back as they were', async () => {
    const { p, side } = await setup()
    side.rules.main = { required_status_checks: { strict: true, checks: [{ context: 'build', app_id: 15 }] }, enforce_admins: true, required_pull_request_reviews: { required_approving_review_count: 1, require_code_owner_reviews: true }, restrictions: { users: [{ login: 'ana' }], teams: [], apps: [] }, lock_branch: false }
    await act('branch.protect', { projectId: p.id, branch: 'main', reviews: 2 })
    expect(side.rules.main).toMatchObject({ required_status_checks: { strict: true, checks: [{ context: 'build', app_id: 15 }] }, enforce_admins: true, required_pull_request_reviews: { required_approving_review_count: 2, require_code_owner_reviews: true }, restrictions: { users: ['ana'], teams: [], apps: [] }, allow_force_pushes: false })
    await act('branch.unprotect', { projectId: p.id, branch: 'main' })
    expect(await safety.protection('octo/app', 'main', client())).toMatchObject({ on: false })
  })
  it('sets and deletes variables, and merges when ready', async () => {
    const { p, side } = await setup()
    await act('variable.set', { projectId: p.id, name: 'NODE', value: '20' }); await act('variable.set', { projectId: p.id, name: 'NODE', value: '22' })
    side.secrets.push({ name: 'TOKEN', updated_at: '1' })
    expect(await call('repo_read', { projectId: p.id, what: 'variables' })).toEqual({ variables: { NODE: '22' }, secrets: ['TOKEN'] })
    await act('variable.delete', { projectId: p.id, name: 'TOKEN', secret: true })
    expect(side.secrets).toEqual([])
    const pull = ctx.gh.addPull('octo/app', { title: 'X' })
    await act('pr.automerge', { projectId: p.id, number: pull.number, method: 'rebase' })
    expect(Object.values(side.autoMerge)).toEqual(['REBASE'])
  })
})

describe('agents', () => {
  it('are told of every action without a description that gets cut, in a list that stays small', () => {
    const list = toolList(tools)
    for (const t of list) expect(t.description.length, t.name).toBeLessThanOrEqual(2000)
    // About four characters a token, sent with every request. Raise it only for something worth that.
    expect(JSON.stringify(list).length).toBeLessThan(76_200)
    const write = list.find(t => t.name === 'repo_write')!.inputSchema as any
    expect(write.properties.changes.description).toContain('issue.close(number:int, reason?:completed|not_planned|duplicate=completed)')
  })
  it('get the input an action takes when theirs is wrong, before anyone is asked', async () => {
    const p = await project({ repo: 'octo/app' })
    await expect(call('repo_write', { changes: [{ action: 'pr.merge', input: { projectId: p.id } }] })).rejects.toThrow(/number.*It takes pr\.merge\(projectId, number:int/s)
    expect(await db.approvals.count()).toBe(0)
  })
  it('read what waits for the person in few words, and any repo by its name', async () => {
    ctx.gh.addRepo('ana/shop', { files: { 'a.md': 'hello' } })
    ctx.gh.me.notifications = [note('1', 'Fix the cart')]; ctx.gh.me.found = { issues: [found(7, 'Cart')] }
    expect(await call('github_account', { what: 'notifications' })).toEqual({ items: [{ id: '1', repo: 'ana/shop', title: 'Fix the cart', type: 'PullRequest', number: 7, reason: 'mention', at: '2026-01-01T00:00:00Z' }] })
    expect((await call('github_account', { what: 'issues', role: 'assigned' })).items).toEqual([{ repo: 'ana/shop', number: 7, title: 'Cart', state: 'open', author: 'ana', comments: 2, updatedAt: '2026-01-01T00:00:00Z', kind: 'issue', labels: ['bug'] }])
    expect(await call('repo_read', { projectId: 'ana/shop', what: 'file', path: 'a.md' })).toBe('hello')
  })
  it('read one file of a pull request’s diff', async () => {
    const p = await project({ repo: 'octo/app' })
    ctx.gh.addRepo('octo/app', { files: { 'a.md': 'a' } })
    const pull = ctx.gh.addPull('octo/app', { title: 'X' })
    expect(await call('repo_read', { projectId: p.id, what: 'diff', number: pull.number, path: 'src' })).toContain('+new')
    await expect(call('repo_read', { projectId: p.id, what: 'diff', number: pull.number, path: 'nope.ts' })).rejects.toThrow(/doesn’t change nope.ts/)
  })
  it('always ask before someone gets in, a rule goes, or an alert is dismissed, and say it by name', async () => {
    ctx.gh.addRepo('octo/app', { files: { 'a.md': 'a' } })
    const p = await project({ repo: 'octo/app' })
    expect(await asked('repo_write', 'access.set', { projectId: p.id, login: 'eve', access: 'admin' })).toMatchObject({ always: true, items: [{ title: 'Give eve access to octo/app', details: [{ text: 'Admin' }] }] })
    expect(ctx.gh.more('octo/app').asked).toEqual([])
  })
  it('say which board item they want to move', async () => {
    ctx.gh.boards.PVT_1 = { title: 'Launch', items: [{ id: 'PVTI_a', title: 'Ship it', status: 'Todo' }] }
    expect((await asked('github_account_write', 'account.board.set', { item: 'PVTI_a', value: 'Done' })).items[0]).toMatchObject({ title: 'Set Status to Done for “Ship it”', details: [{ text: 'Launch' }] })
    expect(ctx.gh.boards.PVT_1.items[0].status).toBe('Todo')
  })
})
