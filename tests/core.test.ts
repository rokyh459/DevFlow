import { describe, expect, it } from 'vitest'
import Dexie from 'dexie'
import { db } from '../src/database/db'
import { bootstrap } from '../src/core/bootstrap'
import { execute, undoChanges, undoRun, decideRun, ActionError } from '../src/core/actions/registry'
import { updateInput } from '../src/core/actions/entities'
import { query } from '../src/core/query'
import { deserializeRecord, gitBlobSha, serializeRecord, parsePath } from '../src/core/sync/files'
import { mergeRecord } from '../src/core/sync/merge'
import { migrateLegacy } from '../src/database/migrateLegacy'
import { setSetting } from '../src/core/session'
import { trackedMs } from '../src/core/time'
import { nextTask } from '../src/background/focus'

describe('files', () => {
  it('computes the same blob sha as git', async () => {
    // `printf 'hello\n' | git hash-object --stdin`
    expect(await gitBlobSha('hello\n')).toBe('ce013625030ba8dba906f756967f9e9ca394464a')
  })

  it('round-trips markdown records byte for byte', async () => {
    const ws = await bootstrap()
    const { result } = await execute('note.create', { title: 'Plan: v2', content: '# Heading\n\n- a\n- b\n\n\nTrailing\n', tags: ['x'] })
    const note = result as any
    const text = serializeRecord('note', note)
    expect(text.startsWith('---\n')).toBe(true)
    const back = deserializeRecord('note', text)
    expect(back.content).toBe(note.content)
    expect(back.title).toBe('Plan: v2')
    expect(serializeRecord('note', { ...note, ...back, workspaceId: ws } as any)).toBe(text)
  })

  it('recognises canonical and agent-named paths', () => {
    expect(parsePath('tasks/01JABCDEFGHJKMNPQRSTVWXYZ0.json')).toMatchObject({ type: 'task', canonical: true })
    expect(parsePath('tasks/fix-login.json')).toMatchObject({ type: 'task', canonical: false })
    expect(parsePath('README.md')).toBeNull()
  })
})

describe('merge', () => {
  const base = { id: '1', title: 'A', status: 'Todo', priority: 'Low', updatedAt: '1' }
  it('takes each side’s change when they touch different fields', () => {
    const { merged, conflicts } = mergeRecord(base, { ...base, title: 'B', updatedAt: '2' }, { ...base, status: 'Done', updatedAt: '3' })
    expect(merged).toMatchObject({ title: 'B', status: 'Done', updatedAt: '3' })
    expect(conflicts).toEqual([])
  })
  it('reports a conflict when both change the same field', () => {
    const { merged, conflicts } = mergeRecord(base, { ...base, title: 'Mine' }, { ...base, title: 'Theirs' })
    expect(merged.title).toBe('Mine')
    expect(conflicts).toEqual([{ field: 'title', local: 'Mine', remote: 'Theirs' }])
  })
  it('keeps edits when the other side trashes the record', () => {
    const { merged } = mergeRecord(base, { ...base, title: 'Edited' }, { ...base, deletedAt: 'x' })
    expect(merged).toMatchObject({ title: 'Edited', deletedAt: 'x' })
  })
  it('falls back to newest-wins without a base', () => {
    const { merged, conflicts } = mergeRecord(null, { ...base, title: 'Old', updatedAt: '1' }, { ...base, title: 'New', updatedAt: '2' })
    expect(merged.title).toBe('New')
    expect(conflicts).toEqual([])
  })
})

