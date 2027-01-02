import { beforeEach, expect, it, vi } from 'vitest'
import { entryOf } from '@devflow/core/secrets/entry'
import { liveRings } from '@devflow/core/secrets/rings'
import { getRings, ringsFile, takeRings } from '@devflow/core/secrets/store'
import { openRecords, saveEntry } from '../src/passwords/store/entries'
import { keysNow, lock } from '../src/passwords/store/lock'
import { change, confirmMaster, prepare, unlock } from '../src/passwords/store/master'
import { db, newDevice } from '../../../tests/support/helpers'

const tries = vi.hoisted(() => vi.fn())
vi.mock('@devflow/core/secrets/argon', async real => {
  const { argon } = await real<typeof import('@devflow/core/secrets/argon')>()
  return { argon: (...asked: Parameters<typeof argon>) => { tries(); return argon(...asked) } }
})
vi.setConfig({ testTimeout: 30_000 }) // Argon2 is slow on purpose
const ONE = 'velvet otter juggles nine lamps', TWO = 'quiet harbour paints purple soup', NEXT = 'seven maples whisper about trains'
const all = async () => openRecords(keysNow()!, await db.secrets.toArray())
/** Two devices that each set a password and saved something, then met. */
async function meet(here: string, there: string) {
  await (await prepare(there)).keep()
  await saveEntry(null, null, () => entryOf({ title: 'There' }))
  const other = { rows: await db.secrets.toArray(), file: (await ringsFile())! }
  await lock(); await newDevice()
  await (await prepare(here)).keep()
  await saveEntry(null, null, () => entryOf({ title: 'Here' }))
  await takeRings(other.file); await db.secrets.bulkPut(other.rows)
}
beforeEach(() => lock())

it.each([['a new one', NEXT], ['the one they had', ONE]])('two devices with the same master password are put together, with %s', async (_, next) => {
  await meet(ONE, ONE)
  await (await change({ password: ONE }, next, [{ password: ONE }])).keep()
  expect(liveRings(await getRings())).toHaveLength(1)
  await lock(); await unlock({ password: next })
  expect(await all()).toMatchObject({ items: [{ entry: { title: 'Here' } }, { entry: { title: 'There' } }], closed: [] })
})

it('with two different ones, the same typed twice is still refused, and either order works', async () => {
  await meet(ONE, TWO)
  await expect(change({ password: ONE }, NEXT, [{ password: ONE }])).rejects.toThrow('of its own')
  expect(liveRings(await getRings())).toHaveLength(2)
  await (await change({ password: TWO }, NEXT, [{ password: ONE }])).keep()
  expect((await all()).items.map(i => i.entry.title)).toEqual(['Here', 'There'])
})

it('what asks for the master password again wants the one it was opened with', async () => {
  await meet(ONE, TWO)
  await lock(); await unlock({ password: ONE })
  await expect(confirmMaster(TWO)).rejects.toThrow('master password')
  await confirmMaster(ONE)
})

it('putting them together tries nothing twice, as each try takes a while', async () => {
  await meet(ONE, TWO)
  tries.mockClear()
  await change({ password: ONE }, NEXT, [{ password: TWO }])
  // The first on both keys, the second on the one that is left, and the new one.
  expect(tries.mock.calls.length).toBeGreaterThan(2)
  expect(tries.mock.calls.length).toBeLessThanOrEqual(4)
})
