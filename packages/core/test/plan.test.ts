import { describe, expect, it } from 'vitest'
import { undoRun } from '@devflow/core/actions/registry'
import { buildPlan, findCycle, isReady, progressOf, rankReady } from '@devflow/core/model/plan'
import { db, execute, getTask, project, task } from '../../../tests/support/helpers'

describe('the plan', () => {
  it('refuses tasks that wait for each other', async () => {
    const p = await project()
    const a = await task(p.id, 'A'), b = await task(p.id, 'B', { blockedBy: [a.id] }), c = await task(p.id, 'C', { blockedBy: [b.id] })
    await expect(execute('task.update', { id: a.id, blockedBy: [c.id] })).rejects.toThrow(/wait for each other/)
    await expect(execute('task.update', { id: a.id, blockedBy: [a.id] })).rejects.toThrow(/wait for each other/)
    expect(findCycle('z', ['a'], new Map([['a', { blockedBy: ['b'] }], ['b', { blockedBy: ['a'] }]]))).toBeNull()
  })
  it('knows what is ready', async () => {
    const p = await project()
    const a = await task(p.id, 'A'), b = await task(p.id, 'B', { blockedBy: [a.id], priority: 'Urgent' })
    const byId = async () => new Map((await db.tasks.toArray()).map(t => [t.id, t]))
    expect(isReady(b, await byId())).toBe(false)
    await execute('task.update', { id: a.id, status: 'Done' })
    expect(isReady(b, await byId())).toBe(true)
    const c = await task(p.id, 'C')
    expect(rankReady([c, b], [], [])[0].id).toBe(b.id)
  })
  it('weighs progress by size, counts subtasks inside their parent, and ignores cancelled work', async () => {
    const p = await project()
    const big = await task(p.id, 'Big', { size: 'XL' })
    await task(p.id, 'Small', { size: 'XS', status: 'Done' })
    await task(p.id, 'Dropped', { status: 'Cancelled' })
    expect(progressOf(await db.tasks.toArray())).toEqual({ done: 1, total: 2, percent: 11 })
    await task(p.id, 'Half', { parentId: big.id, status: 'Done' })
    await task(p.id, 'Other half', { parentId: big.id })
    expect(progressOf(await db.tasks.toArray()).percent).toBe(56)
  })
  it('a task reopened after its subtasks were finished takes progress back', async () => {
    const p = await project()
    const a = await task(p.id, 'A')
    await task(p.id, 'B')
    await task(p.id, 'Part', { parentId: a.id, status: 'Done' })
    const percent = async () => progressOf(await db.tasks.toArray()).percent
    await execute('task.update', { id: a.id, status: 'Done' })
    expect(await percent()).toBe(50)
    await execute('task.reopen', { id: a.id })
    expect(await percent()).toBe(25)
  })
  it('subtasks follow their parent', async () => {
    const p = await project(), q = await project({ name: 'Q' })
    const m = (await execute('milestone.create', { projectId: p.id, title: 'M' })).result
    const parent = await task(p.id, 'Parent')
    const child = await task(p.id, 'Child', { parentId: parent.id })
    expect(child.projectId).toBe(p.id)
    await execute('task.update', { id: parent.id, milestoneId: m.id })
    expect((await getTask(child.id)).milestoneId).toBe(m.id)
    await execute('task.update', { id: parent.id, projectId: q.id })
    expect(await getTask(child.id)).toMatchObject({ projectId: q.id, milestoneId: null, aliases: ['DF-2'] })
    await expect(execute('task.update', { id: parent.id, parentId: child.id })).rejects.toThrow(/subtask of itself/)
  })
})

