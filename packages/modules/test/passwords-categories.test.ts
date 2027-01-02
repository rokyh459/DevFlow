import { beforeEach, expect, it, vi } from 'vitest'
import { entryOf } from '@devflow/core/secrets/entry'
import { offered, savedCategory } from '../src/passwords/store/categories'
import { addEntries, openRecords } from '../src/passwords/store/entries'
import { keysNow, lock } from '../src/passwords/store/lock'
import { prepare } from '../src/passwords/store/master'
import { db } from '../../../tests/support/helpers'

vi.setConfig({ testTimeout: 30_000 }) // Argon2 is slow on purpose
const saved = async () => (await openRecords(keysNow()!, await db.secrets.toArray())).items
beforeEach(async () => { await lock(); await (await prepare('velvet otter juggles nine lamps')).keep() })

it('a new master password saves no categories; one that is offered is saved once, when it is used', async () => {
  expect(await db.secrets.count()).toBe(0)
  const work = offered([]).find(o => o.entry.title === 'Work')!
  const id = await savedCategory(work.id, [])
  expect((await saved()).map(i => [i.id, i.entry.type, i.entry.title])).toEqual([[id, 'category', 'Work']])
  expect(offered(await saved()).map(o => o.entry.title)).not.toContain('Work')
  expect(await savedCategory(work.id, await saved())).toBe(id)
  expect(await savedCategory(id, await saved())).toBe(id)
  expect(await savedCategory(null, await saved())).toBeNull()
  expect(await db.secrets.count()).toBe(1)
})

it('one the person made with that name is used', async () => {
  const [id] = await addEntries([{ projectId: null, entry: entryOf({ type: 'category', title: 'work' }) }])
  expect(offered(await saved()).map(o => o.entry.title)).not.toContain('Work')
  expect(await savedCategory(offered([]).find(o => o.entry.title === 'Work')!.id, await saved())).toBe(id)
})
