import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { expect, it } from 'vitest'
import { DevFlowDB } from '@devflow/core/database/db'

it('gives projects, tasks and notes saved before Google an empty list of links', async () => {
  const old = new Dexie('devflow-before-google')
  old.version(3).stores({ projects: 'id, key, repo', tasks: 'id, projectId, parentId, milestoneId, status, [projectId+number]', notes: 'id, projectId, taskId', statuses: 'id' })
  await old.table('projects').put({ id: 'p', name: 'Old' })
  await old.table('tasks').put({ id: 't', projectId: 'p', google: [{ kind: 'mail', id: 'm', title: 'Kept' }] })
  await old.table('notes').put({ id: 'n', projectId: 'p', kind: 'handoff' }) // a handoff: the rest of the notes start again (version 6)
  old.close()
  const db = new DevFlowDB('devflow-before-google')
  expect((await db.projects.get('p'))!.google).toEqual([])
  expect((await db.tasks.get('t'))!.google).toEqual([{ kind: 'mail', id: 'm', title: 'Kept' }])
  expect((await db.notes.get('n'))!.google).toEqual([])
})

it('starts notes and docs again, keeping handoffs, and adds folders', async () => {
  const old = new Dexie('devflow-before-folders')
  old.version(5).stores({ notes: 'id, projectId, taskId', docs: 'id, projectId', files: 'id' })
  await old.table('notes').bulkPut([{ id: 'n', projectId: 'p', kind: 'note' }, { id: 'h', projectId: 'p', kind: 'handoff' }])
  await old.table('docs').bulkPut([{ id: 'd', projectId: 'p', format: 'file', file: { store: 'drive', driveId: 'x' } }, { id: 'w', projectId: 'p', format: 'md' }])
  await old.table('files').put({ id: 'd', data: 'AA==' })
  old.close()
  const db = new DevFlowDB('devflow-before-folders')
  expect((await db.notes.toArray()).map(n => n.id)).toEqual(['h'])
  expect(await db.docs.count()).toBe(0)
  expect(await db.files.count()).toBe(0)
  expect(await db.folders.count()).toBe(0)
})

it('adds the routine and keeps what was there', async () => {
  const old = new Dexie('devflow-before-routine')
  old.version(8).stores({ tasks: 'id, projectId, parentId, milestoneId, status, [projectId+number]', runs: 'id, at, via' })
  await old.table('tasks').put({ id: 't', projectId: null, google: [] })
  await old.table('runs').put({ id: 'r', at: '2026-01-01', via: 'ui' })
  old.close()
  const db = new DevFlowDB('devflow-before-routine')
  expect((await db.tasks.get('t'))!.id).toBe('t')
  expect(await db.runs.where('quiet').equals(1).count()).toBe(0)
  expect(await Promise.all([db.routines, db.habits, db.days, db.journals].map(t => t.count()))).toEqual([0, 0, 0, 0])
})

it('adds templates and keeps the routines', async () => {
  const old = new Dexie('devflow-before-templates')
  old.version(9).stores({ routines: 'id', habits: 'id, routineId', days: 'id, date', journals: 'id, date' })
  await old.table('routines').put({ id: 'r', title: 'Morning', schedule: { kind: 'interval', every: 2, unit: 'week', from: '2026-03-02' } })
  old.close()
  const db = new DevFlowDB('devflow-before-templates')
  expect((await db.routines.get('r'))!.schedule).toEqual({ kind: 'interval', every: 2, unit: 'week', from: '2026-03-02' })
  expect(await db.routineTemplates.count()).toBe(0)
})
