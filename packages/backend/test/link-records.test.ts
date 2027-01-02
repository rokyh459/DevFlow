import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createLink } from '@devflow/backend/github/link/link'
import { createRecords, type Records } from '@devflow/backend/github/link/records'
import { hashOf } from '@devflow/backend/github/link/records/shape'
import { DevFlowDB, useDatabase } from '@devflow/core/database/db'
import { execute } from '@devflow/core/actions/registry'
import { adoptBackup } from '@devflow/backend/github/sync/adopt'
import { syncBackup } from '@devflow/backend/github/sync/engine'
import { settleIfNeeded, settlePlacesIfNeeded } from '@devflow/backend/shared/keys'
import type { Workspace } from '@devflow/core/workspace/registry'
import { newId } from '@devflow/core/model/ids'
import { entryOf } from '@devflow/core/secrets/entry'
import { newRing, openRing } from '@devflow/core/secrets/ring'
import { type Ring, type Rings } from '@devflow/core/secrets/rings'
import { openEntry, sealEntry } from '@devflow/core/secrets/sealed'
import { client, ctx } from '../../../tests/support/helpers'

/* The app and the extension, each with its own databases and storage, and the messages between them as text. */

const PERSONAL: Workspace = { id: 'default', name: 'Personal', logo: {}, color: 'blue', createdAt: '2024-01-01T00:00:00.000Z' }
let n = 0
/** Both live in this one process: work that uses the one global `db` takes turns, as `withWorkspace` makes it in the app. */
let turn: Promise<unknown> = Promise.resolve()
const using = <T>(db: DevFlowDB, fn: () => Promise<T>): Promise<T> => { const r = turn.then(() => { useDatabase(db); return fn() }); turn = r.catch(() => {}); return r }
function side(role: 'app' | 'extension') {
  const dbs = new Map<string, DevFlowDB>(), local: Record<string, any> = {}
  const mark = `${role}-${++n}-${Math.random()}`
  let records: Records
  const area = {
    get: async (k: string | string[]) => Object.fromEntries([k].flat().filter(x => x in local).map(x => [x, structuredClone(local[x])])),
    set: async (o: object) => { Object.assign(local, structuredClone(o)); records.storageChanged(Object.keys(o)) },
    remove: async (k: string | string[]) => { for (const x of [k].flat()) delete local[x]; records.storageChanged([k].flat()) },
  }
  const s = {
    local, area, took: vi.fn(), state: vi.fn(),
    db: (ws = 'default') => { if (!dbs.has(ws)) dbs.set(ws, new DevFlowDB(`${mark}/${ws}`)); return dbs.get(ws)! },
    /** What a person does there. */
    do: async <N extends string>(action: N, input: unknown, ws = 'default') => using(s.db(ws), async () => (await execute(action, input)).result),
    wipe: async () => { await s.db().delete(); dbs.delete('default'); for (const k of Object.keys(local)) delete local[k] },
    workspaces: async () => local.devflow_workspaces?.length ? local.devflow_workspaces as Workspace[] : [PERSONAL],
    link: null as unknown as ReturnType<typeof createLink>,
  }
  records = createRecords({
    role, took: s.took, state: s.state, database: s.db, area: area as never, workspaces: s.workspaces,
    settle: (ws, gone) => using(s.db(ws), () => (role === 'app' ? settleIfNeeded : settlePlacesIfNeeded)(gone)),
    removeWorkspace: async id => { const list = await s.workspaces(); if (list.length > 1) await area.set({ devflow_workspaces: list.filter(w => w.id !== id) }) },
  })
  s.link = createLink({}, () => {}, records)
  ends.push(() => records.end())
  return s
}
type Side = ReturnType<typeof side>
let ends: (() => void)[] = []
let app: Side, ext: Side, sent: string[], cut: () => void
function connect() {
  let on = true
  const wire = (to: () => any) => (m: unknown) => { const text = JSON.stringify(m); expect(Buffer.byteLength(text)).toBeLessThan(1_000_000); sent.push(text); setTimeout(() => { if (on) void to().receive(JSON.parse(text)) }) }
  const a: any = app.link.attach(wire(() => e))
  const e: any = ext.link.attach(wire(() => a))
  cut = () => { on = false; a.close(); e.close() }
}
const settled = { timeout: 4000, interval: 20 }
const all = async (s: Side, ws = 'default') => {
  const db = s.db(ws)
  return Object.fromEntries(await Promise.all(['projects', 'tasks', 'notes', 'docs', 'files', 'folders', 'activity', 'conflicts'].map(async t => [t, (await db.table(t).toArray()).map(hashOf).sort()])))
}
const inStep = (ws?: string) => vi.waitFor(async () => expect(await all(app, ws)).toEqual(await all(ext, ws)), settled)
const title = (s: Side, id: string) => s.db().tasks.get(id).then(t => t?.title)

