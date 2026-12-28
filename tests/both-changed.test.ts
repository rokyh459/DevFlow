import { describe, expect, it } from 'vitest'
import { bytesToBase64 } from '../src/core/github/client'
import { setUpBackup } from '../src/core/sync/backup'
import { syncBackup } from '../src/core/sync/engine'
import type { Doc } from '../src/core/model/schemas'
import { useDatabase, type DevFlowDB } from '../src/database/db'
import { client, db, execute, newDevice, project } from './helpers'

/* Two devices changed the same thing before either heard of the other. */

const data = (text: string) => bytesToBase64(new TextEncoder().encode(text))
const on = async <T>(d: DevFlowDB, fn: () => Promise<T>) => { useDatabase(d); return fn() }
const sync = () => syncBackup(client())
const device = async () => { const made = await newDevice(); await setUpBackup(client()); await sync(); return made }

describe('both changed', () => {
  const attach = async (text: string): Promise<Doc> => (await execute('doc.attach', { projectId: (await project()).id, name: 'plan.pdf', mime: 'application/pdf', data: data(text) })).result
  const replace = (id: string, text: string) => execute('doc.replaceFile', { id, data: data(text) })
  const files = async () => Promise.all((await db.docs.toArray()).map(async d => [d.title, d.file!.size, (await db.files.get(d.id))!.data])).then(x => x.sort())

  it('keeps both versions of a file, and every device has the same two', async () => {
    const a = await device(), doc = await attach('first')
    await sync()
    const b = await device()
    await on(a, () => replace(doc.id, 'from A'))
    await on(b, () => replace(doc.id, 'from B, longer'))
    for (const d of [a, b, a, b]) await on(d, sync)
    const both = [['plan (other version).pdf', 14, data('from B, longer')], ['plan.pdf', 6, data('from A')]]
    for (const d of [a, b]) {
      expect(await on(d, files)).toEqual(both)
      expect(await on(d, () => db.conflicts.count())).toBe(0)
    }
  })

  it('makes no second file when only one changed it, or both changed it to the same', async () => {
    const a = await device(), doc = await attach('first')
    await sync()
    const b = await device()
    await on(a, () => replace(doc.id, 'second'))
    for (const d of [a, b]) await on(d, sync)
    expect(await on(b, files)).toEqual([['plan.pdf', 6, data('second')]])
    for (const d of [a, b]) await on(d, () => replace(doc.id, 'third'))
    for (const d of [a, b, a]) await on(d, sync)
    for (const d of [a, b]) expect(await on(d, files)).toEqual([['plan.pdf', 5, data('third')]])
  })

  it('puts a text together line by line, and asks only about the same line', async () => {
    const a = await device(), body = 'one\n\ntwo\n\nthree'
    const doc: Doc = (await execute('doc.create', { projectId: (await project()).id, title: 'Plan', body })).result
    await sync()
    const b = await device(), write = (d: DevFlowDB, text: string) => on(d, () => execute('doc.update', { id: doc.id, body: text }))
    await write(a, 'ONE\n\ntwo\n\nthree')
    await write(b, 'one\n\ntwo\n\nTHREE')
    for (const d of [a, b, a]) await on(d, sync)
    for (const d of [a, b]) expect(await on(d, () => db.docs.get(doc.id))).toMatchObject({ body: 'ONE\n\ntwo\n\nTHREE' })
    expect(await on(b, () => db.conflicts.count())).toBe(0)
    await write(a, 'ONE\n\nfrom A\n\nTHREE')
    await write(b, 'ONE\n\nfrom B\n\nTHREE')
    for (const d of [a, b]) await on(d, sync)
    expect(await on(b, () => db.conflicts.toArray())).toMatchObject([{ field: 'body', local: 'ONE\n\nfrom B\n\nTHREE', remote: 'ONE\n\nfrom A\n\nTHREE' }])
  })
})
