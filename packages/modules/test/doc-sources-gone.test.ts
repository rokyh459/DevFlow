import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { execute, undoRun } from '@devflow/core/actions/registry'
import { getUsual, setUsual, sources, USUAL_KEY, type Gone } from '@devflow/core/local/sources'
import { setLocal } from '@devflow/core/session'
import { apply } from '@devflow/modules/docs/sources/apply'
import { look } from '@devflow/modules/docs/sources/auto'
import { addFrom } from '@devflow/modules/docs/sources/connect'
import { db, project } from '../../../tests/support/helpers'
import { computer, helperHere } from '../../../tests/support/helper'

/* What becomes of the docs of files that were renamed, moved or deleted on the computer. */

let pc: ReturnType<typeof computer>
beforeEach(() => { pc = computer(); pc.use(); helperHere() })
afterEach(async () => { await setLocal(USUAL_KEY, null); rmSync(pc.home, { recursive: true, force: true }) })
const at = (name: string) => path.join(pc.home, 'notes', name)
const write = (name: string, text: string) => { mkdirSync(path.dirname(at(name)), { recursive: true }); writeFileSync(at(name), text) }
const move = (from: string, to: string) => { mkdirSync(path.dirname(at(to)), { recursive: true }); renameSync(at(from), at(to)) }
const start = async (gone?: Gone, files = ['a.md', 'b.md', 'deep/c.md']) => {
  for (const f of files) write(f, `text of ${f}`)
  const { ids: [id] } = await addFrom([path.join(pc.home, 'notes')], { projectId: (await project()).id, folderId: null })
  if (gone) await sources.gone(id, gone)
  return id
}
const found = async (id: string) => { const all = await sources.links(); return (await look(all.find(l => l.link === id)!, all))! }
const left = async (id: string) => (await found(id)).changes.map(c => [c.path, c.side])
const doc = async (title: string) => (await db.docs.toArray()).filter(d => d.title === title)
/** Every live doc, with the folder it is in. */
const tree = async () => {
  const folders = new Map((await db.folders.toArray()).filter(f => !f.deletedAt).map(f => [f.id, f.name]))
  return (await db.docs.toArray()).filter(d => !d.deletedAt).map(d => `${folders.get(d.folderId!)}/${d.title}`).sort()
}

describe('a renamed or moved file', () => {
  it('keeps its doc, and the folder it leaves empty goes', async () => {
    const id = await start(), [a] = await doc('a'), [c] = await doc('c')
    move('a.md', 'plan.md'); move('deep/c.md', 'other/c.md')
    expect([await left(id), await tree()]).toEqual([[], ['notes/b', 'notes/plan', 'other/c']])
    expect(await db.docs.get(a.id)).toMatchObject({ title: 'plan', body: 'text of a.md', source: { folder: id, path: 'plan.md' } })
    expect((await db.docs.get(c.id))!.source!.path).toBe('other/c.md')
    expect((await db.folders.toArray()).find(f => f.name === 'deep')!.deletedAt).toBeTruthy()
    write('plan.md', 'next')
    expect(await left(id)).toEqual([['plan.md', 'in']])
  })

  it('keeps a title that was chosen in DevFlow, and what was written there meanwhile', async () => {
    const id = await start(), [a] = await doc('a')
    await execute('doc.update', { id: a.id, title: 'My plan', body: 'written here' })
    move('a.md', 'plan.md')
    expect(await left(id)).toEqual([['plan.md', 'out']])
    expect(await db.docs.get(a.id)).toMatchObject({ title: 'My plan', body: 'written here' })
  })

  it('is asked about when it could be either of two, or was edited too', async () => {
    const id = await start()
    write('x.md', 'same'); write('y.md', 'same')
    const c = await found(id)
    await apply(c, c.changes.map(change => ({ change, take: 'disk' })))
    move('x.md', 'x2.md'); move('y.md', 'y2.md'); rmSync(at('a.md')); write('a2.md', 'text of a.md, edited')
    expect(await left(id)).toEqual([['a.md', 'in'], ['a2.md', 'in'], ['x.md', 'in'], ['x2.md', 'in'], ['y.md', 'in'], ['y2.md', 'in']])
  })

  it('is followed once by two that look together', async () => {
    const id = await start()
    move('a.md', 'new/a.md')
    await Promise.all([left(id), left(id)])
    expect((await db.folders.toArray()).filter(f => f.name === 'new')).toHaveLength(1)
  })
})

describe('a deleted file', () => {
  it('is asked about unless something else was chosen', async () => {
    const id = await start()
    await sources.auto(id, true)
    rmSync(at('b.md'))
    expect([await left(id), await tree()]).toEqual([[['b.md', 'in']], ['deep/c', 'notes/a', 'notes/b']])
  })

  it('takes its doc to Trash by itself, with an empty folder, and brings the same one back when it is there again', async () => {
    const id = await start('trash'), [c] = await doc('c')
    rmSync(at('deep'), { recursive: true })
    expect([await left(id), await tree()]).toEqual([[], ['notes/a', 'notes/b']])
    expect((await db.folders.toArray()).find(f => f.name === 'deep')!.deletedAt).toBeTruthy()
    await sources.auto(id, true)
    write('deep/c.md', 'back')
    expect([await left(id), await tree()]).toEqual([[], ['deep/c', 'notes/a', 'notes/b']])
    expect(await db.docs.get(c.id)).toMatchObject({ body: 'back', deletedAt: null })
  })

  it('that was changed in DevFlow as well is never put in Trash by itself, and an undo stays undone', async () => {
    const id = await start('trash')
    await execute('doc.update', { id: (await doc('b'))[0].id, body: 'mine' })
    rmSync(at('b.md'))
    expect(await left(id)).toEqual([['b.md', 'both']])
    rmSync(at('a.md'))
    await left(id)
    await undoRun((await db.runs.orderBy('at').filter(r => r.action === 'source.apply').last())!.id)
    await left(id)
    expect((await doc('a'))[0].deletedAt).toBeNull()
  })

  it('can leave its doc as it is, and goes on when it comes back', async () => {
    const id = await start('keep')
    rmSync(at('b.md'))
    expect([await left(id), await tree()]).toEqual([[], ['deep/c', 'notes/a', 'notes/b']])
    write('b.md', 'text of b.md')
    expect(await left(id)).toEqual([])
    write('b.md', 'next')
    expect(await left(id)).toEqual([['b.md', 'in']])
  })

  it('is always asked about when many go at once', async () => {
    const many = Array.from({ length: 7 }, (_, i) => `n${i}.md`), id = await start('trash', many)
    for (const f of many.slice(0, 6)) rmSync(at(f))
    expect([(await left(id)).length, (await tree()).length]).toEqual([6, 7])
  })

  it('follows the default, which takes only what can be chosen', async () => {
    const id = await start()
    await setUsual({ gone: 'trash' })
    rmSync(at('b.md'))
    expect([await left(id), await tree()]).toEqual([[], ['deep/c', 'notes/a']])
    await setLocal(USUAL_KEY, { gone: 'burn' })
    expect((await getUsual()).gone).toBe('ask')
  })
})
