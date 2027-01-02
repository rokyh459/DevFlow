import { beforeEach, expect, it, vi } from 'vitest'
import { undoRun } from '@devflow/core/actions/registry'
import { entryOf } from '@devflow/core/secrets/entry'
import { liveRings, mergeRings, type Rings } from '@devflow/core/secrets/rings'
import { sealEntry } from '@devflow/core/secrets/sealed'
import { getRings, ringsFile, takeRings } from '@devflow/core/secrets/store'
import { mergeRecord } from '@devflow/core/sync/merge'
import { addEntries, decideLate, openRecords, saveEntry, settle } from '../src/passwords/store/entries'
import { beforeLock, isLate, keysNow, lock, open, touch } from '../src/passwords/store/lock'
import { change, prepare, startAgain, unlock, waitUntil } from '../src/passwords/store/master'
import { db, execute, newDevice, project } from '../../../tests/support/helpers'

vi.setConfig({ testTimeout: 30_000 }) // Argon2 is slow on purpose
const ONE = 'velvet otter juggles nine lamps', TWO = 'quiet harbour paints purple soup'
const setUp = async (password = ONE) => { const made = await prepare(password); await made.keep(); return made.recovery }
const login = (title: string, password: string) => entryOf({ title, fields: { user: 'me', password } })
const all = async () => openRecords(keysNow()!, await db.secrets.toArray())
/** Everything this device has on disk. */
const disk = async () => JSON.stringify(await Promise.all(db.tables.map(t => t.toArray())))
beforeEach(() => lock())

it('nothing on disk says what is in it: not in the records, the undo list, activity or the keys', async () => {
  const recovery = await setUp()
  const id = await saveEntry(null, null, () => login('Hushmail', 'hush-one'))
  await saveEntry(id, null, e => ({ ...e!, fields: { ...e!.fields, password: 'hush-two' }, notes: 'hush notes', tags: ['hushtag'] }))
  await execute('secret.delete', { id })
  expect((await all()).items[0].entry).toMatchObject({ title: 'Hushmail', fields: { password: 'hush-two' }, past: [{ field: 'fields.password', value: 'hush-one' }] })
  const text = await disk()
  expect(text.toLowerCase()).not.toContain('hush')
  expect(text).not.toContain(ONE)
  expect(text).not.toContain(recovery)
  expect((await db.activity.toArray()).map(a => a.summary)).toEqual(['Set a master password', 'Added a password', 'Changed a password', 'Moved password to Trash'])
  // An old encrypted text isn't kept for undo either.
  expect(JSON.stringify(await db.runs.toArray())).not.toContain('versions')
})

it('a weak master password is refused', async () => {
  for (const weak of ['short', 'password1234', 'qwertyuiop123', 'aaaaaaaaaaaaaaaa']) await expect(prepare(weak)).rejects.toThrow()
  expect(await getRings()).toEqual({})
})

it('after it locks nothing is there, and only the password or the recovery key brings it back', async () => {
  const recovery = await setUp()
  await saveEntry(null, null, () => login('Mail', 'p'))
  const seen: string[] = [], off = beforeLock(k => { seen.push(k.ring) })
  await lock(); off()
  expect(seen).toHaveLength(1)
  expect(keysNow()).toBeNull()
  await expect(saveEntry(null, null, () => login('x', 'y'))).rejects.toThrow('locked')
  await expect(unlock({ password: TWO })).rejects.toThrow('master password')
  await unlock({ recovery })
  expect((await all()).items.map(i => i.entry.title)).toEqual(['Mail'])
})

it('five wrong tries make the next one wait', async () => {
  await setUp(); await lock()
  for (let i = 0; i < 5; i++) await expect(unlock({ password: `wrong ${i}` })).rejects.toThrow()
  expect(await waitUntil()).toBeGreaterThan(Date.now())
  await expect(unlock({ password: ONE })).rejects.toThrow('Too many')
  vi.useFakeTimers({ now: Date.now() + 31_000, toFake: ['Date'] })
  try { await unlock({ password: ONE }) } finally { vi.useRealTimers() }
  expect(await waitUntil()).toBe(0)
})

it('it is late by the clock, also after sleep', () => {
  touch()
  expect(isLate()).toBe(false)
  expect(isLate(Date.now() + 6 * 60_000)).toBe(true)
})

it('a new master password encrypts everything again, and the old one opens nothing', async () => {
  await setUp()
  const id = await saveEntry(null, null, () => login('Mail', 'p')), before = (await db.secrets.get(id))!.versions
  await (await change({ password: ONE }, TWO)).keep()
  expect((await db.secrets.get(id))!.versions).not.toEqual(before)
  expect((await all()).items[0].entry.title).toBe('Mail')
  await lock()
  await expect(unlock({ password: ONE })).rejects.toThrow()
  await unlock({ password: TWO })
  await expect(change({ password: 'not this one at all' }, ONE)).rejects.toThrow()
})

