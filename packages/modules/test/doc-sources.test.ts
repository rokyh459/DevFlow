import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { undoRun } from '@devflow/core/actions/registry'
import { useDatabase, type DevFlowDB } from '@devflow/core/database/db'
import { decide, sources } from '@devflow/core/local/sources'
import { setUpBackup } from '@devflow/backend/github/sync/backup'
import { syncBackup } from '@devflow/backend/github/sync/engine'
import { apply, decline } from '@devflow/modules/docs/sources/apply'
import { check, type Checked } from '@devflow/modules/docs/sources/check'
import { addFrom, listenTo } from '@devflow/modules/docs/sources/connect'
import { docsWorker } from '@devflow/modules/docs/worker'
import { client, db, execute, newDevice, project } from '../../../tests/support/helpers'
import { computer, helperHere } from '../../../tests/support/helper'

let pc: ReturnType<typeof computer>
const made: string[] = []
const newComputer = () => { const c = computer(); made.push(c.home); c.use(); return c }
const at = (file: string) => path.join(pc.home, 'work', file)
const write = (file: string, text: string | Uint8Array) => { mkdirSync(path.dirname(at(file)), { recursive: true }); writeFileSync(at(file), text) }
const read = (file: string) => readFileSync(at(file), 'utf8')
const look = async (id: string): Promise<Checked> => { const all = await sources.links(); return (await check(all.find(l => l.link === id)!, all))! }
const sides = async (id: string) => (await look(id)).changes.map(c => [c.path, c.side])
const bodyOf = async (id: string) => (await db.docs.get(id))!.body
const use = async (id: string, take: 'disk' | 'app' | 'both') => { const c = await look(id); await apply(c, c.changes.map(change => ({ change, take }))) }
const lastRun = async () => (await db.runs.orderBy('at').filter(r => !r.quiet && r.action.startsWith('source.')).last())!.id

beforeEach(() => { pc = newComputer(); helperHere() })
afterEach(() => { for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true }) })

describe('what there is to decide', () => {
  const base = { disk: 'a', app: 'a' }
  it.each([
    ['nothing changed', 'a', 'a', base, null, null],
    ['changed on this computer', 'b', 'a', base, null, 'in'],
    ['changed in DevFlow', 'a', 'b', base, null, 'out'],
    ['changed on both sides', 'b', 'c', base, null, 'both'],
    ['changed to the same on both', 'b', 'b', base, null, 'agreed'],
    ['deleted on this computer', null, 'a', base, null, 'in'],
    ['deleted here and changed in DevFlow', null, 'b', base, null, 'both'],
    ['put in Trash in DevFlow', 'a', null, base, null, null],
    ['put in Trash in DevFlow, then changed here', 'b', null, base, null, 'in'],
    ['gone on both sides', null, null, base, null, 'agreed'],
    ['new on this computer', 'a', null, null, null, 'in'],
    ['new in DevFlow', null, 'a', null, null, 'out'],
    ['never agreed on', 'a', 'b', null, null, 'both'],
    ['declined', 'b', 'a', base, { disk: 'b', app: 'a' }, null],
    ['declined, then changed again', 'c', 'a', base, { disk: 'b', app: 'a' }, 'in'],
    ['declined, then changed in DevFlow', 'b', 'd', base, { disk: 'b', app: 'a' }, 'both'],
    ['a declined deletion', null, 'a', base, { disk: null, app: 'a' }, null],
  ] as const)('%s', (_, sha, app, was, declined, side) => { expect(decide({ sha, base: was, declined }, app)).toBe(side) })
})