describe('actions', () => {
  it('creates, updates, trashes and restores with activity', async () => {
    await bootstrap()
    const { result: project } = await execute('project.create', { name: 'DevFlow' })
    const { result } = await execute('task.create', { title: 'Write sync', projectId: (project as any).id, priority: 'High' })
    const task = result as any
    expect(task.id).toHaveLength(26)
    expect(task.status).toBe('Todo')

    await execute('task.update', { id: task.id, status: 'Done' })
    const done = await db.tasks.get(task.id)
    expect(done!.status).toBe('Done')
    expect(done!.priority).toBe('High') // untouched fields survive a patch
    expect(done!.completedAt).toBeTruthy()

    await execute('task.delete', { id: task.id })
    expect(await query({ type: 'task' })).toHaveLength(0)
    expect(await query({ type: 'task', includeDeleted: true })).toHaveLength(1)
    await execute('task.restore', { id: task.id })
    expect(await query({ type: 'task', where: { status: 'Done' } })).toHaveLength(1)

    const activity = await db.activity.toArray()
    expect(activity.map(a => a.action)).toEqual(expect.arrayContaining(['project.create', 'task.create', 'task.update', 'task.delete', 'task.restore']))
  })

  it('patch schema has no defaults', () => {
    expect(updateInput('task').parse({ id: 'x', title: 'T' })).toEqual({ id: 'x', title: 'T' })
  })

  it('rejects bad input with a readable message', async () => {
    await bootstrap()
    await expect(execute('task.create', { title: '' })).rejects.toThrow(/title/)
    await expect(execute('task.create', { title: 'x', status: 'Nope' })).rejects.toThrow(/status/)
    await expect(execute('nope.do', {})).rejects.toBeInstanceOf(ActionError)
  })

  it('undoes field by field, leaving later edits alone', async () => {
    await bootstrap()
    const { result } = await execute('task.create', { title: 'A' })
    const id = (result as any).id
    const run = await execute('task.update', { id, title: 'B', priority: 'High' })
    await execute('task.update', { id, priority: 'Low' }) // someone changes priority afterwards
    await undoChanges(run.changes)
    const task = await db.tasks.get(id)
    expect(task!.title).toBe('A')
    expect(task!.priority).toBe('Low')
  })

  it('logs agent runs, undoes them, and queues destructive ones when approval is on', async () => {
    await bootstrap()
    const created = await execute('task.create', { title: 'Agent task' }, { via: 'agent' })
    expect(created.runId).toBeTruthy()
    await undoRun(created.runId!)
    expect(await query({ type: 'task' })).toHaveLength(0) // undoing a create trashes it
    expect((await db.agentRuns.get(created.runId!))!.status).toBe('undone')

    await setSetting('agentApproval', true)
    const keep = await execute('task.create', { title: 'Keep me' }, { via: 'agent' })
    const del = await execute('task.delete', { id: (keep.result as any).id }, { via: 'agent' })
    expect(del.pending).toBe(true)
    expect(await query({ type: 'task' })).toHaveLength(1)
    await decideRun(del.runId!, true)
    expect(await query({ type: 'task' })).toHaveLength(0)
  })

  it('enforces roles once a workspace has members', async () => {
    await bootstrap()
    await execute('member.set', { login: 'friend', role: 'viewer' }, { actor: 'me' })
    expect((await db.members.toArray()).map(m => [m.login, m.role]).sort()).toEqual([['friend', 'viewer'], ['me', 'admin']])
    await expect(execute('task.create', { title: 'x' }, { actor: 'friend' })).rejects.toThrow(/viewer/)
    await expect(execute('task.create', { title: 'x' }, { actor: 'me' })).resolves.toBeTruthy()
  })
})

describe('legacy migration', () => {
  it('moves v0.1 data to ULIDs with references intact', async () => {
    const name = `legacy-${Math.random()}`
    const legacy = new Dexie(name)
    legacy.version(2).stores({
      workspaces: '++id', projects: '++id,workspaceId', tasks: '++id,projectId,parentId,workspaceId', notes: '++id', subtasks: '++id,parentId',
    })
    await legacy.open()
    const wsId = await legacy.table('workspaces').add({ name: 'Side projects', createdAt: '2026-01-01T00:00:00.000Z' })
    const projectId = await legacy.table('projects').add({ name: 'Blog', status: 'Active', category: 'Personal', workspaceId: wsId })
    const parent = await legacy.table('tasks').add({ title: 'Parent', status: 'Todo', priority: 'High', projectId, workspaceId: wsId, dueDate: '2026-02-01' })
    await legacy.table('tasks').add({ title: 'Child', status: 'weird', parentId: parent, workspaceId: wsId })
    await legacy.table('notes').add({ title: 'Idea', content: 'hello', workspaceId: wsId })
    legacy.close()

    const { migrated, counts } = await migrateLegacy(name)
    expect(migrated).toBe(true)
    expect(counts).toMatchObject({ project: 1, task: 2, note: 1 })
    const ws = (await db.workspaces.toArray())[0]
    expect(ws).toMatchObject({ name: 'Side projects', key: 'SP' })
    const tasks = await db.tasks.toArray()
    const p = tasks.find(t => t.title === 'Parent')!
    const c = tasks.find(t => t.title === 'Child')!
    expect(p.projectId).toBe((await db.projects.toArray())[0].id)
    expect(c.parentId).toBe(p.id)
    expect(c.status).toBe('Todo') // unknown values fall back to defaults
    expect((await migrateLegacy(name)).migrated).toBe(false) // runs once
  })
})

