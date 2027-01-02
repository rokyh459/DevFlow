import { expect, it, vi } from 'vitest'
import { setUpBackup } from '@devflow/backend/github/sync/backup'
import { syncBackup } from '@devflow/backend/github/sync/engine'
import { missingFrom, readExport } from '@devflow/core/actions/importData'
import { useDatabase } from '@devflow/core/database/db'
import { ENTITY_META, ENTITY_TYPES } from '@devflow/core/model/schemas'
import { entryOf } from '@devflow/core/secrets/entry'
import { liveRings } from '@devflow/core/secrets/rings'
import { getRings, takeRings } from '@devflow/core/secrets/store'
import { client, ctx, db, execute, newDevice, project } from '../../../tests/support/helpers'
import { addEntries, openRecords, saveEntry, settle } from '../src/passwords/store/entries'
import { keysNow, lock } from '../src/passwords/store/lock'
import { prepare, startAgain, unlock } from '../src/passwords/store/master'

vi.setConfig({ testTimeout: 60_000 }) // Argon2 is slow on purpose
const MASTER = 'velvet otter juggles nine lamps', REPO = 'octo/devflow-backup'
const sync = () => syncBackup(client())
const titles = async () => (await openRecords(keysNow()!, await db.secrets.toArray())).items.map(i => i.entry.title)

it('goes to the backup encrypted, and a new device opens it with the master password', async () => {
  const made = await prepare(MASTER)
  await made.keep()
  const p = await project()
  const [id] = await addEntries([{ projectId: p.id, entry: entryOf({ title: 'Hushmail', fields: { password: 'hush-one' }, sites: ['hush.example'] }) }])
  await setUpBackup(client()); await sync()
  await saveEntry(id, p.id, e => ({ ...e!, notes: 'hush notes' })); await sync()
  const repo = ctx.gh.repo(REPO), commits = [...repo.commits.values()], everything = [...ctx.gh.blobs.values()].map(b => b.toString()).join('\n') + commits.map(c => c.message).join('\n')
  expect(ctx.gh.files(REPO)['passwords.json']).toBeTruthy()
  for (const word of ['hush', MASTER, made.recovery, made.recovery.replaceAll('-', '')]) expect(everything.toLowerCase()).not.toContain(word.toLowerCase())

  await lock(); await newDevice()
  await setUpBackup(client()); await sync()
  await unlock({ password: MASTER })
  expect(await titles()).toEqual(['Hushmail'])
}, 20_000)

it('two devices change one entry at the same time: nothing is asked, and both changes stay', async () => {
  await (await prepare(MASTER)).keep()
  const [id] = await addEntries([{ projectId: null, entry: entryOf({ title: 'Mail' }) }])
  await setUpBackup(client()); await sync()
  const one = db, two = await newDevice()
  await setUpBackup(client()); await sync()
  await saveEntry(id, null, e => ({ ...e!, notes: 'from two' })); await sync()
  useDatabase(one)
  await saveEntry(id, null, e => ({ ...e!, title: 'Work mail' })); await sync()
  expect(await db.conflicts.count()).toBe(0)
  await settle(); await sync()
  useDatabase(two); await sync()
  const { items: [{ entry }] } = await openRecords(keysNow()!, await db.secrets.toArray())
  expect(entry).toMatchObject({ title: 'Work mail', notes: 'from two' })
}, 20_000)

it('a file of all data has them encrypted, with the keys to open them', async () => {
  await (await prepare(MASTER)).keep()
  await addEntries([{ projectId: null, entry: entryOf({ title: 'Hushmail' }) }])
  // As Settings writes it (YourData.tsx).
  const out: Record<string, unknown> = { format: 'devflow-export', version: 3, files: [], passwordKeys: await getRings() }
  for (const t of ENTITY_TYPES) out[ENTITY_META[t].table] = await db.entityTable(t).toArray()
  const text = JSON.stringify(out)
  expect(text.toLowerCase()).not.toContain('hush')
  await lock(); await newDevice()
  const parsed = readExport(text)
  expect((await missingFrom(parsed)).count).toBe(1)
  await execute('data.import', { records: parsed.records, files: parsed.files, rings: parsed.rings })
  await unlock({ password: MASTER })
  expect(await titles()).toEqual(['Hushmail'])
})

it('importing a file never takes away the key of what is here, also when it was deleted where the file is from', async () => {
  await (await prepare(MASTER)).keep()
  await addEntries([{ projectId: null, entry: entryOf({ title: 'Mine' }) }])
  const rows = await db.secrets.toArray(), rings = JSON.stringify(await getRings())
  // The other device deleted everything, and began again.
  await startAgain()
  await (await prepare('quiet harbour paints purple soup')).keep()
  await addEntries([{ projectId: null, entry: entryOf({ title: 'Theirs' }) }])
  const file = { records: { secret: await db.secrets.toArray() }, files: [], rings: await getRings() }
  await lock(); await newDevice()
  await takeRings(rings); await db.secrets.bulkPut(rows)
  await execute('data.import', file)
  expect(liveRings(await getRings())).toHaveLength(2)
  await unlock({ password: MASTER })
  expect(await titles()).toEqual(['Mine'])
})