describe('a doc that listens to a file', () => {
  const start = async (text = 'one\n\ntwo\n\nthree') => { write('plan.md', text); return (await addFrom([at('plan.md')], { projectId: (await project()).id, folderId: null })).ids[0] }

  it('shows a change, takes it when applied, and asks again at the next one', async () => {
    const id = await start()
    expect(await db.docs.get(id)).toMatchObject({ title: 'plan', format: 'md', body: 'one\n\ntwo\n\nthree', source: { folder: null, path: 'plan.md' } })
    expect(await sides(id)).toEqual([])
    write('plan.md', 'ONE\n\ntwo\n\nthree')
    expect(await sides(id)).toEqual([['', 'in']])
    expect(await bodyOf(id)).toBe('one\n\ntwo\n\nthree')
    await use(id, 'disk')
    expect([await bodyOf(id), await sides(id)]).toEqual(['ONE\n\ntwo\n\nthree', []])
    write('plan.md', 'again')
    expect(await sides(id)).toEqual([['', 'in']])
  })

  it('declines one version, and asks about the next', async () => {
    const id = await start()
    write('plan.md', 'no')
    const c = await look(id)
    await decline(c, c.changes)
    expect([await sides(id), await bodyOf(id), read('plan.md')]).toEqual([[], 'one\n\ntwo\n\nthree', 'no'])
    write('plan.md', 'yes')
    expect(await sides(id)).toEqual([['', 'in']])
  })

  it('puts what was written in DevFlow in the file, only when asked, and keeps its line ends', async () => {
    const id = await start('one\r\n\r\ntwo')
    expect([await bodyOf(id), await sides(id)]).toEqual(['one\n\ntwo', []])
    await execute('doc.update', { id, body: 'one\n\nTWO' })
    expect([await sides(id), read('plan.md')]).toEqual([[['', 'out']], 'one\r\n\r\ntwo'])
    await use(id, 'app')
    expect([await sides(id), read('plan.md')]).toEqual([[], 'one\r\n\r\nTWO'])
  })

  it('writes a text put together from both to both', async () => {
    const id = await start()
    write('plan.md', 'ONE\n\ntwo\n\nthree')
    await execute('doc.update', { id, body: 'one\n\ntwo\n\nTHREE' })
    const c = await look(id)
    expect(c.changes[0].side).toBe('both')
    await apply(c, [{ change: c.changes[0], take: 'text', text: 'ONE\n\ntwo\n\nTHREE' }])
    expect([await bodyOf(id), read('plan.md'), await sides(id)]).toEqual(['ONE\n\ntwo\n\nTHREE', 'ONE\n\ntwo\n\nTHREE', []])
  })

  it('does nothing with a version that is no longer there', async () => {
    const id = await start()
    write('plan.md', 'seen')
    const c = await look(id)
    write('plan.md', 'later')
    await expect(apply(c, [{ change: c.changes[0], take: 'disk' }])).rejects.toThrow(/changed on this computer just now/)
    const d = await look(id)
    await execute('doc.update', { id, body: 'written meanwhile' })
    await expect(apply(d, [{ change: d.changes[0], take: 'disk' }])).rejects.toThrow(/changed in DevFlow just now/)
    expect([await bodyOf(id), read('plan.md')]).toEqual(['written meanwhile', 'later'])
  })

  it('asks about the file again after an undo, and doesn’t offer to put the old text in it', async () => {
    const id = await start()
    write('plan.md', 'new')
    await use(id, 'disk')
    await undoRun(await lastRun())
    expect([await bodyOf(id), await sides(id)]).toEqual(['one\n\ntwo\n\nthree', [['', 'in']]])
  })

  it('keeps two versions of a picture as two files', async () => {
    write('logo.png', new Uint8Array([1, 0, 2]))
    const { ids: [id] } = await addFrom([at('logo.png')], { projectId: (await project()).id, folderId: null })
    write('logo.png', new Uint8Array([1, 0, 3]))
    await execute('doc.replaceFile', { id, data: 'AQAE' })
    await use(id, 'both')
    const all = await db.docs.toArray()
    expect(await Promise.all(all.map(async d => [d.title, (await db.files.get(d.id))!.data])).then(x => x.sort())).toEqual([['logo (from DevFlow).png', 'AQAE'], ['logo.png', 'AQAD']])
    expect(await sides(id)).toEqual([])
  })

  it('stops, and leaves both as they are', async () => {
    const id = await start()
    await sources.unlink(id)
    write('plan.md', 'later')
    expect([await sources.links(), await bodyOf(id)]).toEqual([[], 'one\n\ntwo\n\nthree'])
  })
})