describe('roadmap.apply', () => {
  const plan = (projectId: string) => ({
    projectId,
    phases: [
      { title: 'Build', goal: 'It works', milestones: [{ title: 'Core', finishLine: 'Tests pass', tasks: [
        { ref: 'db', title: 'Database', size: 'L', acceptance: ['Migrates'] },
        { ref: 'api', title: 'API', blockedBy: ['db'], subtasks: [{ title: 'Routes' }] },
      ] }] },
      { title: 'Launch', milestones: [{ title: 'Beta', tasks: [{ title: 'Announce', blockedBy: ['api'] }] }] },
    ],
  })
  it('writes everything at once and undoes it at once', async () => {
    const p = await project()
    const r = await execute('roadmap.apply', plan(p.id))
    expect(r.summary).toBe('Planned “Dev Flow”: added 2 phases, 2 milestones, 4 tasks')
    const tasks = await db.tasks.toArray()
    expect(tasks.map(t => t.number).sort()).toEqual([1, 2, 3, 4])
    const view = buildPlan(await db.phases.toArray(), await db.milestones.toArray(), tasks, '2026-01-01')
    expect(view.map(x => [x.phase?.title, x.milestones[0].tasks.length])).toEqual([['Build', 3], ['Launch', 1]])
    expect(tasks.find(t => t.title === 'API')!.blockedBy).toEqual([r.result.refs.db])
    await undoRun(r.runId!)
    expect((await db.tasks.toArray()).every(t => t.deletedAt)).toBe(true)
    expect((await db.phases.toArray()).every(t => t.deletedAt)).toBe(true)
  })
  it('writes nothing when one part is wrong', async () => {
    const p = await project()
    const bad = plan(p.id)
    bad.phases[1].milestones[0].tasks[0].blockedBy = ['nope']
    await expect(execute('roadmap.apply', bad)).rejects.toThrow(/“nope”/)
    expect(await db.phases.count()).toBe(0)
    const loop = plan(p.id);
    (loop.phases[0].milestones[0].tasks[0] as any).blockedBy = ['api']
    await expect(execute('roadmap.apply', loop)).rejects.toThrow(/wait for each other/)
    expect(await db.tasks.count()).toBe(0)
  })
  it('updates what has an id and adds the rest', async () => {
    const p = await project()
    await execute('roadmap.apply', plan(p.id))
    const phase = (await db.phases.toArray()).find(x => x.title === 'Build')!
    await execute('roadmap.apply', { projectId: p.id, phases: [{ id: phase.id, title: 'Make', milestones: [{ title: 'Extra' }] }] })
    expect((await db.phases.get(phase.id))).toMatchObject({ title: 'Make', goal: 'It works' })
    expect((await db.milestones.where('phaseId').equals(phase.id).toArray()).map(m => m.title)).toEqual(['Core', 'Extra'])
  })
})

describe('working on tasks', () => {
  const agent = (session: string, actor = 'Claude Code') => ({ via: 'agent' as const, actor, session })
  it('claims, logs, hands off and finishes', async () => {
    const p = await project()
    const t = await task(p.id, 'Login', { acceptance: [{ text: 'Works' }] })
    const r = await execute('task.start', { id: t.id }, agent('s1'))
    expect(r.result).toMatchObject({ key: 'DF-1', branch: 'df-1-login' })
    await expect(execute('task.start', { id: t.id }, agent('s2', 'Codex'))).rejects.toThrow(/Claude Code is already working/)
    await execute('task.log', { id: t.id, text: 'Half way' }, agent('s1'))
    await execute('task.handoff', { id: t.id, done: 'Form', next: 'API' }, agent('s1'))
    expect((await getTask(t.id)).claim).toBeNull()
    await execute('task.start', { id: t.id }, agent('s2', 'Codex'))
    await expect(execute('task.finish', { id: t.id, summary: 'ok' }, agent('s2'))).rejects.toThrow(/Not finished yet: Works/)
    await execute('task.finish', { id: t.id, summary: 'ok', acceptanceMet: true }, agent('s2', 'Codex'))
    expect(await getTask(t.id)).toMatchObject({ status: 'Done', claim: null, acceptance: [{ text: 'Works', done: true }], updatedBy: 'Codex' })
    expect((await db.notes.toArray()).map(n => n.kind)).toEqual(['progress', 'handoff', 'progress'])
  })
  it('a claim lapses after two quiet hours', async () => {
    const p = await project(), t = await task(p.id, 'Login')
    await execute('task.start', { id: t.id }, agent('s1'))
    await db.tasks.update(t.id, { claim: { agent: 'A', session: 's1', at: new Date(Date.now() - 2.1 * 3_600_000).toISOString() } })
    await execute('task.start', { id: t.id }, agent('s2'))
    expect((await getTask(t.id)).claim?.session).toBe('s2')
  })
})
