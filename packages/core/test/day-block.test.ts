import { describe, expect, it } from 'vitest'
import '@devflow/core/actions/work'
import { blockAt, blockOf, byBlock } from '@devflow/core/model/dayBlock'
import { db, execute, getTask, project, task } from '../../../tests/support/helpers'

const DAY = '2099-01-01'

describe('day blocks', () => {
  it('start and end on the hour', () => {
    const at = { '00:00': 'early', '07:59': 'early', '08:00': 'morning', '11:59': 'morning', '12:00': 'midday', '14:00': 'afternoon', '17:00': 'evening', '20:59': 'evening', '21:00': 'night', '23:59': 'night' }
    for (const [time, block] of Object.entries(at)) expect(blockAt(time), time).toBe(block)
  })
  it('come from the time of a task from before there were blocks', () => {
    expect(blockOf({ dueTime: '15:00' })).toBe('afternoon')
    expect(blockOf({ dueTime: null })).toBeNull()
  })
  it('group a day in its order: any time last, by time and then the most urgent', () => {
    const t = (name: string, over: object) => ({ name, dueTime: null, dueBlock: null, priority: 'None' as const, order: 0, ...over })
    const groups = byBlock([t('whenever', {}), t('dinner', { dueBlock: 'evening' }), t('plain', { dueBlock: 'morning' }), t('urgent', { dueBlock: 'morning', priority: 'Urgent' }), t('ten', { dueTime: '10:00' }), t('nine', { dueTime: '09:00' })])
    expect(groups.map(g => [g.block, g.tasks.map(x => x.name)])).toEqual([['morning', ['nine', 'ten', 'urgent', 'plain']], ['evening', ['dinner']], [null, ['whenever']]])
  })
})

describe('the block of a task', () => {
  it('needs a due date, and goes with it', async () => {
    const p = await project()
    await expect(task(p.id, 'x', { dueBlock: 'morning' })).rejects.toThrow(/needs a due date/)
    const t = await task(p.id, 'x', { dueDate: DAY, dueBlock: 'morning' })
    expect(t.dueBlock).toBe('morning')
    await execute('task.update', { id: t.id, dueDate: null })
    expect(await getTask(t.id)).toMatchObject({ dueDate: null, dueBlock: null })
  })
  it('follows the time, and lets go of a time that is not in it', async () => {
    const p = await project()
    const t = await task(p.id, 'x', { dueDate: DAY, dueBlock: 'morning' })
    const set = async (patch: object) => { await execute('task.update', { id: t.id, ...patch }); const { dueTime, dueBlock } = await getTask(t.id); return [dueTime, dueBlock] }
    expect(await set({ dueTime: '15:00' })).toEqual(['15:00', 'afternoon'])
    expect(await set({ dueBlock: 'afternoon' })).toEqual(['15:00', 'afternoon'])
    expect(await set({ title: 'y' })).toEqual(['15:00', 'afternoon'])
    expect(await set({ dueBlock: 'evening' })).toEqual([null, 'evening'])
    expect(await set({ dueTime: '09:00' })).toEqual(['09:00', 'morning'])
    expect(await set({ dueTime: null })).toEqual([null, 'morning'])
    expect(await set({ dueTime: '09:00' })).toEqual(['09:00', 'morning'])
    expect(await set({ dueBlock: null })).toEqual([null, null])
  })
  it('is not written on a task that never had one', async () => {
    const p = await project()
    expect(await task(p.id, 'x', { dueDate: DAY })).not.toHaveProperty('dueBlock')
  })
  it('goes on with a task that repeats, and into a roadmap', async () => {
    const p = await project()
    const t = await task(p.id, 'Water', { dueDate: DAY, dueBlock: 'night', repeat: { every: 1, unit: 'day' } })
    await execute('task.update', { id: t.id, status: 'Done' })
    expect((await db.tasks.toArray()).find(x => x.id !== t.id)).toMatchObject({ dueDate: '2099-01-02', dueBlock: 'night' })
    await execute('roadmap.apply', { projectId: p.id, phases: [{ title: 'P', milestones: [{ title: 'M', tasks: [{ title: 'A', dueDate: DAY, dueTime: '15:00' }] }] }] })
    expect((await db.tasks.toArray()).find(x => x.title === 'A')).toMatchObject({ dueTime: '15:00', dueBlock: 'afternoon' })
  })
})
