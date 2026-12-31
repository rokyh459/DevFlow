import { describe, expect, it } from 'vitest'
import '@devflow/core/actions/importData'
import { missingFrom, readExport } from '@devflow/core/actions/importData'
import { undoRun } from '@devflow/core/actions/registry'
import { captureParts } from '@devflow/core/model/capture'
import { carry, nextDue, repeatText } from '@devflow/core/model/repeat'
import { ENTITY_META, ENTITY_TYPES } from '@devflow/core/model/schemas'
import { clearOldTrash, setTrashDays } from '@devflow/core/storage/trash'
import { serializeRecord } from '@devflow/core/sync/files'
import { db, execute, getTask, newDevice, project, task } from '../../../tests/support/helpers'

const exported = async () => {
  const out: Record<string, unknown> = { format: 'devflow-export', version: 3 }
  for (const t of ENTITY_TYPES) out[ENTITY_META[t].table] = await db.entityTable(t).toArray()
  out.files = await db.files.toArray()
  return JSON.stringify(out)
}

describe('reopening a task', () => {
  it('goes back to the status it had, the person’s own one too', async () => {
    const p = await project()
    const own = (await execute('status.create', { title: 'Testing', for: 'task', base: 'In Progress', color: '#4f6ef7' })).result
    const t = await task(p.id, 'A', { status: 'In Progress', customStatus: own.id })
    await execute('task.update', { id: t.id, status: 'Done' })
    expect(await getTask(t.id)).toMatchObject({ status: 'Done', customStatus: null })
    await execute('task.reopen', { id: t.id })
    expect(await getTask(t.id)).toMatchObject({ status: 'In Progress', customStatus: own.id, completedAt: null, doneFrom: null })
  })
  it('falls back to Todo when nothing is known, or the status is gone', async () => {
    const p = await project()
    const t = await task(p.id, 'A', { status: 'Done' })
    await execute('task.reopen', { id: t.id })
    expect((await getTask(t.id)).status).toBe('Todo')
    const own = (await execute('status.create', { title: 'Testing', for: 'task', base: 'In Review', color: '#4f6ef7' })).result
    await execute('task.update', { id: t.id, customStatus: own.id })
    await execute('task.update', { id: t.id, status: 'Done' })
    await execute('status.delete', { id: own.id })
    await execute('task.reopen', { id: t.id })
    expect(await getTask(t.id)).toMatchObject({ status: 'In Review', customStatus: null })
  })
  it('leaves the backup file of a task that was never finished as it was', async () => {
    const t = await task((await project()).id, 'A')
    expect(serializeRecord('task', await getTask(t.id))).not.toMatch(/doneFrom|repeat/)
  })
})

describe('repeating tasks', () => {
  it('finds the next day, past missed ones and through short months', () => {
    expect(nextDue('2026-12-21', { every: 1, unit: 'week' }, '2026-12-22')).toBe('2026-12-28')
    expect(nextDue('2026-12-01', { every: 1, unit: 'week' }, '2026-12-22')).toBe('2026-12-29')
    expect(nextDue('2026-12-30', { every: 2, unit: 'day' }, '2026-12-22')).toBe('2027-01-01')
    const r = { every: 1, unit: 'month' as const }
    const feb = nextDue('2027-01-31', r, '2027-01-31')
    expect(feb).toBe('2027-02-28')
    expect(nextDue(feb, carry(r, '2027-01-31'), '2027-02-28')).toBe('2027-03-31')
    expect(nextDue('2028-02-29', { every: 1, unit: 'year' }, '2028-03-01')).toBe('2029-02-28')
    expect(repeatText({ every: 2, unit: 'week' })).toBe('Every 2 weeks')
  })
  it('makes the next one when finished, once, and hands it the rule', async () => {
    const p = await project()
    const t = await task(p.id, 'Water', { dueDate: '2099-01-01', dueTime: '09:00', labels: ['home'], acceptance: [{ text: 'All pots', done: true }], repeat: { every: 1, unit: 'week' } })
    const { summary, runId } = await execute('task.update', { id: t.id, status: 'Done' })
    expect(summary).toMatch(/The next one is due/)
    const [next] = (await db.tasks.toArray()).filter(x => x.id !== t.id)
    expect(next).toMatchObject({ title: 'Water', status: 'Todo', dueDate: '2099-01-08', dueTime: '09:00', labels: ['home'], number: 2, repeat: { every: 1, unit: 'week' }, acceptance: [{ text: 'All pots', done: false }] })
    expect((await getTask(t.id)).repeat).toBeNull()
    await undoRun(runId!)
    expect(await getTask(t.id)).toMatchObject({ status: 'Todo', repeat: { every: 1, unit: 'week' } })
    expect((await getTask(next.id)).deletedAt).toBeTruthy()
  })
  it('takes the next one back when the task is reopened, unless someone worked on it', async () => {
    const p = await project()
    const t = await task(p.id, 'Water', { dueDate: '2099-01-01', repeat: { every: 1, unit: 'week' } })
    await execute('task.update', { id: t.id, status: 'Done' })
    await execute('task.reopen', { id: t.id })
    expect((await getTask(t.id)).repeat).toEqual({ every: 1, unit: 'week' })
    expect((await db.tasks.toArray()).filter(x => !x.deletedAt)).toHaveLength(1)
    await execute('task.update', { id: t.id, status: 'Done' })
    const next = (await db.tasks.toArray()).find(x => !x.deletedAt && x.id !== t.id)!
    await execute('note.create', { taskId: next.id, projectId: p.id, body: 'Mine' })
    await execute('task.reopen', { id: t.id })
    expect((await getTask(next.id)).deletedAt).toBeNull()
    expect((await getTask(t.id)).repeat).toBeNull()
  })
  it('can be finished when its milestone is gone', async () => {
    const p = await project()
    const m = (await execute('milestone.create', { projectId: p.id, title: 'M' })).result
    const t = await task(p.id, 'A', { milestoneId: m.id, repeat: { every: 1, unit: 'day' } })
    await db.milestones.update(m.id, { deletedAt: new Date().toISOString() })
    await execute('task.update', { id: t.id, status: 'Done' })
    expect((await db.tasks.toArray()).filter(x => !x.deletedAt)).toHaveLength(2)
  })
})

