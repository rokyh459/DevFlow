import { describe, expect, it } from 'vitest'
import { undoRun } from '@devflow/core/actions/registry'
import { decideApproval, requestRepoActions, runRepoAction, waitForApproval } from '@devflow/core/actions/repoActions'
import { listGrants, setGrants } from '@devflow/core/actions/repo/grants'
import { refreshRepo } from '@devflow/core/github/automation'
import { ctx, db, execute, getTask, project, task } from '../../../tests/support/helpers'
import { REPO, setup } from './support/github'

const later = (ms = 1000) => new Date(Date.now() + ms).toISOString()

describe('tasks follow GitHub', () => {
  it('branch → In Progress, PR → In Review, merge → Done', async () => {
    const { refresh } = await setup()
    ctx.gh.push(REPO, { 'a.ts': '1' }, 'wip', 'df-1-login')
    expect(await refresh()).toMatchObject({ status: 'In Progress' })
    const pr = ctx.gh.addPull(REPO, { title: 'Login', headRefName: 'df-1-login', createdAt: later() })
    const t = await refresh()
    expect(t.status).toBe('In Review')
    expect(t.links.map(l => l.kind).sort()).toEqual(['branch', 'pr'])
    Object.assign(pr, { state: 'MERGED', mergedAt: later(2000) })
    expect(await refresh()).toMatchObject({ status: 'Done' })
  })
  it('applies an event once, so a manual change and an undo both stick', async () => {
    const { t, refresh } = await setup()
    const pr = ctx.gh.addPull(REPO, { title: 'DF-1 Login', createdAt: later() })
    await refresh()
    await execute('task.update', { id: t.id, status: 'Todo' })
    expect((await refresh()).status).toBe('Todo')
    Object.assign(pr, { state: 'MERGED', mergedAt: later(2000) })
    await refresh()
    const run = (await db.runs.orderBy('at').reverse().toArray()).find(r => r.summary.includes('to Done'))!
    expect(run.summary).toBe(`Moved “Login” to Done: PR #1 was merged`)
    await undoRun(run.id)
    expect((await refresh()).status).toBe('Todo')
  })
  it('waits for every linked PR', async () => {
    const { refresh } = await setup()
    const a = ctx.gh.addPull(REPO, { title: 'DF-1 one', createdAt: later() })
    const b = ctx.gh.addPull(REPO, { title: 'DF-1 two', createdAt: later() })
    await refresh()
    Object.assign(a, { state: 'MERGED', mergedAt: later(2000) })
    expect((await refresh()).status).toBe('In Review')
    Object.assign(b, { state: 'CLOSED', closedAt: later(3000) })
    expect((await refresh()).status).toBe('Done')
  })
  it('a PR closed without merging goes back to In Progress; a draft is In Progress', async () => {
    const { refresh } = await setup()
    const a = ctx.gh.addPull(REPO, { title: 'DF-1', createdAt: later(), isDraft: true })
    expect((await refresh()).status).toBe('In Progress')
    Object.assign(a, { isDraft: false, updatedAt: later(1500) })
    expect((await refresh()).status).toBe('In Review')
    Object.assign(a, { state: 'CLOSED', closedAt: later(2000) })
    expect((await refresh()).status).toBe('In Progress')
  })
  it('links the past without acting on it, and passing mentions without moving', async () => {
    ctx.gh.addRepo(REPO, { files: { a: '1' } })
    ctx.gh.addPull(REPO, { title: 'DF-1 old', state: 'MERGED', mergedAt: '2020-01-01T00:00:00Z', createdAt: '2020-01-01T00:00:00Z' })
    const p = await project({ repo: REPO }), t = await task(p.id, 'Login')
    await refreshRepo(p)
    expect(await getTask(t.id)).toMatchObject({ status: 'Todo', links: [{ kind: 'pr', ref: '1' }] })
    ctx.gh.addPull(REPO, { title: 'Other', body: 'Follow-up to DF-1', state: 'MERGED', mergedAt: later(), createdAt: later() })
    await refreshRepo(p)
    expect((await getTask(t.id)).status).toBe('Todo')
    ctx.gh.addPull(REPO, { title: 'Other', body: 'Closes DF-1', state: 'MERGED', mergedAt: later(), createdAt: later() })
    await refreshRepo(p)
    expect((await getTask(t.id)).status).toBe('Done')
  })
  it('follows a linked issue, and does nothing when automation is off', async () => {
    const { p, t, refresh } = await setup({ automation: false })
    const i = ctx.gh.addIssue(REPO, { title: 'Bug' })
    await execute('task.link', { id: t.id, link: { kind: 'issue', repo: REPO, ref: '1' } })
    Object.assign(i, { state: 'CLOSED', stateReason: 'COMPLETED', closedAt: later() })
    expect((await refresh()).status).toBe('Todo')
    await execute('project.update', { id: p.id, automation: true })
    expect((await refresh()).status).toBe('Todo') // already seen while it was off
    ctx.gh.addPull(REPO, { title: 'DF-1', createdAt: later() })
    expect((await refresh()).status).toBe('In Review')
  })
})

