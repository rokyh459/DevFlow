import { beforeEach, describe, expect, it } from 'vitest'
import { bytesToBase64 } from '@devflow/core/b64'
import { execute, setJournal } from '@devflow/core/actions/registry'
import { useDatabase, type DevFlowDB } from '@devflow/core/database/db'
import type { Doc } from '@devflow/core/model/schemas'
import { setUpBackup } from '@devflow/backend/github/sync/backup'
import { syncBackup } from '@devflow/backend/github/sync/engine'
import { getApiAuth } from '@devflow/backend/api/account'
import { setApiFetch } from '@devflow/backend/api/client'
import { connectHere, notHere, signInHere } from '@devflow/backend/api/connect'
import { journal } from '@devflow/backend/api/outbox'
import { syncOnce } from '@devflow/backend/api/sync'
import { FakeApi } from '../../../tests/support/fakeApi'
import { client, db, newDevice, project } from '../../../tests/support/helpers'

/* Two devices changed the same thing before either heard of the other. The same has to come of it wherever it is kept. */

const data = (text: string) => bytesToBase64(new TextEncoder().encode(text))
const on = async <T>(d: DevFlowDB, fn: () => Promise<T>) => { useDatabase(d); return fn() }
interface Kept { device(): Promise<DevFlowDB>; sync(): Promise<unknown> }

function viaServer(): Kept {
  const api = new FakeApi()
  setApiFetch(api.fetch)
  setJournal(journal)
  ;(globalThis as { document?: unknown }).document ??= { documentElement: { dataset: {} } }
  return {
    async device() {
      const made = await newDevice()
      api.codes.set('a@x.io', '1')
      await signInHere('a@x.io', '1')
      await connectHere((await notHere((await getApiAuth())!))[0] ?? null)
      await syncOnce()
      return made
    },
    sync: syncOnce,
  }
}
const viaGitHub = (): Kept => ({
  async device() { const made = await newDevice(); await setUpBackup(client()); await syncBackup(client()); return made },
  sync: () => syncBackup(client()),
})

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