beforeEach(() => {
  sent = []; ends = []
  vi.stubGlobal('chrome', { storage: { local: { get: async () => ({}), set: async () => {}, remove: async () => {} }, session: { get: async () => ({}), remove: async () => {} } } })
  app = side('app'); ext = side('extension')
})
afterEach(() => { cut?.(); ends.forEach(f => f()); vi.unstubAllGlobals() })

test('a new app gets everything, then each change goes over as it is made, both ways', async () => {
  const p = await ext.do('project.create', { name: 'Dev Flow' })
  const t = await ext.do('task.create', { projectId: p.id, title: 'One' })
  connect()
  await inStep()
  expect(await title(app, t.id)).toBe('One')
  await app.do('task.update', { id: t.id, title: 'Two' })
  await vi.waitFor(async () => expect(await title(ext, t.id)).toBe('Two'), settled)
  const note = await ext.do('note.create', { projectId: p.id, body: 'Hello 👋' })
  await vi.waitFor(async () => expect((await app.db().notes.get(note.id))?.body).toBe('Hello 👋'), settled)
  await inStep()
  // Then it is quiet.
  await new Promise(r => setTimeout(r, 200))
  const before = sent.length
  await new Promise(r => setTimeout(r, 200))
  expect(sent.length).toBe(before)
})

test('what both did while one was closed comes together, field by field', async () => {
  const t = await ext.do('task.create', { projectId: null, title: 'One', labels: ['a'] })
  connect(); await inStep()
  await vi.waitFor(async () => expect(await ext.db().linkBase.get(`tasks/${t.id}`)).toBeTruthy(), settled) // until the answer is there too
  cut()
  await ext.do('task.update', { id: t.id, title: 'Renamed', labels: ['a', 'b'] })
  await app.do('task.update', { id: t.id, priority: 'High', labels: ['a', 'c'] })
  connect(); await inStep()
  const now = (await app.db().tasks.get(t.id))!
  expect(now).toMatchObject({ title: 'Renamed', priority: 'High' })
  expect([...now.labels].sort()).toEqual(['a', 'b', 'c'])
  expect(await app.db().conflicts.count()).toBe(0)
})

test('closed before the first answer came, and both changed it after: the later one is used and the other title is kept', async () => {
  const t = await ext.do('task.create', { projectId: null, title: 'One' })
  app.took.mockImplementation(() => cut())
  connect(); await inStep()
  app.took.mockReset()
  expect(await ext.db().linkBase.count()).toBe(0)
  await ext.do('task.update', { id: t.id, title: 'Renamed' })
  await new Promise(r => setTimeout(r, 5))
  await app.do('task.update', { id: t.id, priority: 'High' })
  connect(); await inStep()
  expect(await app.db().tasks.get(t.id)).toMatchObject({ title: 'One', priority: 'High' })
  expect(await app.db().conflicts.toArray()).toContainEqual(expect.objectContaining({ recordId: t.id, field: 'title', local: 'One', remote: 'Renamed' }))
})

test.each(['app', 'extension'] as const)('a project deleted for good in the %s is back when something was added to it in the other', async where => {
  const [here, there] = where === 'app' ? [app, ext] : [ext, app]
  const p = await ext.do('project.create', { name: 'Dev Flow' })
  await ext.do('task.create', { projectId: p.id, title: 'Old' })
  const empty = await ext.do('project.create', { name: 'Other' })
  await ext.do('task.create', { projectId: empty.id, title: 'Goes' })
  connect(); await inStep(); cut()
  for (const { id } of [p, empty]) await here.do('project.delete', { id })
  await here.do('trash.empty', {})
  await there.do('task.create', { projectId: p.id, title: 'New' })
  connect()
  const names = async (s: Side) => [(await s.db().projects.toArray()).map(x => x.name), (await s.db().tasks.toArray()).map(t => t.title)]
  await vi.waitFor(async () => { for (const s of [app, ext]) expect(await names(s)).toEqual([['Dev Flow'], ['New']]) }, settled)
  await inStep()
})

test('the same text changed in both: the later one is used and the other is kept, on both sides', async () => {
  const t = await ext.do('task.create', { projectId: null, title: 'One' })
  connect(); await inStep(); cut()
  await ext.do('task.update', { id: t.id, title: 'Earlier' })
  await new Promise(r => setTimeout(r, 5))
  await app.do('task.update', { id: t.id, title: 'Later' })
  connect()
  await vi.waitFor(async () => expect(await title(ext, t.id)).toBe('Later'), settled)
  await inStep()
  expect(await ext.db().conflicts.toArray()).toMatchObject([{ field: 'title', local: 'Later', remote: 'Earlier' }])
  await ext.db().conflicts.clear()
  await vi.waitFor(async () => expect(await app.db().conflicts.count()).toBe(0), settled)
})

