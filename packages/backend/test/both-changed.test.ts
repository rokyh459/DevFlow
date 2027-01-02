import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bytesToBase64 } from '@devflow/core/b64'
import { execute, setJournal } from '@devflow/core/actions/registry'
import type { DevFlowDB } from '@devflow/core/database/db'
import type { Doc } from '@devflow/core/model/schemas'
import { on, viaGitHub, viaServer } from '../../../tests/support/devices'
import { db, project } from '../../../tests/support/helpers'

/* Two devices changed the same thing before either heard of the other. The same has to come of it wherever it is kept. */

vi.setConfig({ testTimeout: 20_000 }) // several devices, each with a database of its own
const data = (text: string) => bytesToBase64(new TextEncoder().encode(text))

beforeEach(() => () => setJournal(null))

describe.each([['the GitHub backup', viaGitHub], ['a server', viaServer]] as const)('both changed, kept in %s', (_, open) => {
  const attach = async (text: string): Promise<Doc> => (await execute('doc.attach', { projectId: (await project()).id, name: 'plan.pdf', mime: 'application/pdf', data: data(text) })).result
  const replace = (id: string, text: string) => execute('doc.replaceFile', { id, data: data(text) })
  const files = async () => Promise.all((await db.docs.toArray()).map(async d => [d.title, d.file!.size, (await db.files.get(d.id))!.data])).then(x => x.sort())

  it('keeps both versions of a file, and every device has the same two', async () => {
    const kept = open(), a = await kept.device(), doc = await attach('first')
    await kept.sync()
    const b = await kept.device()
    await on(a, () => replace(doc.id, 'from A'))
    await on(b, () => replace(doc.id, 'from B, longer'))
    for (const d of [a, b, a, b]) await on(d, kept.sync)
    const both = [['plan (other version).pdf', 14, data('from B, longer')], ['plan.pdf', 6, data('from A')]]
    for (const d of [a, b]) {
      expect(await on(d, files)).toEqual(both)
      expect(await on(d, () => db.conflicts.count())).toBe(0)
    }
  })

  it('makes no second file when only one changed it, or both changed it to the same', async () => {
    const kept = open(), a = await kept.device(), doc = await attach('first')
    await kept.sync()
    const b = await kept.device()
    await on(a, () => replace(doc.id, 'second'))
    for (const d of [a, b]) await on(d, kept.sync)
    expect(await on(b, files)).toEqual([['plan.pdf', 6, data('second')]])
    for (const d of [a, b]) await on(d, () => replace(doc.id, 'third'))
    for (const d of [a, b, a]) await on(d, kept.sync)
    for (const d of [a, b]) expect(await on(d, files)).toEqual([['plan.pdf', 5, data('third')]])
  })

  it.each([[0, 1], [1, 0]])('brings back a project that was deleted for good while something was added to it (%i first)', async (...order) => {
    const kept = open(), a = await kept.device(), p = await project()
    await execute('task.create', { projectId: p.id, title: 'Old' })
    const other = await execute('project.create', { name: 'Other' })
    await execute('task.create', { projectId: other.result.id, title: 'Goes' })
    await kept.sync()
    const b = await kept.device(), both = order.map(i => [a, b][i])
    await on(a, async () => { for (const id of [p.id, other.result.id]) await execute('project.delete', { id }); await execute('trash.empty', {}) })
    await on(b, () => execute('task.create', { projectId: p.id, title: 'New' }))
    for (const d of [...both, ...both, ...both]) await on(d, kept.sync)
    for (const d of [a, b]) expect(await on(d, async () => [(await db.projects.toArray()).map(x => x.id), (await db.tasks.toArray()).map(t => t.title)])).toEqual([[p.id], ['New']])
  })

  it('puts what was added to a project in Trash there with it', async () => {
    const kept = open(), a = await kept.device(), p = await project()
    await kept.sync()
    const b = await kept.device()
    await on(a, () => execute('project.delete', { id: p.id }))
    const t = await on(b, () => execute('task.create', { projectId: p.id, title: 'New' }))
    for (const d of [a, b, a, b]) await on(d, kept.sync)
    for (const d of [a, b]) expect(await on(d, async () => (await db.tasks.get(t.result.id))!.deletedAt)).toBeTruthy()
    await on(b, () => execute('project.restore', { id: p.id }))
    for (const d of [b, a]) await on(d, kept.sync)
    for (const d of [a, b]) expect(await on(d, () => db.tasks.get(t.result.id))).toMatchObject({ projectId: p.id, deletedAt: null })
  })

  it('puts a text together line by line, and asks only about the same line', async () => {
    const kept = open(), a = await kept.device(), body = 'one\n\ntwo\n\nthree'
    const doc: Doc = (await execute('doc.create', { projectId: (await project()).id, title: 'Plan', body })).result
    await kept.sync()
    const b = await kept.device(), write = (d: DevFlowDB, text: string) => on(d, () => execute('doc.update', { id: doc.id, body: text }))
    await write(a, 'ONE\n\ntwo\n\nthree')
    await write(b, 'one\n\ntwo\n\nTHREE')
    for (const d of [a, b, a]) await on(d, kept.sync)
    for (const d of [a, b]) expect(await on(d, () => db.docs.get(doc.id))).toMatchObject({ body: 'ONE\n\ntwo\n\nTHREE' })
    expect(await on(b, () => db.conflicts.count())).toBe(0)
    await write(a, 'ONE\n\nfrom A\n\nTHREE')
    await write(b, 'ONE\n\nfrom B\n\nTHREE')
    for (const d of [a, b]) await on(d, kept.sync)
    expect(await on(b, () => db.conflicts.toArray())).toMatchObject([{ field: 'body', local: 'ONE\n\nfrom B\n\nTHREE', remote: 'ONE\n\nfrom A\n\nTHREE' }])
  })
})
