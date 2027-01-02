import { expect, it, vi } from 'vitest'
import { execute } from '@devflow/core/actions/registry'
import { ENVS, environmentsOf } from '@devflow/core/model/environments'
import { entryOf } from '@devflow/core/secrets/entry'
import { envsOf } from '@devflow/core/secrets/envs'
import { carryEnvironments, settleEnvironments, usedEnvironments } from '../src/passwords/store/environments'
import { addEntries, openRecords } from '../src/passwords/store/entries'
import { keysNow, lock, useLock } from '../src/passwords/store/lock'
import { prepare } from '../src/passwords/store/master'
import { db, project } from '../../../tests/support/helpers'

vi.setConfig({ testTimeout: 60_000 }) // Argon2 is slow on purpose
const names = [{ id: 'development', name: 'Local' }, { id: 'x1', name: 'Live' }]

it('the sealed environments become the project’s own once, and every value stays in its own', async () => {
  await (await prepare('velvet otter juggles nine lamps')).keep()
  const p = await project(), plain = await project({ name: 'Other' })
  expect(await usedEnvironments(p.id)).toEqual([])
  await addEntries([
    { projectId: p.id, entry: entryOf({ type: 'environments', title: 'Environments', names }) },
    { projectId: p.id, entry: entryOf({ kind: 'key', title: 'KEY', envs: { x1: { value: 'live' } } }) },
    { projectId: plain.id, entry: entryOf({ type: 'environments', title: 'Environments', names: [...ENVS] }) },
  ])
  const items = async () => (await openRecords(keysNow()!, await db.secrets.toArray())).items
  await carryEnvironments(await items())
  expect((await db.projects.get(p.id))!.environments).toEqual(names)
  // The usual ones aren't written down.
  expect((await db.projects.get(plain.id))!.environments).toBeUndefined()
  expect(await usedEnvironments(p.id)).toEqual(['x1'])

  // Changed since: the sealed one says nothing any more.
  const next = [names[1], { id: 'x2', name: 'Preview' }]
  await execute('project.environments', { id: p.id, environments: next })
  await carryEnvironments(await items())
  const now = (await db.projects.get(p.id))!
  expect(environmentsOf(now)).toEqual(next)
  expect(envsOf(now, await items())).toEqual(next)
  // One that is damaged can never say where it is, so it doesn't keep them all.
  const key = (await db.secrets.toArray()).find(s => s.projectId === plain.id)!
  await db.secrets.put({ ...key, id: 'broken', projectId: p.id })
  expect(await usedEnvironments(p.id)).toEqual(['x1'])
  await db.secrets.delete('broken')
  await lock()
  expect(await usedEnvironments(p.id)).toBe('unknown')
})

it('removed while locked, it goes for good once it is open, unless a credential is in it', async () => {
  await (await prepare('velvet otter juggles nine lamps')).keep()
  const p = await project(), [dev, staging, production] = ENVS, now = async () => (await db.projects.get(p.id))!
  await addEntries([{ projectId: p.id, entry: entryOf({ kind: 'key', title: 'KEY', envs: { production: { value: 'live' } } }) }])
  const gone = (e: typeof dev) => ({ ...e, removed: true as const }), keys = keysNow()!
  await lock()
  await execute('project.environments', { id: p.id, environments: [dev, gone(staging), gone(production)] })
  expect(environmentsOf(await now())).toEqual([dev])
  expect(await settleEnvironments()).toEqual([])
  expect((await now()).environments).toHaveLength(3)
  useLock.setState({ keys })
  expect(await settleEnvironments()).toEqual(['Production'])
  expect((await now()).environments).toEqual([dev, production])
  await expect(execute('project.environments', { id: p.id, environments: [gone(dev)] })).rejects.toThrow('at least one')
})
