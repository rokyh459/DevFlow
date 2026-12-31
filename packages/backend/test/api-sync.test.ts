import { beforeEach, describe, expect, it } from 'vitest'
import { bytesToBase64 } from '@devflow/core/b64'
import { execute, setJournal, undoRun } from '@devflow/core/actions/registry'
import { newId } from '@devflow/core/model/ids'
import { sampleOf } from '../../../tests/support/sample'
import { ENTITY_TYPES, type Doc, type Task } from '@devflow/core/model/schemas'
import { getChoices } from '@devflow/core/modules/flags'
import { useDatabase, type DevFlowDB } from '@devflow/core/database/db'
import { getApiAuth, getState } from '@devflow/backend/api/account'
import { backend } from '@devflow/backend/api/backend'
import { setApiFetch } from '@devflow/backend/api/client'
import { connectHere, notHere, signInHere } from '@devflow/backend/api/connect'
import { scopeOf } from '@devflow/backend/api/contract'
import { journal } from '@devflow/backend/api/outbox'
import { nextAt } from '@devflow/backend/api/schedule'
import { syncOnce } from '@devflow/backend/api/sync'
import { FakeApi } from '../../../tests/support/fakeApi'
import { db, newDevice, project, task } from '../../../tests/support/helpers'

let api: FakeApi
/** Two computers, or two people: each with a database of its own. */
async function device(email = 'a@x.io'): Promise<DevFlowDB> {
  const made = await newDevice()
  api.codes.set(email, '1')
  await signInHere(email, '1')
  await connectHere((await notHere((await getApiAuth())!))[0] ?? null)
  await syncOnce()
  return made
}
const on = async <T>(d: DevFlowDB, fn: () => Promise<T>) => { useDatabase(d); return fn() }
const waiting = () => db.outbox.count()

beforeEach(() => {
  api = new FakeApi()
  setApiFetch(api.fetch)
  setJournal(journal)
  ;(globalThis as any).document ??= { documentElement: { dataset: {} } }
  return () => setJournal(null)
})

