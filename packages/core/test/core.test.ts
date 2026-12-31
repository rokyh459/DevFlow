import { describe, expect, it } from 'vitest'
import { undoRun } from '@devflow/core/actions/registry'
import { branchName, keyFromName } from '@devflow/core/model/ids'
import { findTask, search } from '@devflow/core/query'
import { db, execute, getTask, project, task } from '../../../tests/support/helpers'

describe('projects and task numbers', () => {
  it('derives a key, keeps keys unique, and refuses to change one', async () => {
    const a = await project()
    const b = await project()
    expect([a.key, b.key]).toEqual(['DF', 'DF2'])
    expect(keyFromName('42 things')).toBe('P4T')
    await expect(execute('project.update', { id: a.id, key: 'XX' })).rejects.toThrow(/key can’t change/)
  })
  it('numbers tasks per project and never reuses a number', async () => {
    const p = await project()
    const one = await task(p.id, 'One')
    const two = await task(p.id, 'Two')
    expect([one.number, two.number]).toEqual([1, 2])
    await execute('task.delete', { id: two.id })
    expect((await task(p.id, 'Three')).number).toBe(3)
  })
  it('gives an unsorted task a number when it joins a project, and remembers old keys when it moves', async () => {
    const a = await project(), b = await project({ name: 'Other' })
    const t = (await execute('task.capture', { title: 'Idea' })).result
    expect(t.number).toBeNull()
    await execute('task.update', { id: t.id, projectId: a.id })
    await execute('task.update', { id: t.id, projectId: b.id })
    const now = await getTask(t.id)
    expect(now).toMatchObject({ number: 1, projectId: b.id, aliases: ['DF-1'] })
    expect((await findTask('df-1'))?.id).toBe(t.id)
    expect((await findTask('OTH-1'))?.id).toBe(t.id)
  })
  it('keeps notes and docs outside a project until they are put in one, and a task takes its notes along', async () => {
    const a = await project(), b = await project({ name: 'Other' })
    const doc = (await execute('doc.create', { title: 'Loose', format: 'md', body: 'Text' })).result
    expect(doc.projectId).toBeNull()
    await execute('doc.update', { id: doc.id, projectId: a.id })
    await expect(execute('doc.update', { id: doc.id, projectId: b.id })).rejects.toThrow(/can’t move/)
    await expect(execute('doc.update', { id: doc.id, projectId: null })).rejects.toThrow(/can’t move/)

    const t = (await execute('task.capture', { title: 'Idea' })).result
    const note = (await execute('note.create', { taskId: t.id, body: 'Why' })).result
    await expect(execute('note.update', { id: note.id, projectId: a.id })).rejects.toThrow(/belongs to a task/)
    await execute('task.update', { id: t.id, projectId: a.id })
    expect((await db.notes.get(note.id))?.projectId).toBe(a.id)
  })
  it('refuses unknown fields and managed fields instead of ignoring them', async () => {
    const p = await project()
    await expect(execute('task.create', { projectId: p.id, title: 'x', prio: 'High' })).rejects.toThrow(/prio/)
    await expect(execute('task.create', { projectId: p.id, title: 'x', number: 9 })).rejects.toThrow()
  })
  it('keeps a due time only with a due date', async () => {
    const p = await project()
    await expect(task(p.id, 'x', { dueTime: '14:00' })).rejects.toThrow(/needs a due date/)
    await expect(task(p.id, 'x', { dueDate: '2026-12-20', dueTime: '25:00' })).rejects.toThrow()
    const t = await task(p.id, 'x', { dueDate: '2026-12-20', dueTime: '14:30' })
    expect(t.dueTime).toBe('14:30')
    await execute('task.update', { id: t.id, dueDate: null })
    expect((await getTask(t.id)).dueTime).toBeNull()
  })
  it('makes branch names that carry the key', () => expect(branchName('DF-12', 'Fix the login: über bug!')).toBe('df-12-fix-the-login-u-ber-bug'))
  it('one repo belongs to one project', async () => {
    await project({ repo: 'octo/app' })
    await expect(project({ name: 'Again', repo: 'Octo/App' })).rejects.toThrow(/already connected/)
  })
})

describe('trash and undo', () => {
  it('takes a project’s contents along and brings back only those', async () => {
    const p = await project()
    const gone = await task(p.id, 'Deleted before'), kept = await task(p.id, 'Kept')
    await execute('task.delete', { id: gone.id })
    await new Promise(r => setTimeout(r, 3))
    await execute('project.delete', { id: p.id })
    expect((await getTask(kept.id)).deletedAt).toBeTruthy()
    await execute('project.restore', { id: p.id })
    expect((await getTask(kept.id)).deletedAt).toBeNull()
    expect((await getTask(gone.id)).deletedAt).toBeTruthy()
  })
  it('undo leaves fields alone that changed again since', async () => {
    const p = await project(), t = await task(p.id, 'A')
    const r = await execute('task.update', { id: t.id, title: 'B', priority: 'High' })
    await execute('task.update', { id: t.id, title: 'C' })
    await undoRun(r.runId!)
    expect(await getTask(t.id)).toMatchObject({ title: 'C', priority: 'None' })
    await expect(undoRun(r.runId!)).rejects.toThrow(/already undone/)
  })
})

it('searches by words and by key', async () => {
  const p = await project()
  await task(p.id, 'Write the parser', { description: 'for config files' })
  await task(p.id, 'Config screen')
  expect((await search('config')).map(h => h.title)).toEqual(['Config screen', 'Write the parser'])
  expect((await search('df-1'))[0].title).toBe('Write the parser')
  expect(await search('parser missing')).toEqual([])
})

