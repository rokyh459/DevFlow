import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { execute } from '@devflow/core/actions/registry'
import { shared } from '@devflow/core/database/shared'
import { sources } from '@devflow/core/local/sources'
import { notifyAll } from '@devflow/core/notify/notify'
import { apply } from '@devflow/modules/docs/sources/apply'
import { look } from '@devflow/modules/docs/sources/auto'
import { addFrom } from '@devflow/modules/docs/sources/connect'
import { docsWorker } from '@devflow/modules/docs/worker'
import { db, project } from '../../../tests/support/helpers'
import { computer, helperHere } from '../../../tests/support/helper'

/* A look that finds nothing new costs next to nothing, and one that would find something is never left out. */

let pc: ReturnType<typeof computer>
beforeEach(() => { pc = computer(); pc.use(); helperHere() })
afterEach(() => { vi.restoreAllMocks(); rmSync(pc.home, { recursive: true, force: true }) })
const write = (name: string, text: string) => { const at = path.join(pc.home, 'notes', name); mkdirSync(path.dirname(at), { recursive: true }); writeFileSync(at, text) }
const start = async () => {
  write('a.md', 'a'); write('deep/b.md', 'b')
  return (await addFrom([path.join(pc.home, 'notes')], { projectId: (await project()).id, folderId: null })).ids[0]
}
const again = async (id: string) => {
  const links = await sources.links(), stamps = await sources.stamps([id])
  return (await look(links.find(l => l.link === id)!, links, stamps[id]))!.changes.map(c => [c.path, c.side])
}

it('reads no files and no docs while nothing changed', async () => {
  const id = await start()
  await again(id); await again(id)
  const state = vi.spyOn(sources, 'state'), docs = vi.spyOn(db.docs, 'bulkGet')
  for (let i = 0; i < 3; i++) expect(await again(id)).toEqual([])
  expect([state.mock.calls.length, docs.mock.calls.length]).toEqual([0, 0])
})

it('sees each kind of change at the next look', async () => {
  const id = await start(), doc = async (title: string) => (await db.docs.toArray()).find(d => d.title === title)!
  expect(await again(id)).toEqual([])
  write('a.md', 'A')
  expect(await again(id)).toEqual([['a.md', 'in']])
  expect(await again(id)).toEqual([['a.md', 'in']])
  await execute('doc.update', { id: (await doc('b')).id, body: 'B' })
  expect(await again(id)).toEqual([['a.md', 'in'], ['deep/b.md', 'out']])
  await execute('doc.create', { projectId: (await doc('a')).projectId, folderId: id, title: 'c', body: 'c' })
  expect(await again(id)).toEqual([['a.md', 'in'], ['c.md', 'out'], ['deep/b.md', 'out']])
  await sources.skip(id, 'a.md', true)
  expect(await again(id)).toEqual([['c.md', 'out'], ['deep/b.md', 'out']])
  await sources.auto(id, true)
  write('new.md', 'n')
  expect(await again(id)).toEqual([['c.md', 'out'], ['deep/b.md', 'out']])
  expect((await doc('new')).body).toBe('n')
})

it('gives a change with the whole doc, and works with a helper that knows no stamps', async () => {
  const id = await start(), links = await sources.links()
  write('a.md', 'A')
  const [c] = (await look(links[0], links))!.changes
  expect([links[0].link, c.doc!.body]).toEqual([id, 'a'])
  const runtime = (globalThis as unknown as { chrome: { runtime: { sendMessage(m: { request: { op: string } }): Promise<unknown> } } }).chrome.runtime, real = runtime.sendMessage
  runtime.sendMessage = async m => (m.request.op === 'local.sourceStamps' ? { ok: false, error: 'Unknown database request' } : real(m))
  expect(await again(id)).toEqual([['a.md', 'in']])
})

it('alerts once with a popup while a file is saved again and again, and the alert goes once it is decided', async () => {
  const id = await start(), now = docsWorker.notices![0].now, clock = vi.spyOn(Date, 'now'), begin = Date.now()
  const minute = async (n: number) => { clock.mockReturnValue(begin + n * 60_000); return notifyAll(await now()) }
  const unread = async () => shared.notifications.where('read').equals(0).filter(n => n.kind === 'app.source_changed').count()
  expect(await minute(0)).toEqual([])
  write('a.md', 'one')
  expect((await minute(1)).map(n => n.popup)).toEqual([true])
  expect(await minute(2)).toEqual([])
  write('a.md', 'two!')
  expect((await minute(3)).map(n => n.popup)).toEqual([false])
  expect(await unread()).toBe(2)
  const links = await sources.links(), found = (await look(links.find(l => l.link === id)!, links))!
  await apply(found, found.changes.map(change => ({ change, take: 'disk' })))
  await minute(4)
  expect(await unread()).toBe(0)
})