describe('syncing with a server', () => {
  it('notes a change with the change itself, or neither', async () => {
    const p = await project()
    expect((await db.outbox.toArray()).map(r => r.key)).toContain(`project:${p.id}`)
    const before = await waiting()
    await expect(execute('task.create', { projectId: 'nowhere', title: 'x' })).rejects.toThrow()
    expect(await waiting()).toBe(before)
  })

  it('brings what one made to the other, and is one request when nothing changed', async () => {
    const a = await device(), p = await project(), t = await task(p.id, 'Write it')
    await syncOnce()
    expect(await waiting()).toBe(0)
    const b = await device()
    expect(await db.tasks.get(t.id)).toEqual(await on(a, () => db.tasks.get(t.id)))
    expect(await on(b, () => db.activity.count())).toBeGreaterThan(0)
    for (const d of [a, b]) await on(d, async () => {
      await syncOnce()
      api.calls = []
      expect(await syncOnce()).toEqual({ pulled: 0, pushed: 0, conflicts: 0, rejected: 0 })
      expect(api.calls).toEqual([expect.stringMatching(/^GET .*\/changes$/)])
    })
  })

  it('keeps both, when two change different fields of one task, offline', async () => {
    const a = await device(), t = await task((await project()).id, 'Write it')
    await syncOnce()
    const b = await device()
    await on(a, () => execute('task.update', { id: t.id, title: 'Write it well' }))
    await on(b, () => execute('task.update', { id: t.id, priority: 'High' }))
    for (const d of [a, b, a]) await on(d, syncOnce)
    for (const d of [a, b]) expect(await on(d, () => db.tasks.get(t.id))).toMatchObject({ title: 'Write it well', priority: 'High' })
    expect(await on(b, () => db.conflicts.count())).toBe(0)
  })

  it('asks when both changed the same field, and what is chosen goes to the other', async () => {
    const a = await device(), t = await task((await project()).id, 'Write it')
    await syncOnce()
    const b = await device()
    await on(a, () => execute('task.update', { id: t.id, title: 'From A' }))
    await on(b, () => execute('task.update', { id: t.id, title: 'From B' }))
    await on(a, syncOnce)
    expect((await on(b, syncOnce)).conflicts).toBe(1)
    expect(await db.conflicts.toArray()).toMatchObject([{ field: 'title', local: 'From B', remote: 'From A' }])
    await on(a, syncOnce)
    expect((await db.tasks.get(t.id))!.title).toBe('From B')
  })

  it('sends a change once, though the answer got lost', async () => {
    const a = await device(), t = await task((await project()).id, 'One')
    await syncOnce()
    const b = await device()
    useDatabase(a)
    await execute('task.update', { id: t.id, title: 'Two' })
    // The server has it; this side doesn't know.
    const respond = api.respond.bind(api)
    api.respond = async (...x) => { if (x[0] === 'POST') api.lose = true; return respond(...x) }
    await expect(syncOnce()).rejects.toThrow('Can’t reach')
    api.respond = respond
    expect((await getState())!.error).toContain('Can’t reach')
    // And it is changed once more before the next try: that is no conflict with oneself.
    await execute('task.update', { id: t.id, title: 'Three' })
    expect(await syncOnce()).toMatchObject({ conflicts: 0 })
    expect(await waiting()).toBe(0)
    expect((await getState())!.error).toBeNull()
    await on(b, syncOnce)
    expect((await db.tasks.get(t.id))!.title).toBe('Three')
  })

  it('a lost answer hides nothing: not what another changed since, nor a setting set again', async () => {
    const a = await device(), t = await task((await project()).id, 'One')
    await syncOnce()
    const b = await device(), lost = async () => {
      const respond = api.respond.bind(api)
      api.respond = async (...x) => { if (x[0] === 'POST') api.lose = true; return respond(...x) }
      await expect(syncOnce()).rejects.toThrow('Can’t reach')
      api.respond = respond
    }
    await on(a, async () => { await execute('task.update', { id: t.id, title: 'Two' }); await execute('modules.set', { choices: { google: false } }); await lost() })
    await on(b, async () => { await syncOnce(); await execute('task.update', { id: t.id, title: 'Three' }); await syncOnce() })
    await on(a, async () => { await execute('modules.set', { choices: { google: true } }); await syncOnce(); await syncOnce() })
    await on(b, syncOnce)
    const seen = (d: DevFlowDB) => on(d, async () => [(await db.tasks.get(t.id))!.title, await getChoices(), await waiting()])
    expect(await seen(a)).toEqual(await seen(b))
    expect((await getChoices()).google).toBe(true)
    expect(api.record(api.only().id, 'task', t.id).title).toBe((await db.tasks.get(t.id))!.title)
  })

  it('goes back to what the server has when a change isn’t allowed, and keeps what was written', async () => {
    const a = await device(), t = await task((await project()).id, 'Allowed')
    await syncOnce()
    api.refuse = (type, r) => (type === 'task' && r?.title === 'Not allowed' ? 'Only the owner may.' : null)
    await execute('task.update', { id: t.id, title: 'Not allowed' })
    const extra = await task(t.projectId, 'Fine')
    expect(await syncOnce()).toMatchObject({ rejected: 1 })
    expect((await db.tasks.get(t.id))!.title).toBe('Allowed')
    expect(await db.rejected.toArray()).toMatchObject([{ reason: 'Only the owner may.', content: expect.stringContaining('Not allowed') }])
    expect(api.record(api.only().id, 'task', extra.id)).toBeTruthy()
    expect(await waiting()).toBe(0)
    void a
  })

  it('works on without the server, and sends it all after', async () => {
    const a = await device()
    api.down = true
    const t = await task((await project()).id, 'Offline')
    await expect(syncOnce()).rejects.toThrow('looked after')
    api.down = false
    await syncOnce()
    const b = await device()
    expect(await db.tasks.get(t.id)).toBeTruthy()
    void a; void b
  })

  it('gives another number to one of two tasks that got the same offline', async () => {
    const a = await device(), p = await project()
    await syncOnce()
    const b = await device()
    const one = await on(a, () => task(p.id, 'A’s')), two = await on(b, () => task(p.id, 'B’s'))
    expect(one.number).toBe(two.number)
    for (const d of [a, b, a, b]) await on(d, syncOnce)
    const numbers = async (d: DevFlowDB) => on(d, async () => (await db.tasks.toArray()).sort((x, y) => (x.id < y.id ? -1 : 1)).map((t: Task) => t.number))
    expect(await numbers(a)).toEqual(await numbers(b))
    expect(new Set(await numbers(a)).size).toBe(2)
  })

  it('takes an attached file along, before its doc, and what is deleted for good goes everywhere', async () => {
    const a = await device(), p = await project(), data = bytesToBase64(new Uint8Array([1, 2, 3, 250]))
    const doc: Doc = (await execute('doc.attach', { projectId: p.id, name: 'a.bin', mime: 'application/octet-stream', data })).result
    api.calls = []
    await syncOnce()
    expect(api.calls.findIndex(c => c.startsWith('PUT'))).toBeLessThan(api.calls.findIndex(c => c.startsWith('POST')))
    const b = await device()
    expect((await db.files.get(doc.id))?.data).toBe(data)
    useDatabase(a)
    await db.transaction('rw', db.docs, db.files, db.outbox, async () => { await db.docs.delete(doc.id); await db.files.delete(doc.id); await journal([{ table: 'docs', id: doc.id }, { table: 'files', id: doc.id }]) })
    await syncOnce()
    await on(b, syncOnce)
    expect([await db.docs.get(doc.id), await db.files.get(doc.id)]).toEqual([undefined, undefined])
  })

  it('takes settings along, one by one', async () => {
    const a = await device()
    const b = await device()
    await on(a, () => execute('modules.set', { choices: { routine: false } }))
    await on(b, () => execute('modules.set', { choices: { google: false } }))
    for (const d of [a, b, a]) await on(d, syncOnce)
    for (const d of [a, b]) expect(await on(d, getChoices)).toEqual({ routine: false, google: false })
  })

  it('undo is a change like any other', async () => {
    const a = await device(), t = await task((await project()).id, 'One')
  await syncOnce()
  const { runId } = await execute('task.update', { id: t.id, title: 'Two' })
    await syncOnce()
    await undoRun(runId!)
    await syncOnce()
    expect(api.record(api.only().id, 'task', t.id).title).toBe('One')
    void a
  })

  it('says where it stands', async () => {
    await device()
    expect(await backend.status()).toMatchObject({ error: null, paused: false })
    expect(await backend.entry(await backend.account())).toBe('in')
    expect(await backend.entry({ login: 'b@x.io', name: null, avatarUrl: null })).toBe('changed')
  })
})

