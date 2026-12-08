import { describe, expect, it } from 'vitest'
import { db } from '../src/database/db'
import { bootstrap } from '../src/core/bootstrap'
import { execute } from '../src/core/actions/registry'
import { syncWorkspace } from '../src/core/sync/engine'
import { query } from '../src/core/query'
import { FakeGitHub } from './fakeGitHub'

async function connected() {
  const workspaceId = await bootstrap()
  await db.syncConfig.put({
    workspaceId, owner: 'acme', repo: 'devflow-data', branch: 'main', lastCommit: null, lastSyncAt: null,
    lastError: null, intervalMinutes: 15, enabled: true,
  })
  const gh = new FakeGitHub()
  return { workspaceId, gh, sync: () => syncWorkspace(workspaceId, gh) }
}

const json = (text: string | undefined) => JSON.parse(text!)

describe('sync', () => {
  it('pushes a fresh workspace to an empty repo with readable files', async () => {
    const { gh, sync } = await connected()
    const { result } = await execute('task.create', { title: 'First task' })
    const res = await sync()
    expect(res.pushed).toBeGreaterThan(0)
    const files = gh.files()
    const task = json(files[`tasks/${(result as any).id}.json`])
    expect(task.title).toBe('First task')
    expect(task.workspaceId).toBeUndefined()
    expect(files['AGENTS.md']).toContain('instructions for AI agents')
    expect(files['schema/task.schema.json']).toBeTruthy()
    expect(json(files['devflow.json']).workspace.name).toBe('Personal')
    expect(Object.keys(files).some(p => p.startsWith('activity/'))).toBe(true)
  })

  it('is a no-op when nothing changed', async () => {
    const { gh, sync } = await connected()
    await execute('task.create', { title: 'x' })
    await sync()
    gh.calls = []
    const res = await sync()
    expect(res).toMatchObject({ pushed: 0, pulled: 0 })
    expect(gh.calls).toEqual(['getHead']) // no tree, no blobs, no commit
  })

  it('refuses repo edits from people whose role does not allow them, and lets an admin accept them', async () => {
    const { gh, sync, workspaceId } = await connected()
    await execute('member.set', { login: 'me', role: 'admin' }, { actor: 'me' })
    await execute('member.set', { login: 'vee', role: 'viewer' }, { actor: 'me' })
    const { result } = await execute('task.create', { title: 'Ship it' }, { actor: 'me' })
    const id = (result as any).id
    await sync()
    const path = `tasks/${id}.json`
    await gh.write([{ path, content: JSON.stringify({ ...json(gh.read(path)), status: 'Done' }, null, 2) }], 'vee')
    const res = await sync()
    expect(res.rejected).toBe(1)
    expect((await db.tasks.get(id))!.status).toBe('Todo')
    expect(json(gh.read(path)).status).toBe('Todo') // the valid local version is pushed back
    const [refused] = await db.rejected.where('workspaceId').equals(workspaceId).toArray()
    expect(refused).toMatchObject({ kind: 'permission', author: 'vee', entityType: 'task' })

    await execute('rejected.accept', { id: refused.id }, { actor: 'me' })
    expect((await db.tasks.get(id))!.status).toBe('Done')
    expect(await db.rejected.count()).toBe(0)

    // A member's edit goes straight through.
    await execute('member.set', { login: 'vee', role: 'member' }, { actor: 'me' })
    await sync()
    await gh.write([{ path, content: JSON.stringify({ ...json(gh.read(path)), title: 'Ship it now' }, null, 2) }], 'vee')
    expect((await sync()).rejected).toBe(0)
    expect((await db.tasks.get(id))!.title).toBe('Ship it now')
  })

  it('pulls a hand edit and attributes it to the commit author', async () => {
    const { gh, sync } = await connected()
    const { result } = await execute('task.create', { title: 'Fix login' })
    const id = (result as any).id
    await sync()
    const path = `tasks/${id}.json`
    await gh.write([{ path, content: JSON.stringify({ ...json(gh.read(path)), status: 'Done' }, null, 2) }], 'octocat')
    const res = await sync()
    expect(res.pulled).toBeGreaterThanOrEqual(1)
    const task = await db.tasks.get(id)
    expect(task).toMatchObject({ status: 'Done', updatedBy: 'octocat', via: 'repo' })
    expect(json(gh.read(path)).via).toBe('repo') // pushed back with fresh metadata
  })

  it('merges different-field edits and records same-field conflicts', async () => {
    const { gh, sync } = await connected()
    const { result } = await execute('task.create', { title: 'Shared', priority: 'Low' })
    const id = (result as any).id
    const path = `tasks/${id}.json`
    await sync()

    const remote = json(gh.read(path))
    await gh.write([{ path, content: JSON.stringify({ ...remote, status: 'In Progress', title: 'Theirs', updatedAt: '2099-01-01T00:00:00.000Z' }) }])
    await execute('task.update', { id, priority: 'High', title: 'Mine' })

    const res = await sync()
    expect(res.conflicts).toBe(1)
    const task = await db.tasks.get(id)
    expect(task).toMatchObject({ status: 'In Progress', priority: 'High', title: 'Mine' })
    const [conflict] = await db.conflicts.toArray()
    expect(conflict).toMatchObject({ field: 'title', local: 'Mine', remote: 'Theirs' })

    await execute('conflict.resolve', { id: conflict.id, pick: 'remote' })
    expect((await db.tasks.get(id))!.title).toBe('Theirs')
    expect(await db.conflicts.count()).toBe(0)
    await sync()
    expect(json(gh.read(path)).title).toBe('Theirs')
  })

  it('imports a record an agent created under its own file name, then renames the file', async () => {
    const { gh, sync } = await connected()
    await sync()
    await gh.write([{ path: 'tasks/write-release-notes.json', content: '{ "title": "Write release notes", "priority": "High" }' }], 'agent-bot')
    await sync()
    const [task] = await query({ type: 'task' })
    expect(task).toMatchObject({ title: 'Write release notes', priority: 'High', status: 'Todo', createdBy: 'agent-bot' })
    const files = gh.files()
    expect(files['tasks/write-release-notes.json']).toBeUndefined()
    expect(files[`tasks/${task.id}.json`]).toBeTruthy()
    await sync()
    expect(await query({ type: 'task' })).toHaveLength(1)
  })

  it('imports a markdown note without front-matter', async () => {
    const { gh, sync } = await connected()
    await sync()
    await gh.write([{ path: 'notes/ideas.md', content: '---\ntitle: Ideas\n---\n\n# Ideas\n\n- dark mode\n' }])
    await sync()
    const [note] = await query({ type: 'note' })
    expect(note).toMatchObject({ title: 'Ideas', content: '# Ideas\n\n- dark mode' })
  })

  it('rejects invalid files and restores the last valid version', async () => {
    const { gh, sync } = await connected()
    const { result } = await execute('task.create', { title: 'Valid' })
    const path = `tasks/${(result as any).id}.json`
    await sync()
    await gh.write([{ path, content: '{ "title": "", "status": "Whatever" }' }])
    await gh.write([{ path: 'tasks/bad.json', content: 'not json' }])
    const res = await sync()
    expect(res.rejected).toBe(2)
    expect((await db.tasks.get((result as any).id))!.title).toBe('Valid')
    expect(json(gh.read(path)).title).toBe('Valid')
    expect(gh.read('tasks/bad.json')).toBe('not json') // nothing valid to restore: left alone
    const rejected = await db.rejected.toArray()
    expect(rejected.map(r => r.path).sort()).toEqual([path, 'tasks/bad.json'].sort())
    expect((await sync()).rejected).toBe(0) // not re-reported until it changes
  })

  it('applies remote deletes and pushes local ones', async () => {
    const { gh, sync } = await connected()
    const a = (await execute('task.create', { title: 'A' })).result as any
    const b = (await execute('task.create', { title: 'B' })).result as any
    await sync()
    await gh.write([{ path: `tasks/${a.id}.json`, content: null }])
    await sync()
    expect(await db.tasks.get(a.id)).toBeUndefined()
    await db.tasks.delete(b.id)
    await sync()
    expect(gh.read(`tasks/${b.id}.json`)).toBeUndefined()
  })

  it('retries when the branch moves mid-sync', async () => {
    const { gh, sync } = await connected()
    await execute('task.create', { title: 'A' })
    await sync()
    await execute('task.create', { title: 'B' })
    const realCommit = gh.commit.bind(gh)
    let raced = false
    gh.commit = async (...args) => {
      if (!raced) { raced = true; await gh.write([{ path: 'notes/race.md', content: '---\ntitle: Race\n---\n\nhi\n' }]) }
      return realCommit(...args)
    }
    await sync()
    expect(await query({ type: 'note' })).toHaveLength(1)
    expect(Object.keys(gh.files()).filter(p => p.startsWith('tasks/'))).toHaveLength(2)
  })

  it('lets a second device join and see the same data', async () => {
    const { gh, sync } = await connected()
    await execute('project.create', { name: 'Shared project' })
    await execute('member.set', { login: 'me', role: 'admin' }, { actor: 'me' })
    await sync()

    // A teammate's fresh install pointing at the same repo.
    const { DevFlowDB, useDatabase } = await import('../src/database/db')
    const { resetBootstrap } = await import('../src/core/bootstrap')
    useDatabase(new DevFlowDB(`teammate-${Math.random()}`))
    resetBootstrap()
    const ws2 = await bootstrap()
    await db.syncConfig.put({ workspaceId: ws2, owner: 'acme', repo: 'devflow-data', branch: 'main', lastCommit: null, lastSyncAt: null, lastError: null, intervalMinutes: 15, enabled: true })
    await syncWorkspace(ws2, gh)
    expect((await query({ type: 'project' })).map(p => (p as any).name)).toEqual(['Shared project'])
    expect((await db.members.toArray()).map(m => m.login)).toEqual(['me'])
  })
})
