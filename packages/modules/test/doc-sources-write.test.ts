import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { execute } from '@devflow/core/actions/registry'
import { autoWriteOf, getUsual, setUsual, sources, USUAL_KEY } from '@devflow/core/local/sources'
import { setLocal } from '@devflow/core/session'
import { look } from '@devflow/modules/docs/sources/auto'
import { addFrom } from '@devflow/modules/docs/sources/connect'
import { docsWorker } from '@devflow/modules/docs/worker'
import { db, project } from '../../../tests/support/helpers'
import { computer, helperHere } from '../../../tests/support/helper'

/* Changes in DevFlow that are written to the files without asking: only when that was turned on, and never over anything. */

let pc: ReturnType<typeof computer>
beforeEach(() => { pc = computer(); pc.use(); helperHere() })
afterEach(async () => { await setLocal(USUAL_KEY, null); rmSync(pc.home, { recursive: true, force: true }) })
const at = (name: string) => path.join(pc.home, 'notes', name)
const write = (name: string, text: string) => { mkdirSync(path.dirname(at(name)), { recursive: true }); writeFileSync(at(name), text) }
const read = (name: string) => readFileSync(at(name), 'utf8')
const start = async () => { write('a.md', 'a'); write('b.md', 'b'); return (await addFrom([path.join(pc.home, 'notes')], { projectId: (await project()).id, folderId: null })).ids[0] }
const left = async (id: string) => { const all = await sources.links(); return (await look(all.find(l => l.link === id)!, all))!.changes.map(c => [c.path, c.side]) }
const doc = async (title: string) => (await db.docs.toArray()).find(d => d.title === title)!
const edit = async (title: string, body: string) => execute('doc.update', { id: (await doc(title)).id, body })

it('who already applies changes by itself gets nothing written to the computer', async () => {
  // As it was kept before there was a choice about writing.
  await setLocal(USUAL_KEY, { every: 5, auto: true, gone: 'ask' })
  const id = await start()
  await sources.auto(id, true)
  await edit('a', 'A')
  await execute('doc.create', { projectId: (await doc('a')).projectId, folderId: id, title: 'new', body: 'n' })
  expect(await left(id)).toEqual([['a.md', 'out'], ['new.md', 'out']])
  await docsWorker.notices![0].now()
  expect([read('a.md'), existsSync(at('new.md')), (await getUsual()).autoWrite]).toEqual(['a', false, false])
})

it('follows the default, until it has a choice of its own', async () => {
  const id = await start(), now = async () => autoWriteOf((await sources.links())[0])
  expect(await now()).toBe(false)
  await setUsual({ autoWrite: true })
  expect(await now()).toBe(true)
  await sources.autoWrite(id, false)
  expect(await now()).toBe(false)
  await edit('a', 'A')
  expect([await left(id), read('a.md')]).toEqual([[['a.md', 'out']], 'a'])
  await sources.autoWrite(id, null)
  expect([await left(id), read('a.md')]).toEqual([[], 'A'])
})

it('writes what was edited or made in DevFlow, in the background too, and takes nothing in with it', async () => {
  const id = await start()
  await sources.autoWrite(id, true)
  await edit('a', 'A')
  await execute('doc.create', { projectId: (await doc('a')).projectId, folderId: id, title: 'new', body: 'n' })
  write('b.md', 'B')
  expect((await docsWorker.notices![0].now()).map(n => n.title)).toEqual(['“notes” has a change to apply'])
  expect([read('a.md'), read('new.md'), (await doc('b')).body, await left(id)]).toEqual(['A', 'n', 'b', [['b.md', 'in']]])
})

it('leaves a conflict and a file deleted here alone, and deletes no file for a doc in Trash', async () => {
  const id = await start()
  await sources.autoWrite(id, true)
  write('a.md', 'mine'); await edit('a', 'theirs')
  await execute('doc.delete', { id: (await doc('b')).id })
  expect([await left(id), read('a.md'), read('b.md')]).toEqual([[['a.md', 'both']], 'mine', 'b'])
  rmSync(at('a.md'))
  expect([await left(id), existsSync(at('a.md'))]).toEqual([[['a.md', 'both']], false])
})

it('one that can’t be written stays to decide about, and the others are written', async () => {
  const id = await start(), { projectId } = await doc('a')
  await sources.autoWrite(id, true)
  const sub = (await execute('folder.create', { projectId, parentId: id, name: 'sub' })).result.id
  write('sub', 'a file with the name of the folder')
  await execute('doc.create', { projectId, folderId: sub, title: 'c', body: 'c' })
  await edit('a', 'A')
  expect([await left(id), read('a.md'), read('sub')]).toEqual([[['sub', 'in'], ['sub/c.md', 'out']], 'A', 'a file with the name of the folder'])
})