describe('a folder that listens', () => {
  const start = async () => {
    write('spec/a.md', 'a'); write('spec/deep/b.md', 'b'); write('spec/deep/er/c.csv', '1,2')
    return (await addFrom([at('spec')], { projectId: (await project()).id, folderId: null })).ids[0]
  }
  const tree = async () => {
    const folders = new Map((await db.folders.toArray()).map(f => [f.id, f.name]))
    return (await db.docs.toArray()).filter(d => !d.deletedAt).map(d => `${folders.get(d.folderId!)}/${d.title}`).sort()
  }

  it('brings in every file with its folders, as one thing to undo', async () => {
    const id = await start()
    expect([await tree(), await sides(id)]).toEqual([['deep/b', 'er/c.csv', 'spec/a'], []])
    await undoRun(await lastRun())
    expect([await tree(), (await db.folders.toArray()).every(f => f.deletedAt)]).toEqual([[], true])
  })

  it('asks about each file: changed, new and deleted, and each can be decided by itself', async () => {
    const id = await start()
    write('spec/a.md', 'A'); write('spec/new/d.md', 'd'); rmSync(at('spec/deep/b.md'))
    const c = await look(id)
    expect(c.changes.map(x => [x.path, x.side, x.disk === null, x.app === null])).toEqual([['a.md', 'in', false, false], ['deep/b.md', 'in', true, false], ['new/d.md', 'in', false, true]])
    await decline(c, [c.changes[0]])
    await apply(c, c.changes.slice(1).map(change => ({ change, take: 'disk' as const })))
    expect([await tree(), await sides(id)]).toEqual([['er/c.csv', 'new/d', 'spec/a'], []])
    expect((await db.docs.toArray()).find(d => d.title === 'a')!.body).toBe('a')
    expect((await db.docs.toArray()).find(d => d.title === 'b')!.deletedAt).toBeTruthy()
  })

  it('offers a doc made in DevFlow to the computer, and never deletes a file there', async () => {
    const id = await start(), a = (await db.docs.toArray()).find(d => d.title === 'a')!
    await execute('doc.create', { projectId: a.projectId, folderId: id, title: 'What/why?', body: 'x' })
    await execute('doc.delete', { id: a.id })
    expect(await sides(id)).toEqual([['What-why-.md', 'out']])
    await use(id, 'app')
    expect([read('spec/What-why-.md'), read('spec/a.md'), await sides(id)]).toEqual(['x', 'a', []])
    const doc = (await db.docs.toArray()).find(d => d.title === 'What/why?')!
    await execute('doc.update', { id: doc.id, title: 'Another title' })
    expect(await sides(id)).toEqual([])
  })

  it('leaves one file alone while the rest goes on', async () => {
    const id = await start()
    await sources.skip(id, 'a.md', true)
    write('spec/a.md', 'A'); write('spec/deep/b.md', 'B')
    expect(await sides(id)).toEqual([['deep/b.md', 'in']])
    await sources.skip(id, 'a.md', false)
    expect(await sides(id)).toEqual([['a.md', 'in'], ['deep/b.md', 'in']])
  })

  it('says a folder is gone, and calls none of its files deleted', async () => {
    const id = await start()
    rmSync(at('spec'), { recursive: true })
    await expect(look(id)).rejects.toThrow(/isn’t there any more/)
    expect(await docsWorker.notices![0].now()).toEqual([])
  })

  it('that was in DevFlow already is paired by name, and only what differs is asked about', async () => {
    const p = await project(), f = (await execute('folder.create', { projectId: p.id, name: 'Notes' })).result
    for (const [title, body] of [['a', 'a'], ['b', 'mine']]) await execute('doc.create', { projectId: p.id, folderId: f.id, title, body })
    write('n/a.md', 'a'); write('n/b.md', 'theirs')
    await listenTo(f, at('n'))
    expect(await sides(f.id)).toEqual([['b.md', 'both']])
    expect((await db.docs.toArray()).find(d => d.title === 'a')!.source).toEqual({ folder: f.id, path: 'a.md' })
    await expect(listenTo(f, at('n/a.md'))).rejects.toThrow('Choose a folder.')
  })
})

it('tells once about each change, and again about the next', async () => {
  write('plan.md', 'one')
  const { ids: [id] } = await addFrom([at('plan.md')], { projectId: (await project()).id, folderId: null }), now = docsWorker.notices![0].now
  expect(await now()).toEqual([])
  write('plan.md', 'two')
  const [first] = await now()
  expect(first).toMatchObject({ kind: 'app.source_changed', title: '“plan” has a change to apply', route: expect.stringMatching(new RegExp(`/docs/${id}$`)) })
  expect((await now())[0].dedupeKey).toBe(first.dedupeKey)
  write('plan.md', 'three')
  expect((await now())[0].dedupeKey).not.toBe(first.dedupeKey)
})

it('looks in the background as often as was chosen, and never when only asked to', async () => {
  write('plan.md', 'one')
  const { ids: [id] } = await addFrom([at('plan.md')], { projectId: (await project()).id, folderId: null }), now = async () => (await docsWorker.notices![0].now()).length
  const start = Date.now(), clock = vi.spyOn(Date, 'now').mockReturnValue(start), after = (s: number) => clock.mockReturnValue(start + s * 1000)
  try {
    await sources.every(id, 300)
    expect(await now()).toBe(0)
    write('plan.md', 'two')
    after(240)
    expect(await now()).toBe(0)
    // The worker's minutes aren't exact.
    after(299)
    expect(await now()).toBe(1)
    await sources.every(id, 0)
    after(90_000)
    expect(await now()).toBe(0)
    expect((await look(id)).link.every).toBe(0)
  } finally { clock.mockRestore() }
})

