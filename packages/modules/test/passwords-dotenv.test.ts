import { expect, it, vi } from 'vitest'
import { readDotenv } from '@devflow/core/secrets/dotenv'
import { compare, newServices, takeLines } from '../src/passwords/store/dotenv'
import { openRecords } from '../src/passwords/store/entries'
import { keysNow } from '../src/passwords/store/lock'
import { prepare } from '../src/passwords/store/master'
import { db, project } from '../../../tests/support/helpers'

vi.setConfig({ testTimeout: 30_000 }) // Argon2 is slow on purpose
const items = async () => (await openRecords(keysNow()!, await db.secrets.toArray())).items

it('the lines of a .env become keys, find their service, and later change only what differs', async () => {
  await (await prepare('velvet otter juggles nine lamps')).keep()
  const { id } = await project({ name: 'Shop' })
  const take = async (text: string, env: string) => {
    const all = await items(), services = all.filter(i => i.entry.kind === 'service'), found = compare(readDotenv(text).lines, all.filter(i => i.entry.kind === 'key'), env)
    await takeLines(id, env, found, services, newServices(found, services))
    return found.map(f => f.state)
  }
  expect(await take('STRIPE_SECRET_KEY=sk_1\nVITE_STRIPE_KEY=pk_1\nPORT=3000', 'development')).toEqual(['new', 'new', 'new'])
  expect(await take('STRIPE_SECRET_KEY=sk_2\nPORT=3000\nSTRIPE_HOOK=wh', 'development')).toEqual(['changed', 'same', 'new'])
  expect(await take('STRIPE_SECRET_KEY=sk_live', 'production')).toEqual(['changed'])
  const all = await items(), of = (title: string) => all.find(i => i.entry.title === title)!
  expect(all.map(i => i.entry.title).sort()).toEqual(['PORT', 'STRIPE_HOOK', 'STRIPE_SECRET_KEY', 'Stripe', 'VITE_STRIPE_KEY'])
  expect(all.every(i => i.projectId === id)).toBe(true)
  const key = of('STRIPE_SECRET_KEY').entry
  expect(key.service).toBe(of('Stripe').id)
  expect(of('STRIPE_HOOK').entry.service).toBe(of('Stripe').id)
  expect([key.envs.development.value, key.envs.production.value]).toEqual(['sk_2', 'sk_live'])
  // The value it had is in its history.
  expect(key.past.map(p => p.value)).toEqual(['sk_1'])
  expect([of('VITE_STRIPE_KEY').entry.fields.open, key.fields.open]).toEqual(['Public', undefined])
})