describe('permission', () => {
  const who = { agent: 'Claude Code', session: 's' }
  const comment = (projectId: string, body = 'hi') => ({ action: 'issue.comment', input: { projectId, number: 1, body } })
  const ask = async (...items: { action: string; input: unknown }[]) => {
    const r = await requestRepoActions(items, who)
    if (r.state !== 'waiting') throw new Error('should wait')
    return r.approvalId
  }
  const ready = async () => { await setGrants([]); const s = await setup(); ctx.gh.addIssue(REPO, { title: 'Bug' }); await s.refresh(); return s }
  const sent = () => ctx.gh.repo(REPO).comments.length

  it('does nothing until allowed, then once', async () => {
    const { p } = await ready()
    const id = await ask(comment(p.id))
    expect((await db.approvals.get(id))!.items[0]).toMatchObject({ title: 'Comment on #1 “Bug”', details: [{ label: 'Comment', text: 'hi' }] })
    expect(sent()).toBe(0)
    expect((await waitForApproval(id, 1)).status).toBe('waiting')
    expect((await decideApproval(id, 'once')).status).toBe('done')
    expect(sent()).toBe(1)
    await expect(decideApproval(id, 'once')).rejects.toThrow(/already answered/)
    await ask(comment(p.id))
    expect(sent()).toBe(1)
  })
  it('deny and expiry change nothing', async () => {
    const { p } = await ready()
    expect((await decideApproval(await ask(comment(p.id)), 'deny')).status).toBe('denied')
    const id = await ask(comment(p.id))
    await db.approvals.update(id, { expiresAt: '2020-01-01T00:00:00Z' })
    expect((await decideApproval(id, 'once')).status).toBe('expired')
    expect((await waitForApproval(id, 1)).status).toBe('expired')
    expect(sent()).toBe(0)
  })
  it('an hour covers this kind, project and repo only, and ends', async () => {
    const { p } = await ready()
    await decideApproval(await ask(comment(p.id)), 'hour')
    expect((await requestRepoActions([comment(p.id)], who)).state).toBe('done')
    expect(sent()).toBe(2)
    expect((await requestRepoActions([{ action: 'issue.close', input: { projectId: p.id, number: 1 } }], who)).state).toBe('waiting')
    ctx.gh.addRepo('octo/two', { files: { a: '1' } })
    const q = await project({ name: 'Two', repo: 'octo/two' })
    expect((await requestRepoActions([comment(q.id)], who)).state).toBe('waiting')
    await execute('project.update', { id: q.id, repo: null })
    await execute('project.update', { id: p.id, repo: 'octo/two' })
    expect((await requestRepoActions([comment(p.id)], who)).state).toBe('waiting')
    await execute('project.update', { id: p.id, repo: REPO })
    await setGrants((await listGrants()).map(g => ({ ...g, until: Date.now() - 1 })))
    expect((await requestRepoActions([comment(p.id)], who)).state).toBe('waiting')
  })
  it('always asks before merging, deleting, or committing to the default branch', async () => {
    const { p, refresh } = await ready()
    ctx.gh.push(REPO, { b: '1' }, 'x', 'feat')
    ctx.gh.addPull(REPO, { title: 'PR' })
    await refresh()
    const commit = (branch: string, content: string | null = 'x') => ({ action: 'files.commit', input: { projectId: p.id, branch, message: 'm', files: [{ path: 'README.md', content }] } })
    await setGrants(['pr.merge', 'branch.delete', 'files.commit'].map(action => ({ projectId: p.id, repo: REPO, action, until: Date.now() + 1e6 })))
    for (const item of [commit('main'), commit('MAIN'), commit('feat', null), { action: 'pr.merge', input: { projectId: p.id, number: 2 } }, { action: 'branch.delete', input: { projectId: p.id, name: 'feat' } }]) {
      const id = await ask(item)
      expect((await db.approvals.get(id))!.always).toBe(true)
    }
    expect((await requestRepoActions([commit('feat')], who)).state).toBe('done')
    expect(ctx.gh.files(REPO, 'feat')['README.md']).toBe('x')
    expect(ctx.gh.files(REPO)['README.md']).toBe('# App')
  })
  it('doesn’t merge commits nobody reviewed', async () => {
    const { p, refresh } = await ready()
    const pr = ctx.gh.addPull(REPO, { title: 'PR' })
    await refresh()
    const id = await ask({ action: 'pr.merge', input: { projectId: p.id, number: 2 } })
    pr.headRefOid = 'b'.repeat(40)
    expect(await decideApproval(id, 'once')).toMatchObject({ status: 'failed', error: expect.stringMatching(/new commits/) })
    expect(pr.state).toBe('OPEN')
  })
  it('doesn’t act on another repo than the one shown', async () => {
    const { p } = await ready()
    const id = await ask(comment(p.id))
    ctx.gh.addRepo('octo/two', { files: { a: '1' } })
    await execute('project.update', { id: p.id, repo: 'octo/two' })
    expect(await decideApproval(id, 'once')).toMatchObject({ status: 'failed' })
    expect(ctx.gh.repo('octo/two').comments).toEqual([])
  })
  it('publishes a doc or task only as it was shown', async () => {
    const { p, t } = await ready()
    await execute('task.update', { id: t.id, description: 'Public text', acceptance: [{ text: 'Works' }] })
    await execute('task.log', { id: t.id, text: 'PRIVATE' })
    const id = await ask({ action: 'task.publish', input: { projectId: p.id, taskId: t.id } })
    expect(JSON.stringify(await db.approvals.get(id))).not.toContain('PRIVATE')
    await execute('task.update', { id: t.id, description: 'Changed after asking' })
    expect(await decideApproval(id, 'once')).toMatchObject({ status: 'failed', error: expect.stringMatching(/changed since it was shown/) })
    const again = await decideApproval(await ask({ action: 'task.publish', input: { projectId: p.id, taskId: t.id } }), 'once')
    expect(again.status).toBe('done')
    expect((await getTask(t.id)).links.some(l => l.kind === 'issue')).toBe(true)
  })
  it('a person’s own click needs no approval', async () => {
    const { p } = await ready()
    const doc = (await execute('doc.create', { projectId: p.id, title: 'The Plan', body: 'Hello' })).result
    const r = await runRepoAction('doc.publish', { projectId: p.id, docId: doc.id }, 'octo')
    expect(r.result).toMatchObject({ path: 'docs/the-plan.md' })
    const branch = ctx.gh.repo(REPO).pulls[0].headRefName
    expect(ctx.gh.files(REPO, branch)['docs/the-plan.md']).toBe('# The Plan\n\nHello\n')
    expect(await db.approvals.count()).toBe(0)
  })
  it('creates and connects a repo', async () => {
    const p = await project({ name: 'Fresh' })
    await runRepoAction('repo.create', { projectId: p.id, name: 'fresh' }, 'octo')
    expect((await db.projects.get(p.id))!.repo).toBe('octo/fresh')
    expect(ctx.gh.repo('octo/fresh').private).toBe(true)
  })
  it('gives a project a new repo in place of its own when the person asks, not when an agent does', async () => {
    const p = await project({ name: 'Moved' })
    await runRepoAction('repo.create', { projectId: p.id, name: 'first' }, 'octo')
    await expect(requestRepoActions([{ action: 'repo.create', input: { projectId: p.id, name: 'second' } }], { agent: 'Claude Code', session: 's' })).rejects.toThrow('already connected')
    await runRepoAction('repo.create', { projectId: p.id, name: 'second' }, 'octo')
    expect((await db.projects.get(p.id))!.repo).toBe('octo/second')
  })
})