test('typing while the last change is on its way asks nothing and loses nothing', async () => {
  const t = await ext.do('task.create', { projectId: null, title: '0' })
  connect(); await inStep()
  for (let i = 1; i <= 30; i++) { await ext.do('task.update', { id: t.id, title: 'x'.repeat(i) }); await new Promise(r => setTimeout(r, i % 7 * 5)) }
  await vi.waitFor(async () => expect(await title(app, t.id)).toBe('x'.repeat(30)), settled)
  await inStep()
  expect(await title(ext, t.id)).toBe('x'.repeat(30))
  expect(await ext.db().conflicts.count()).toBe(0)
})

test('deleting forever goes over, also for what was deleted while the other was closed', async () => {
  const [a, b, c] = await Promise.all(['a', 'b', 'c'].map(x => ext.db().tasks.count().then(() => x)))
  const made = [] as string[]
  for (const x of [a, b, c]) made.push((await ext.do('task.create', { projectId: null, title: x })).id)
  connect(); await inStep()
  await app.do('task.trash', { id: made[0] }).catch(() => app.db().tasks.update(made[0], { deletedAt: new Date().toISOString() }))
  await inStep()
  await app.do('trash.empty', {})
  await vi.waitFor(async () => expect(await ext.db().tasks.get(made[0])).toBeUndefined(), settled)
  cut()
  await ext.db().tasks.delete(made[1])
  connect()
  await vi.waitFor(async () => expect(await app.db().tasks.get(made[1])).toBeUndefined(), settled)
  await inStep()
  expect(await app.db().tasks.count()).toBe(1)
})

test('an app whose data was wiped deletes nothing: it gets everything again', async () => {
  const t = await ext.do('task.create', { projectId: null, title: 'Kept' })
  connect(); await inStep(); cut()
  await app.wipe()
  connect(); await inStep()
  expect(await title(ext, t.id)).toBe('Kept')
  expect(await title(app, t.id)).toBe('Kept')
})

test('the first meeting of two with versions of their own: the newer, and the older is kept when no backup has it', async () => {
  const t = await ext.do('task.create', { projectId: null, title: 'One' })
  await app.db().tasks.put((await ext.db().tasks.get(t.id))!)
  await app.do('task.update', { id: t.id, title: 'From the app' })
  await new Promise(r => setTimeout(r, 5))
  await ext.do('task.update', { id: t.id, title: 'From the extension' })
  connect()
  await vi.waitFor(async () => expect(await title(app, t.id)).toBe('From the extension'), settled)
  await inStep()
  expect(await app.db().conflicts.toArray()).toMatchObject([{ local: 'From the extension', remote: 'From the app' }])
})

test('two tasks given the same number are told apart', async () => {
  const p = await ext.do('project.create', { name: 'Dev Flow' })
  connect(); await inStep(); cut()
  await ext.do('task.create', { projectId: p.id, title: 'A' })
  await app.do('task.create', { projectId: p.id, title: 'B' })
  connect()
  await vi.waitFor(async () => expect((await ext.db().tasks.toArray()).map(t => t.number).sort()).toEqual([1, 2]), settled)
  await inStep()
})

test('a file too big for one message arrives whole', async () => {
  const data = Buffer.from(Uint8Array.from({ length: 1_500_000 }, (_, i) => i * 7 % 251)).toString('base64')
  connect(); await inStep()
  await ext.db().files.put({ id: '01ARZ3NDEKTSV4RRFFQ69G5FAV', data })
  await vi.waitFor(async () => expect((await app.db().files.get('01ARZ3NDEKTSV4RRFFQ69G5FAV'))?.data === data).toBe(true), settled)
  const body = 'é“”\\"👋'.repeat(120_000)
  await app.db().files.put({ id: '01ARZ3NDEKTSV4RRFFQ69G5FAW', data: body })
  await vi.waitFor(async () => expect((await ext.db().files.get('01ARZ3NDEKTSV4RRFFQ69G5FAW'))?.data === body).toBe(true), settled)
})