describe('capture', () => {
  it('keeps short text as the title and loses nothing of long text', () => {
    expect(captureParts('  Fix the\tlogin  ')).toEqual({ title: 'Fix the login' })
    const long = `This is the first sentence. ${'And more words after it '.repeat(20)}`.trim()
    expect(captureParts(long)).toEqual({ title: 'This is the first sentence.', description: long })
    const words = 'word '.repeat(100).trim()
    const cut = captureParts(words)
    expect(cut.title.length).toBeLessThanOrEqual(121)
    expect(cut.description).toBe(words)
    expect(captureParts('First line\n\nSecond')).toEqual({ title: 'First line', description: 'First line\n\nSecond' })
    expect(captureParts('x'.repeat(200)).description).toHaveLength(200)
  })
  it('does so for whoever captures', async () => {
    const text = 'a long thought '.repeat(60)
    const t = (await execute('task.capture', { title: text })).result
    expect(t.title.length).toBeLessThan(130)
    expect(t.description).toBe(text.trim())
  })
})

describe('import', () => {
  it('puts back what is missing, changes nothing that is here, and can be undone', async () => {
    const p = await project()
    const a = await task(p.id, 'A'), b = await task(p.id, 'B')
    const file = (await execute('doc.attach', { projectId: p.id, name: 'a.txt', mime: 'text/plain', data: 'aGk=' })).result
    const text = await exported()
    await execute('task.delete', { id: a.id })
    await execute('trash.empty', {})
    await execute('task.update', { id: b.id, title: 'B, newer' })
    const c = await task(p.id, 'C')
    const parsed = readExport(text)
    expect((await missingFrom(parsed)).count).toBe(1)
    const { runId } = await execute('data.import', { records: parsed.records, files: parsed.files })
    expect((await getTask(a.id)).title).toBe('A')
    expect((await getTask(b.id)).title).toBe('B, newer')
    expect(await getTask(c.id)).toMatchObject({ title: 'C' })
    expect((await execute('data.import', { records: parsed.records, files: parsed.files })).runId).toBeNull()
    await undoRun(runId!)
    expect((await getTask(a.id)).deletedAt).toBeTruthy()

    await newDevice()
    await execute('data.import', { records: parsed.records, files: parsed.files })
    expect(await db.projects.count()).toBe(1)
    expect((await db.files.get(file.id))?.data).toBe('aGk=')
  })
  it('gives a number that was taken since to nobody twice', async () => {
    const p = await project()
    const a = await task(p.id, 'A')
    const parsed = readExport(await exported())
    await execute('task.delete', { id: a.id })
    await execute('trash.empty', {})
    const b = await task(p.id, 'B')
    expect(b.number).toBe(1)
    await execute('data.import', { records: parsed.records, files: [] })
    expect(await getTask(a.id)).toMatchObject({ number: 2, aliases: ['DF-1'] })
  })
  it('refuses other files', () => {
    expect(() => readExport('nope')).toThrow(/JSON/)
    expect(() => readExport('{"a":1}')).toThrow(/isn’t a DevFlow export/)
    expect(() => readExport('{"format":"devflow-export","version":9}')).toThrow(/newer/)
  })
})

describe('Trash', () => {
  it('deletes one thing with what went there with it, and leaves the rest', async () => {
    const p = await project()
    const a = await task(p.id, 'A'), sub = await task(p.id, 'Sub', { parentId: a.id }), b = await task(p.id, 'B')
    await execute('task.delete', { id: a.id })
    await execute('task.delete', { id: b.id })
    await execute('trash.empty', { ids: [a.id] })
    expect(await db.tasks.get(a.id)).toBeUndefined()
    expect(await db.tasks.get(sub.id)).toBeUndefined()
    expect(await db.tasks.get(b.id)).toBeTruthy()
  })
  it('clears old things only when asked to', async () => {
    const p = await project()
    const a = await task(p.id, 'A'), b = await task(p.id, 'B')
    await execute('task.delete', { id: a.id })
    await execute('task.delete', { id: b.id })
    await db.tasks.update(a.id, { deletedAt: new Date(Date.now() - 40 * 864e5).toISOString() })
    expect(await clearOldTrash()).toBe(0)
    await setTrashDays(30)
    expect(await clearOldTrash()).toBe(1)
    expect(await db.tasks.get(b.id)).toBeTruthy()
  })
})

describe('files in Google Drive', () => {
  const data = Buffer.alloc(6 * 1024 * 1024).toString('base64')
  it('may be bigger than those in the GitHub backup, and can’t move there then', async () => {
    const p = await project()
    const file = { projectId: p.id, name: 'big.zip', mime: 'application/zip', data }
    await expect(execute('doc.attach', file)).rejects.toThrow(/up to 5 MB/)
    const doc = (await execute('doc.attach', { ...file, store: 'drive', driveId: 'd1' })).result
    await expect(execute('doc.store', { id: doc.id, store: 'github' })).rejects.toThrow(/up to 5 MB/)
  })
})