it('two devices change one entry: both changes are there after it is opened', async () => {
  await setUp()
  const id = await saveEntry(null, null, () => login('Mail', 'p')), base = (await db.secrets.get(id))!
  await saveEntry(id, null, e => ({ ...e!, notes: 'here' }))
  const here = (await db.secrets.get(id))!
  await db.secrets.put(base)
  await saveEntry(id, null, e => ({ ...e!, title: 'Work mail' }))
  const { merged, conflicts } = mergeRecord(base, here, (await db.secrets.get(id))!)
  expect(conflicts).toEqual([])
  await db.secrets.put(merged as never)
  expect((await db.secrets.get(id))!.versions).toHaveLength(2)
  expect((await all()).items[0].entry).toMatchObject({ title: 'Work mail', notes: 'here' })
  await settle()
  expect((await db.secrets.get(id))!.versions).toHaveLength(1)
  expect((await all()).items[0].entry).toMatchObject({ title: 'Work mail', notes: 'here' })
})

it('two devices that each set a password: nothing is lost, and both passwords make one', async () => {
  await setUp(TWO)
  await saveEntry(null, null, () => login('There', 'p'))
  const there = { rows: await db.secrets.toArray(), file: (await ringsFile())! }
  await lock(); await newDevice()
  await setUp(ONE)
  await saveEntry(null, null, () => login('Here', 'p'))
  await takeRings(there.file); await db.secrets.bulkPut(there.rows)
  expect(await all()).toMatchObject({ items: [{ entry: { title: 'Here' } }], closed: [{ why: 'other' }] })
  await expect(change({ password: ONE }, 'seven maples whisper about trains')).rejects.toThrow('of its own')
  await (await change({ password: ONE }, 'seven maples whisper about trains', [{ password: TWO }])).keep()
  expect((await all()).items.map(i => i.entry.title)).toEqual(['Here', 'There'])
  const rings = await getRings()
  expect(liveRings(rings)).toHaveLength(1)
  // The other device's old file doesn't bring its ring back.
  await takeRings(there.file)
  expect(await getRings()).toEqual(mergeRings(rings, JSON.parse(there.file) as Rings))
  expect(liveRings(await getRings())).toHaveLength(1)
})

it('a project takes its credentials to Trash and back, also with undo, while locked', async () => {
  await setUp()
  const p = await project()
  await addEntries([{ projectId: p.id, entry: login('Key', 'p') }, { projectId: null, entry: login('Mine', 'p') }])
  await lock()
  const { runId } = await execute('project.delete', { id: p.id })
  const live = async () => (await db.secrets.toArray()).filter(s => !s.deletedAt).length
  expect(await live()).toBe(1)
  await undoRun(runId!)
  expect(await live()).toBe(2)
  await unlock({ password: ONE })
  expect((await all()).items).toHaveLength(2)
})

it('deleted for good is gone, and starting again leaves nothing that opens', async () => {
  await setUp()
  const [a] = await addEntries([{ projectId: null, entry: login('A', 'p') }, { projectId: null, entry: login('B', 'p') }])
  const sealed = (await db.secrets.get(a))!.versions[0]
  await execute('secret.delete', { id: a })
  await execute('trash.empty', { ids: [a] })
  expect(await disk()).not.toContain(sealed)
  await startAgain()
  expect(await db.secrets.count()).toBe(0)
  expect(liveRings(await getRings())).toEqual([])
  await expect(unlock({ password: ONE })).rejects.toThrow('No master password')
})

it('what comes with an old master password is asked about, and never goes in by itself', async () => {
  await setUp()
  const [mail, bank] = await addEntries([{ projectId: null, entry: login('Mail', 'p') }, { projectId: null, entry: login('Bank', 'mine') }]), old = keysNow()!
  await (await change({ password: ONE }, TWO)).keep()
  // Whoever knows the old password writes to the backup: an entry changed in the far future, and one of their own.
  const forged = await sealEntry(old, bank, entryOf({ ...login('Bank', 'theirs'), stamps: { 'fields.password': '9999-01-01T00:00:00.000Z' } }))
  await db.secrets.update(bank, { versions: [...(await db.secrets.get(bank))!.versions, forged] })
  await db.secrets.update(mail, { versions: [await sealEntry(old, mail, login('Mail', 'late'))] })
  const passwords = async () => (await all()).items.map(i => [i.entry.title, i.entry.fields.password])
  expect(await settle()).toBe(0)
  expect(await passwords()).toEqual([['Bank', 'mine']])
  expect((await all()).late.map(l => [l.id, !!l.now]).sort()).toEqual([[bank, true], [mail, false]].sort())
  // Saving, or yet another password, doesn't let it in either.
  await saveEntry(bank, null, e => ({ ...e!, notes: 'n' }))
  await (await change({ password: TWO }, ONE)).keep()
  expect(await passwords()).toEqual([['Bank', 'mine']])
  await decideLate(bank, false)
  await decideLate(mail, true)
  expect(await passwords()).toEqual([['Bank', 'mine'], ['Mail', 'late']])
  expect((await all()).late).toEqual([])
  expect(JSON.stringify((await all()).items)).not.toContain('theirs')
})

it('a page that has the keys of a changed master password saves nothing more with them', async () => {
  await setUp()
  const old = keysNow()!, id = await saveEntry(null, null, () => login('Mail', 'p'))
  await (await change({ password: ONE }, TWO)).keep()
  open(old)
  await expect(saveEntry(id, null, e => ({ ...e!, notes: 'n' }))).rejects.toThrow('was changed')
  expect(keysNow()).toBeNull()
  // Nor when it was changed between the check and the write.
  const was = (await db.secrets.get(id))!.versions
  await expect(execute('passwords.save', { id, projectId: null, due: null, versions: [await sealEntry(old, id, login('Mail', 'q'))], was })).rejects.toThrow('was changed')
})