it('says the helper is too old to list files, instead of showing a folder without any', async () => {
  write('spec/a.md', 'a')
  expect((await sources.browse(at('spec'))).files).toEqual([{ name: 'a.md', path: at('spec/a.md') }])
  const runtime = (globalThis as unknown as { chrome: { runtime: { sendMessage: unknown } } }).chrome.runtime
  runtime.sendMessage = async () => ({ ok: true, result: { path: at('spec'), parent: at(''), git: false, folders: [] } })
  await expect(sources.browse(at('spec'))).rejects.toThrow(/older than DevFlow. Reload/)
})

it('several files and folders come in together, listen each by itself, and are undone as one', async () => {
  write('plan.md', 'plan'); write('x/notes/a.md', 'a'); write('y/notes/b.md', 'b'); write('y/plan.md', 'other plan')
  const place = { projectId: (await project()).id, folderId: null }, all = ['plan.md', 'x/notes', 'y/notes', 'y/plan.md', 'plan.md']
  const { ids, folders, deaf } = await addFrom(all.map(at), place)
  expect([ids.length, folders.length, deaf]).toEqual([4, 2, []])
  expect((await db.folders.toArray()).map(f => f.name).sort()).toEqual(['notes', 'notes 2'])
  expect((await db.docs.toArray()).map(d => d.body).sort()).toEqual(['a', 'b', 'other plan', 'plan'])
  write('y/plan.md', 'changed'); write('y/notes/b.md', 'B')
  expect(await Promise.all(ids.map(async id => (await sides(id)).length))).toEqual([0, 1, 0, 1])
  const run = (await db.runs.orderBy('at').filter(r => r.action === 'source.add').last())!
  expect(run.summary).toBe('Added 2 files and 2 folders from this computer')
  await undoRun(run.id)
  expect((await db.docs.toArray()).every(d => d.deletedAt)).toBe(true)
})

it('brings in nothing when one of them can’t be read', async () => {
  write('plan.md', 'plan')
  const place = { projectId: (await project()).id, folderId: null }
  await expect(addFrom([at('plan.md'), at('gone.md')], place)).rejects.toThrow('There is nothing at')
  expect([await db.docs.count(), await sources.links()]).toEqual([0, []])
  await expect(addFrom(Array.from({ length: 101 }, () => at('plan.md')), place)).rejects.toThrow('Choose up to 100')
})

it('on two computers: what one applies is offered to the other’s file, and both changed is put together', async () => {
  const device = async () => { const d = await newDevice(); await setUpBackup(client()); await syncBackup(client()); return d }
  const a = { db: await device(), pc }
  write('plan.md', 'one\n\ntwo\n\nthree')
  const { ids: [id] } = await addFrom([at('plan.md')], { projectId: (await project()).id, folderId: null })
  await syncBackup(client())
  const b = { db: await device(), pc: newComputer() }
  const on = async <T>(d: { db: DevFlowDB; pc: typeof pc }, work: () => Promise<T>) => { useDatabase(d.db); pc = d.pc; pc.use(); return work() }
  await on(b, async () => {
    write('plan.md', 'one\n\ntwo\n\nthree')
    await listenTo((await db.docs.get(id))!, at('plan.md'))
    expect(await sides(id)).toEqual([])
  })
  await on(a, async () => { write('plan.md', 'ONE\n\ntwo\n\nthree'); await use(id, 'disk'); await syncBackup(client()) })
  await on(b, async () => {
    await syncBackup(client())
    expect([await sides(id), read('plan.md')]).toEqual([[['', 'out']], 'one\n\ntwo\n\nthree'])
    write('plan.md', 'one\n\ntwo\n\nTHREE')
    const c = await look(id)
    expect(c.changes[0].side).toBe('both')
    await apply(c, [{ change: c.changes[0], take: 'text', text: 'ONE\n\ntwo\n\nTHREE' }])
    await syncBackup(client())
  })
  await on(a, async () => { await syncBackup(client()); await use(id, 'app') })
  for (const d of [a, b]) await on(d, async () => { expect([read('plan.md'), await bodyOf(id), await sides(id)]).toEqual(['ONE\n\ntwo\n\nTHREE', 'ONE\n\ntwo\n\nTHREE', []]) })
  expect(existsSync(at('plan.md'))).toBe(true)
})