describe('statuses of one’s own', () => {
  const add = async (input: object) => (await execute('status.create', input)).result
  it('works like a built-in one, and is left when the task moves on', async () => {
    const p = await project(), t = await task(p.id, 'A')
    const s = await add({ title: 'Testing', base: 'In Review', color: '#7c5ce0' })
    await execute('task.update', { id: t.id, customStatus: 'testing' })
    expect(await getTask(t.id)).toMatchObject({ customStatus: s.id, status: 'In Review' })
    await execute('task.update', { id: t.id, status: 'Done' })
    expect(await getTask(t.id)).toMatchObject({ customStatus: null, status: 'Done' })
    const shipped = await add({ title: 'Shipped', base: 'Done' })
    await execute('task.update', { id: t.id, customStatus: shipped.id })
    expect((await getTask(t.id)).completedAt).toBeTruthy()
  })
  it('refuses names that are taken and meanings that don’t fit', async () => {
    await add({ title: 'Testing', base: 'In Review' })
    await expect(add({ title: 'testing', base: 'Todo' })).rejects.toThrow(/already a status/)
    await expect(add({ title: 'todo', base: 'Todo' })).rejects.toThrow(/already a status/)
    await expect(add({ title: 'Waiting', for: 'project', base: 'Todo' })).rejects.toThrow(/works like one of these: Idea/)
    expect((await add({ title: 'Testing', for: 'project', base: 'Active' })).for).toBe('project')
  })
  it('goes back to the built-in one when it is removed, and undo brings it back', async () => {
    const p = await project(), t = await task(p.id, 'A'), s = await add({ title: 'Testing', base: 'In Review' })
    await execute('task.update', { id: t.id, customStatus: s.id })
    const { runId } = await execute('status.delete', { id: s.id })
    expect(await getTask(t.id)).toMatchObject({ customStatus: null, status: 'In Review' })
    await undoRun(runId!)
    expect((await getTask(t.id)).customStatus).toBe(s.id)
  })
})

describe('folders', () => {
  const folder = async (projectId: string, name: string, parentId: string | null = null) => (await execute('folder.create', { projectId, name, parentId })).result
  it('keeps notes and docs of one project in one tree, and refuses a folder of another project or inside itself', async () => {
    const a = await project(), b = await project({ name: 'Other' })
    const design = await folder(a.id, 'Design')
    const api = await folder(a.id, 'API', design.id)
    const note = (await execute('note.create', { projectId: a.id, folderId: api.id, body: 'Text' })).result
    const doc = (await execute('doc.create', { projectId: a.id, folderId: design.id, title: 'Plan', format: 'md', body: 'Text' })).result
    expect([note.folderId, doc.folderId]).toEqual([api.id, design.id])
    await expect(execute('note.create', { projectId: b.id, folderId: api.id, body: 'x' })).rejects.toThrow(/another project/)
    await expect(execute('note.create', { folderId: api.id, body: 'x' })).rejects.toThrow(/in a project/)
    await expect(execute('folder.update', { id: design.id, parentId: api.id })).rejects.toThrow(/inside itself/)
    await expect(execute('folder.update', { id: design.id, projectId: b.id })).rejects.toThrow(/another project/)
    await execute('note.update', { id: note.id, folderId: null })
    expect((await db.notes.get(note.id))!.folderId).toBeNull()
  })
  it('refuses a second folder with the same name in the same place', async () => {
    const a = await project(), b = await project({ name: 'Other' })
    const design = await folder(a.id, 'Design'), api = await folder(a.id, 'API')
    await expect(folder(a.id, ' design ')).rejects.toThrow(/already a folder called “Design”/)
    await expect(execute('folder.update', { id: api.id, name: 'Design' })).rejects.toThrow(/already a folder/)
    // Elsewhere it is free: in another folder, in another project, or once the first is in Trash.
    const inner = await folder(a.id, 'Design', api.id)
    await folder(b.id, 'Design')
    await expect(execute('folder.update', { id: inner.id, parentId: null })).rejects.toThrow(/already a folder/)
    await execute('folder.update', { id: design.id, name: 'DESIGN' })
    await execute('folder.delete', { id: design.id })
    await execute('folder.update', { id: inner.id, parentId: null })
  })
  it('takes what is in a folder to Trash with it and brings it back together; alone, a note comes back at the top', async () => {
    const p = await project()
    const top = await folder(p.id, 'Top')
    const inner = await folder(p.id, 'Inner', top.id)
    const note = (await execute('note.create', { projectId: p.id, folderId: inner.id, body: 'Text' })).result
    const doc = (await execute('doc.create', { projectId: p.id, folderId: top.id, title: 'Plan', format: 'md', body: 'Text' })).result
    await execute('folder.delete', { id: top.id })
    expect([(await db.folders.get(inner.id))!.deletedAt, (await db.notes.get(note.id))!.deletedAt, (await db.docs.get(doc.id))!.deletedAt].every(Boolean)).toBe(true)
    await execute('note.restore', { id: note.id })
    expect((await db.notes.get(note.id))).toMatchObject({ deletedAt: null, folderId: null })
    await execute('folder.restore', { id: top.id })
    expect((await db.folders.get(inner.id))!.deletedAt).toBeNull()
    expect((await db.docs.get(doc.id))).toMatchObject({ deletedAt: null, folderId: top.id })
  })
  it('leaves the folder behind when a note follows its task to another project', async () => {
    const a = await project(), b = await project({ name: 'Other' })
    const f = await folder(a.id, 'Logs')
    const t = await task(a.id, 'Work')
    const note = (await execute('note.create', { projectId: a.id, taskId: t.id, folderId: f.id, body: 'Text' })).result
    await execute('task.update', { id: t.id, projectId: b.id })
    expect(await db.notes.get(note.id)).toMatchObject({ projectId: b.id, folderId: null })
  })
})