it('in a workspace of two, each has a day of their own and the projects are the same', async () => {
  const a = await device('a@x.io'), p = await project()
  await syncOnce()
  const ws = api.only()
  ws.people.set('b@x.io', 'member')
  await device('b@x.io')
  expect(await db.projects.get(p.id)).toBeTruthy()
  expect(['day', 'journal', 'habit', 'routine', 'template', 'setting'].map(t => scopeOf(t as never))).toEqual(Array(6).fill('personal'))
  expect(['project', 'task', 'note', 'doc', 'folder', 'phase', 'status', 'file', 'activity'].map(t => scopeOf(t as never))).toEqual(Array(9).fill('shared'))
  // The setting of one isn't the other's.
  await on(a, async () => { await execute('modules.set', { choices: { routine: false } }); await syncOnce() })
  const b = await device('b@x.io')
  expect(await on(b, getChoices)).toEqual({})
})

it('a record of every kind comes over as it was', async () => {
  const a = await device()
  for (const type of ENTITY_TYPES) { const r = sampleOf(type, newId()); await db.transaction('rw', db.entityTable(type), db.outbox, async () => { await db.entityTable(type).put(r); await journal([{ table: db.entityTable(type).name, id: r.id }]) }) }
  await syncOnce()
  const there: Record<string, unknown> = {}
  for (const type of ENTITY_TYPES) there[type] = await on(a, () => db.entityTable(type).toArray())
  await device()
  for (const type of ENTITY_TYPES) expect(await db.entityTable(type).toArray()).toEqual(there[type])
})

it('syncs at once after a change, looks now and then, and waits longer after each failure', () => {
  const now = 1e12, s = { waiting: false, at: now, live: false, failures: 0, failedAt: 0 }
  expect(nextAt({ ...s, waiting: true }, now)).toBe(now)
  expect(nextAt(s, now)).toBe(now + 5 * 60_000)
  expect(nextAt({ ...s, live: true }, now)).toBe(now + 30 * 60_000)
  expect([1, 2, 3, 20].map(failures => nextAt({ ...s, waiting: true, failures, failedAt: now }, now) - now)).toEqual([5_000, 10_000, 20_000, 300_000])
})
