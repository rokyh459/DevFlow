import { beforeEach, expect, it, vi } from 'vitest'
import type { DevFlowDB } from '@devflow/core/database/db'
import { entryOf } from '@devflow/core/secrets/entry'
import { liveRings } from '@devflow/core/secrets/rings'
import { getRings } from '@devflow/core/secrets/store'
import { device, everything, meet, on, syncNow } from '../../../tests/support/devices'
import { db, execute } from '../../../tests/support/helpers'
import { openRecords, saveEntry, settle } from '../src/passwords/store/entries'
import { keysNow, lock } from '../src/passwords/store/lock'
import { change, prepare, startAgain, unlock } from '../src/passwords/store/master'

/* Passwords on two devices with one backup. They live in one process, so only one is open at a time. */

vi.setConfig({ testTimeout: 60_000 }) // Argon2 is slow on purpose
const ONE = 'velvet otter juggles nine lamps', TWO = 'quiet harbour paints purple soup', NEXT = 'seven maples whisper about trains'
const add = (title: string) => saveEntry(null, null, () => entryOf({ title }))
/** On that device, opened with that password. */
const opened = async <T>(d: DevFlowDB, password: string, fn: () => Promise<T>) => on(d, async () => {
  await lock(); await unlock({ password })
  try { return await fn() } finally { await lock() }
})
const entries = async () => openRecords(keysNow()!, await db.secrets.toArray())
const titles = async () => { const all = await entries(); return { open: all.items.map(i => i.entry.title).sort(), closed: all.closed.length, late: all.late.length } }
beforeEach(() => lock())

async function two() {
  const a = await device()
  await (await prepare(ONE)).keep()
  const id = await add('Mail')
  await lock(); await syncNow()
  return { a, b: await device(), id }
}
async function agree(...all: DevFlowDB[]) {
  await meet(...all, ...all)
  for (const d of all.slice(1)) expect(await everything(d)).toEqual(await everything(all[0]))
  for (const d of all) expect(await on(d, () => db.conflicts.count())).toBe(0)
}

it('a new master password on one while the other saves with the old: nothing is lost', async () => {
  const { a, b, id } = await two()
  await opened(b, ONE, () => add('Saved meanwhile'))
  await opened(b, ONE, () => saveEntry(id, null, e => ({ ...e!, notes: 'changed meanwhile' })))
  await opened(a, ONE, async () => { await (await change({ password: ONE }, NEXT)).keep() })
  await agree(a, b)
  for (const d of [a, b]) {
    const seen = await opened(d, NEXT, titles)
    // What was sealed with the old one after it was changed is shown to be decided on, never dropped.
    expect(seen.open.length + seen.late + seen.closed).toBeGreaterThanOrEqual(2)
    expect(seen.closed).toBe(0)
  }
})
it('one deleted for good while it was changed on the other stays', async () => {
  const { a, b, id } = await two()
  await on(a, async () => { await execute('secret.delete', { id }); await execute('trash.empty', {}) })
  await opened(b, ONE, () => saveEntry(id, null, e => ({ ...e!, title: 'Changed' })))
  await agree(a, b)
  for (const d of [a, b]) expect(await opened(d, ONE, titles)).toEqual({ open: ['Changed'], closed: 0, late: 0 })
})
it('all deleted on one goes on the other too, and it can start again', async () => {
  const { a, b } = await two()
  await on(a, startAgain)
  await agree(a, b)
  expect(await on(b, async () => [await db.secrets.count(), liveRings(await getRings()).length])).toEqual([0, 0])
  await on(b, async () => { await (await prepare(NEXT)).keep(); await add('New'); await lock() })
  await agree(b, a)
  expect(await opened(a, NEXT, titles)).toEqual({ open: ['New'], closed: 0, late: 0 })
})
it('each made a master password of its own before they met: put together on one, both open with it', async () => {
  const a = await device()
  await (await prepare(ONE)).keep(); await add('A'); await lock()
  const b = await device()
  await (await prepare(TWO)).keep(); await add('B'); await lock()
  await agree(a, b)
  expect(await opened(a, ONE, titles)).toEqual({ open: ['A'], closed: 1, late: 0 })
  await opened(a, ONE, async () => { await (await change({ password: ONE }, NEXT, [{ password: TWO }])).keep() })
  await agree(a, b)
  for (const d of [a, b]) expect(await opened(d, NEXT, titles)).toEqual({ open: ['A', 'B'], closed: 0, late: 0 })
})
it('three devices change one entry: all three changes are in it', async () => {
  const { a, b, id } = await two(), c = await device()
  await opened(a, ONE, () => saveEntry(id, null, e => ({ ...e!, notes: 'a' })))
  await opened(b, ONE, () => saveEntry(id, null, e => ({ ...e!, favorite: true })))
  await opened(c, ONE, () => saveEntry(id, null, e => ({ ...e!, tags: ['c'] })))
  await agree(a, b, c)
  await opened(b, ONE, settle)
  await agree(b, a, c)
  for (const d of [a, b, c]) expect(await opened(d, ONE, async () => (await entries()).items.map(i => i.entry))).toMatchObject([{ notes: 'a', favorite: true, tags: ['c'] }])
})