test('workspaces and their settings go over too, with what is in them', async () => {
  const work = { id: 'w2', name: 'Work', logo: {}, color: 'red', createdAt: '2026-01-01T00:00:00.000Z' }
  await ext.area.set({ devflow_workspaces: [{ ...PERSONAL, name: 'Mine' }, work], 'devflow_sync_minutes@w2': 60 })
  const t = await ext.do('task.create', { projectId: null, title: 'At work' }, 'w2')
  connect()
  await vi.waitFor(async () => expect((await app.db('w2').tasks.get(t.id))?.title).toBe('At work'), settled)
  expect((await app.workspaces()).map(w => w.name)).toEqual(['Mine', 'Work'])
  expect(app.local['devflow_sync_minutes@w2']).toBe(60)
  await app.area.set({ devflow_workspaces: [...await app.workspaces(), { ...work, id: 'w3', name: 'New' }] })
  await vi.waitFor(async () => expect((await ext.workspaces()).map(w => w.name)).toEqual(['Mine', 'Work', 'New']), settled)
  const u = await app.do('task.create', { projectId: null, title: 'In the new one' }, 'w3')
  await vi.waitFor(async () => expect((await ext.db('w3').tasks.get(u.id))?.title).toBe('In the new one'), settled)
  await ext.area.set({ devflow_workspaces: (await ext.workspaces()).filter(w => w.id !== 'w2') })
  await vi.waitFor(async () => expect((await app.workspaces()).map(w => w.id)).toEqual(['default', 'w3']), settled)
})

test('what the link brings never reaches GitHub by itself, and a backup from one side is the other’s too', async () => {
  const t = await ext.do('task.create', { projectId: null, title: 'One' })
  await ext.db().backup.put({ id: 'backup', owner: 'octo', repo: 'devflow-backup', branch: 'main', lastCommit: null, lastSyncAt: null, lastError: null, paused: null })
  ctx.gh.addRepo?.('octo/devflow-backup', { private: true })
  connect(); await inStep()
  // The app learns where the backup is.
  await vi.waitFor(async () => expect((await app.db().backup.get('backup'))?.repo).toBe('devflow-backup'), settled)
  useDatabase(app.db())
  const first = await syncBackup(client()).catch(e => { throw new Error(`backup: ${e.message}`) })
  expect(first.pushed).toBeGreaterThan(0)
  const config = (await app.db().backup.get('backup'))!
  const shas = Object.fromEntries((await app.db().syncBase.toArray()).map(b => [b.path, b.sha]))
  useDatabase(ext.db())
  expect(await adoptBackup(config as never, shas)).toBe(true)
  // From here on the extension backs up as if it had made that one: nothing to send, then only its own change.
  expect(await syncBackup(client())).toMatchObject({ pulled: 0, pushed: 0, conflicts: 0 })
  cut()
  await ext.do('task.update', { id: t.id, title: 'Two' })
  useDatabase(ext.db())
  expect(await syncBackup(client())).toMatchObject({ pulled: 0, conflicts: 0 })
})

test('a turn that fails on either side is made up for: nothing is left behind, and they go on', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const t = await ext.do('task.create', { projectId: null, title: 'One' })
  connect(); await inStep()
  for (const [s, other] of [[ext, app], [app, ext]] as const) {
    // As in the app's own browser, where a transaction can end too soon.
    const broken = vi.spyOn(s.db(), 'transaction').mockImplementationOnce((() => Promise.reject(new Error('Transaction committed too early.'))) as never)
    await s.db().tasks.update(t.id, { title: `From ${s.local === ext.local ? 'ext' : 'app'}`, updatedAt: new Date().toISOString() })
    await vi.waitFor(() => expect(broken.mock.calls.length).toBeGreaterThan(0), settled)
    await vi.waitFor(async () => expect(await title(other, t.id)).toBe(await title(s, t.id)), settled)
    await inStep()
    broken.mockRestore()
  }
  expect(warn).toHaveBeenCalled()
  await app.do('task.update', { id: t.id, title: 'Still going' })
  await vi.waitFor(async () => expect(await title(ext, t.id)).toBe('Still going'), settled)
  warn.mockRestore()
})

test('a master password set in one opens in the other, and two that were set apart are both kept', async () => {
  const made = async (s: Side, password: string, title: string) => {
    const { id, ring, keys } = await newRing(password), record = newId()
    await s.do('passwords.keys', { id, ring, replaces: [], entries: [] })
    await s.do('passwords.save', { id: record, projectId: null, due: null, versions: [await sealEntry(keys, record, entryOf({ title }))], was: [] })
    return { id, record, password, title }
  }
  const rings = async (s: Side) => ((await s.db().kv.get('secrets:rings'))?.value ?? {}) as Rings
  const mine = await made(ext, 'velvet otter juggles nine lamps', 'Mine'), theirs = await made(app, 'quiet harbour paints purple soup', 'Theirs')
  connect()
  await vi.waitFor(async () => {
    for (const s of [app, ext]) expect([Object.keys(await rings(s)).sort(), await s.db().secrets.count()]).toEqual([[mine.id, theirs.id].sort(), 2])
  }, settled)
  for (const s of [app, ext]) for (const { id, record, password, title } of [mine, theirs]) {
    const keys = await openRing(id, (await rings(s))[id] as Ring, { password })
    expect((await openEntry(keys, record, (await s.db().secrets.get(record))!.versions)).title).toBe(title)
  }
}, 20_000)