describe('notifications', () => {
  it('notifies about new assignments and mentions from others, once, and not on the first run', async () => {
    const { collectNotifications } = await import('../src/core/notifications')
    const { setAuth } = await import('../src/core/session')
    const ws = await bootstrap()
    await setAuth({ token: 't', login: 'me', name: null, avatarUrl: null })
    await execute('task.create', { title: 'Old', assignees: ['me'] }, { actor: 'ann' })
    expect(await collectNotifications(ws)).toEqual([]) // first run only remembers

    const { result } = await execute('task.create', { title: 'New', assignees: ['me'] }, { actor: 'ann' })
    await execute('task.create', { title: 'Mine', assignees: ['me'] }, { actor: 'me' }) // self-assigned: quiet
    await execute('comment.create', { targetType: 'task', targetId: (result as any).id, body: 'hey @me look' }, { actor: 'bob' })
    const fresh = await collectNotifications(ws)
    expect(fresh.map(n => [n.kind, n.actor])).toEqual([['assigned', 'ann'], ['mentioned', 'bob']])
    expect(await collectNotifications(ws)).toEqual([]) // not twice
  })

  it('finishes a due focus session at exactly 25 minutes', async () => {
    const ws = await bootstrap()
    const start = new Date(Date.now() - 40 * 60_000).toISOString()
    const { result } = await execute('timer.start', { kind: 'focus' }, { actor: null })
    await db.timeEntries.update((result as any).id, { startAt: start })
    const res = await execute('focus.finish', {}, { actor: null, workspaceId: ws })
    expect((res.result as any).finished).toHaveLength(1)
    const entry = await db.timeEntries.get((result as any).id)
    expect(Date.parse(entry!.endAt!) - Date.parse(start)).toBe(25 * 60_000)
  })

  it('ends a focus session at the minutes chosen for it', async () => {
    const ws = await bootstrap()
    const { result } = await execute('timer.start', { kind: 'focus', minutes: 10 }, { actor: null })
    expect((result as any).minutes).toBe(10)
    const start = new Date(Date.now() - 12 * 60_000).toISOString()
    await db.timeEntries.update((result as any).id, { startAt: start })
    await execute('focus.finish', {}, { actor: null, workspaceId: ws })
    const entry = await db.timeEntries.get((result as any).id)
    expect(Date.parse(entry!.endAt!) - Date.parse(start)).toBe(10 * 60_000)
  })

  it('a task’s timer counter adds up paused sessions until reset, and reset keeps the entries', async () => {
    await bootstrap()
    const { result: task } = await execute('task.create', { title: 'Timed' }, { actor: null })
    const id = (task as any).id
    const t0 = Date.parse('2026-12-14T10:00:00Z')
    const iso = (min: number) => new Date(t0 + min * 60_000).toISOString()
    const entries = [
      { startAt: iso(0), endAt: iso(10), deletedAt: null }, // 10 min, then paused
      { startAt: iso(20), endAt: iso(25), deletedAt: null }, // resumed for 5 more
      { startAt: iso(30), endAt: null, deletedAt: null }, // running now
    ]
    expect(trackedMs(entries, null, t0 + 32 * 60_000)).toBe(17 * 60_000)
    // Reset in the middle of the running session: only time after it counts.
    expect(trackedMs(entries, iso(31), t0 + 32 * 60_000)).toBe(60_000)

    await execute('timer.reset', { taskId: id }, { actor: null })
    expect((await db.tasks.get(id))!.timerResetAt).not.toBeNull()
  })

  it('suggests the most pressing Today task as next', async () => {
    const ws = await bootstrap()
    const mk = async (data: Record<string, unknown>) => ((await execute('task.create', data, { actor: null })).result as any).id
    const done = await mk({ title: 'Just focused', today: true, priority: 'Urgent' })
    await mk({ title: 'Low today', today: true, priority: 'Low' })
    const high = await mk({ title: 'High today', today: true, priority: 'High' })
    await mk({ title: 'Not today', priority: 'Critical' })
    expect((await nextTask(ws, done))?.id).toBe(high)
  })
})

describe('backup import', () => {
  it('imports a v2 export: adds new, keeps newer local copies, and can be undone', async () => {
    const ws = await bootstrap()
    const { result: kept } = await execute('task.create', { title: 'Local is newer' })
    const exported = {
      format: 'devflow-export', version: 2,
      tasks: [
        { ...(kept as any), title: 'Old copy', updatedAt: '2000-01-01T00:00:00.000Z' },
        { ...(kept as any), id: '01JIMPORTED0000000000000000', title: 'From backup' },
        { id: 'bad', title: 42 },
      ],
    }
    const res = await execute('workspace.import', { data: exported })
    expect(res.result).toMatchObject({ added: 1, unchanged: 1, invalid: 1 })
    expect((await db.tasks.get((kept as any).id))!.title).toBe('Local is newer')
    expect((await db.tasks.get('01JIMPORTED0000000000000000'))!.workspaceId).toBe(ws)
    await undoChanges(res.changes)
    expect((await db.tasks.get('01JIMPORTED0000000000000000'))?.deletedAt ?? null).not.toBeNull()
  })

  it('imports a v0.1 backup file with numeric ids', async () => {
    await bootstrap()
    const res = await execute('workspace.import', {
      data: { projects: [{ id: 1, name: 'Old project' }], tasks: [{ id: 7, title: 'Old task', projectId: 1 }] },
    })
    expect(res.result).toMatchObject({ added: 2 })
    const [task] = await db.tasks.filter(t => t.title === 'Old task').toArray()
    expect((await db.projects.get(task.projectId!))!.name).toBe('Old project')
  })

  it('refuses a file that is not a backup', async () => {
    await bootstrap()
    await expect(execute('workspace.import', { data: { hello: 'world' } })).rejects.toThrow(/not a DevFlow backup/)
  })
})
