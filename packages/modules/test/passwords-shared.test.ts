import { expect, it, vi } from 'vitest'
import { entryOf, type AgentMay, type EntryInput } from '@devflow/core/secrets/entry'
import { mergeEntries } from '@devflow/core/secrets/merge'
import { loadFlags, MODULES_KEY } from '@devflow/core/modules/flags'
import { agentTools, runTool, toolList } from '../../../tests/support/agentTools'
import { addEntries, saveEntry } from '../src/passwords/store/entries'
import { lock } from '../src/passwords/store/lock'
import { prepare } from '../src/passwords/store/master'
import { db, project } from '../../../tests/support/helpers'

vi.setConfig({ testTimeout: 60_000 }) // Argon2 is slow on purpose
const tools = agentTools({ openPage: () => {} })
const ask = async (input: object) => {
  const { content, isError } = await runTool(tools, 'credentials', input, { name: 'Claude', session: 's' }) as { content: { text: string }[]; isError?: boolean }
  return { text: content.map(c => c.text).join('\n'), isError: !!isError }
}
const names = [{ id: 'development', name: 'Development' }, { id: 'production', name: 'Production' }]

async function shop(on: boolean) {
  const agentsMay: AgentMay[] = on ? ['read'] : []
  await (await prepare('velvet otter juggles nine lamps')).keep()
  const p = await project()
  const add = async (projectId: string | null, entry: EntryInput) => (await addEntries([{ projectId, entry: entryOf(entry) }]))[0]
  const own = await add(null, { title: 'My bank', fields: { user: 'me', password: 'bank-pass' } })
  const envs = await add(p.id, { type: 'environments', title: 'Environments', names, agentsMay })
  await add(p.id, { kind: 'key', title: 'STRIPE_KEY', envs: { development: { value: 'sk_test' }, production: { value: 'sk_live', before: 'sk_old', until: '2999-01-01' } }, notes: 'note-secret' })
  await add(p.id, { kind: 'database', title: 'Main', fields: { host: 'db.local', password: 'db-pass', environment: 'production' }, own: { a: { label: 'PIN', type: 'hidden', value: 'own-pin' } } })
  await add(p.id, { kind: 'login', title: 'Admin', fields: { user: 'boss', password: 'admin-pass' }, factors: { t: { type: 'totp', label: 'App', secret: 'TOTPSEED' } } })
  await add(p.id, { kind: 'login', title: 'Bank', login: own })
  return { p, envs }
}

it('an agent reads nothing of a project until the person turns it on, and nothing after it is off again', async () => {
  const { p, envs } = await shop(false)
  const closed = await ask({ projectId: p.id })
  expect(closed.isError).toBe(true)
  expect(closed.text).toContain('doesn’t share')
  expect(await ask({ projectId: p.id, names: ['STRIPE_KEY'] })).toEqual(closed)
  await saveEntry(envs, p.id, e => ({ ...e!, agentsMay: ['read'] }))
  expect((await ask({ projectId: p.id })).text).toContain('STRIPE_KEY')
  await saveEntry(envs, p.id, e => ({ ...e!, agentsMay: [] }))
  expect(await ask({ projectId: p.id })).toEqual(closed)
})

it('first what there is, without secrets; then the values of those it names, in one environment', async () => {
  const { p } = await shop(true)
  const list = (await ask({ projectId: p.id })).text
  for (const seen of ['STRIPE_KEY', 'Main', 'db.local', 'Production', 'PIN']) expect(list).toContain(seen)
  for (const secret of ['sk_', 'db-pass', 'own-pin', 'admin-pass', 'note-secret', 'TOTPSEED', 'bank-pass', 'My bank']) expect(list).not.toContain(secret)

  const one = (await ask({ projectId: p.id, names: ['stripe_key'] })).text
  expect(one).toContain('sk_test')
  expect(one).not.toMatch(/sk_live|sk_old|db-pass/)
  expect((await ask({ projectId: p.id, names: ['STRIPE_KEY'], environment: 'production' })).text).toMatch(/sk_live/)
  expect((await ask({ projectId: p.id, names: ['STRIPE_KEY'], environment: 'nowhere' })).text).toContain('Use: Development, Production')

  const rest = (await ask({ projectId: p.id, names: ['Main', 'Admin', 'Bank'] })).text
  for (const seen of ['db-pass', 'own-pin', 'admin-pass']) expect(rest).toContain(seen)
  // One that stands for a login in Passwords, and 2FA, are never given.
  for (const secret of ['bank-pass', 'TOTPSEED']) expect(rest).not.toContain(secret)
  expect((await ask({ projectId: p.id, names: ['My bank'] })).isError).toBe(true)
})

it('what an agent read is in the log for the person, without its name', async () => {
  const { p } = await shop(true)
  await ask({ projectId: p.id, names: ['STRIPE_KEY'] })
  const read = (await db.activity.toArray()).filter(a => a.action === 'passwords.read')
  expect(read).toMatchObject([{ actor: 'Claude', via: 'agent', projectId: p.id }])
  expect(read[0].summary).toMatch(/^Read 1 credential of /)
  expect(JSON.stringify(read)).not.toMatch(/STRIPE|sk_/)
})

it('nothing is given while it is locked, or of another project', async () => {
  const { p } = await shop(true), other = await project({ name: 'Other' })
  expect((await ask({ projectId: other.id })).text).toContain('doesn’t share')
  await lock()
  const locked = await ask({ projectId: p.id })
  expect(locked.isError).toBe(true)
  expect(locked.text).toContain('locked')
  expect(locked.text).not.toContain('STRIPE')
})

it.each(['passwords.projects', 'deployments'])('the tool goes with Project credentials, which are in Deployments: %s', async id => {
  const has = () => toolList(tools).some(t => t.name === 'credentials')
  await db.kv.delete(MODULES_KEY); await loadFlags()
  expect(has()).toBe(true)
  await db.kv.put({ key: MODULES_KEY, value: { choices: { [id]: false } } })
  await loadFlags()
  expect(has()).toBe(false)
})

it('turned off on one device, it stays off when another changed the environments before', () => {
  const at = (agentsMay: AgentMay[], stamp: string) => entryOf({ type: 'environments', names, agentsMay, stamps: { agentsMay: stamp } })
  const on = at(['read'], '2026-01-01T00:00:00Z'), off = at([], '2026-01-02T00:00:00Z')
  expect(mergeEntries(on, off).agentsMay).toEqual([])
  expect(mergeEntries(off, on).agentsMay).toEqual([])
})
