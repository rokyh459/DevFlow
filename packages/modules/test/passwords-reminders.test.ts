import { expect, it, vi } from 'vitest'
import { loadFlags, MODULES_KEY } from '@devflow/core/modules/flags'
import { plusDays } from '@devflow/core/routine/day'
import { todayUtc } from '@devflow/core/secrets/dates'
import { mergeEntries } from '@devflow/core/secrets/merge'
import { entryOf } from '@devflow/core/secrets/entry'
import { dueNotices, dueSource } from '../src/passwords/notify'
import { noDates } from '../src/passwords/worker'
import { lateDue, setDue } from '../src/passwords/store/due'
import { openRecords, saveEntry } from '../src/passwords/store/entries'
import { keysNow, lock } from '../src/passwords/store/lock'
import { prepare } from '../src/passwords/store/master'
import { db, execute, project } from '../../../tests/support/helpers'

vi.setConfig({ testTimeout: 30_000 }) // Argon2 is slow on purpose
const turn = async (on: boolean) => { await db.kv.put({ key: MODULES_KEY, value: { choices: { 'passwords.reminders': on } } }); await loadFlags() }
const at = (day: string, hour = 10) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00`)

it('while locked it says that something ends and where, never what', async () => {
  await turn(true)
  await (await prepare('velvet otter juggles nine lamps')).keep()
  const { id } = await project({ name: 'Shop' }), today = todayUtc(), ends = plusDays(today, 20)
  const key = await saveEntry(null, id, () => entryOf({ kind: 'key', title: 'HUSH_KEY', fields: { expires: ends } }))
  await saveEntry(null, id, () => entryOf({ kind: 'domain', title: 'hush.example', fields: { expires: ends } }))
  await saveEntry(null, null, () => entryOf({ kind: 'licence', title: 'Hush app', fields: { expires: plusDays(today, 30) } }))
  await lock()
  expect(keysNow()).toBeNull()
  const said = async (left: number, hour?: number) => (await dueSource(at(plusDays(ends, -left), hour))).map(n => n.title)
  expect(await said(15)).toEqual([])
  expect(await said(14, 8)).toEqual([])
  expect(await said(14)).toEqual(['2 things in Shop end or need replacing in 14 days'])
  expect(await said(1)).toContain('2 things in Shop end or need replacing tomorrow')
  // Once for each step, though it is asked every minute.
  const keyOf = async (left: number) => (await dueSource(at(plusDays(ends, -left))))[0].dedupeKey
  expect(await keyOf(13)).toBe(await keyOf(8))
  expect(await keyOf(7)).not.toBe(await keyOf(8))
  expect(await said(0)).toContain('2 things in Shop end or need replacing today')
  expect(await said(-1)).toEqual(['Something in Passwords ends or needs replacing in 9 days'])
  // A project in Trash takes its own along, and has none to tell.
  await execute('project.delete', { id })
  expect(await said(14)).toEqual([])
  expect((await db.secrets.get(key))!.due).toBe(ends)
  expect(JSON.stringify(await db.secrets.toArray()).toLowerCase()).not.toContain('hush')
})

it('with reminders off no day is readable, also of what was saved before', async () => {
  await turn(true)
  await (await prepare('velvet otter juggles nine lamps')).keep()
  const ends = plusDays(todayUtc(), 5), id = await saveEntry(null, null, () => entryOf({ kind: 'licence', title: 'App', fields: { expires: ends } }))
  const late = async () => { const all = await db.secrets.toArray(); return lateDue(all, (await openRecords(keysNow()!, all)).items) }
  expect(await late()).toEqual([])
  await turn(false)
  expect(await late()).toEqual([{ id, due: null, was: ends }])
  await setDue(await late())
  expect((await db.secrets.get(id))!.due).toBeNull()
  await saveEntry(id, null, e => ({ ...e!, notes: 'x' }))
  expect((await db.secrets.get(id))!.due).toBeNull()
  await turn(true)
  await setDue(await late())
  expect((await db.secrets.get(id))!.due).toBe(ends)
})

it('an old value goes once it has stopped, and stays in the history', async () => {
  await (await prepare('velvet otter juggles nine lamps')).keep()
  const before = { value: 'new', before: 'old', until: plusDays(todayUtc(), -1) }
  const id = await saveEntry(null, null, () => entryOf({ kind: 'key', title: 'K', envs: { production: { value: 'old', before: '', until: null } } }))
  await saveEntry(id, null, e => ({ ...e!, envs: { production: before } }))
  const [{ entry }] = (await openRecords(keysNow()!, await db.secrets.toArray())).items
  expect(entry.envs.production).toEqual({ value: 'new', before: '', until: null })
  expect(entry.past.map(p => p.value)).toEqual(['old'])
})

it('one alone is said as one', () => {
  expect(dueNotices({ due: [{ projectId: null, due: '2027-01-08' }], projects: new Map() }, at('2027-01-01'))).toMatchObject([
    { kind: 'app.secret_due', title: 'Something in Passwords ends or needs replacing in 7 days', route: 'passwords' }])
  expect(dueNotices({ due: [{ projectId: 'p', due: '2027-01-08' }], projects: new Map([['p', 'Shop']]) }, at('2027-01-01'))).toMatchObject([{ route: 'projects/p/deployments' }])
})

it('turned off while locked, the days go too, also of what is in Trash', async () => {
  await turn(true)
  await (await prepare('velvet otter juggles nine lamps')).keep()
  const make = (title: string) => saveEntry(null, null, () => entryOf({ kind: 'licence', title, fields: { expires: plusDays(todayUtc(), 5) } }))
  const days = async () => (await db.secrets.toArray()).map(s => !!s.due)
  await make('A')
  await execute('secret.delete', { id: await make('B') })
  await lock()
  await noDates()
  expect(await days()).toEqual([true, true])
  await turn(false)
  await noDates()
  expect(await days()).toEqual([false, false])
  expect((await db.secrets.toArray()).filter(s => s.deletedAt)).toHaveLength(1)
})

it('a small change on one device doesn’t bring back the key another one replaced', async () => {
  await (await prepare('velvet otter juggles nine lamps')).keep()
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    vi.setSystemTime('2027-01-01T10:00:00Z')
    const read = async () => (await openRecords(keysNow()!, await db.secrets.toArray())).items[0].entry
    const env = (value: string, before = '', until: string | null = null) => ({ production: { value, before, until } })
    const id = await saveEntry(null, null, () => entryOf({ kind: 'key', title: 'K', envs: env('one', 'zero', '2027-01-02') })), start = (await db.secrets.get(id))!
    vi.setSystemTime('2027-01-05T10:00:00Z')
    await saveEntry(id, null, e => ({ ...e!, envs: env('two') }))
    const there = await read()
    await db.secrets.put(start)
    vi.setSystemTime('2027-01-05T10:05:00Z')
    await saveEntry(id, null, e => ({ ...e!, notes: 'x' }))
    expect(mergeEntries(await read(), there)).toMatchObject({ notes: 'x', envs: env('two') })
  } finally { vi.useRealTimers() }
})
