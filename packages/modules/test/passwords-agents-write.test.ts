import { expect, it, vi } from 'vitest'
import { AGENTS_MAY, entryOf, type AgentMay, type EntryInput } from '@devflow/core/secrets/entry'
import { todayUtc } from '@devflow/core/secrets/dates'
import { agentTools, runTool } from '../../../tests/support/agentTools'
import { addEntries, openRecords, saveEntry } from '../src/passwords/store/entries'
import { keysNow, lock } from '../src/passwords/store/lock'
import { prepare } from '../src/passwords/store/master'
import { db, project } from '../../../tests/support/helpers'

vi.setConfig({ testTimeout: 60_000 }) // Argon2 is slow on purpose
const tools = agentTools({ openPage: () => {} })
const call = async (tool: string, input: object) => {
  const { content, isError } = await runTool(tools, tool, input, { name: 'Claude', session: 's' }) as { content: { text: string }[]; isError?: boolean }
  return { text: content.map(c => c.text).join('\n'), isError: !!isError }
}
const names = [{ id: 'development', name: 'Development' }, { id: 'production', name: 'Production' }]

async function shop(agentsMay: readonly AgentMay[] = AGENTS_MAY) {
  await (await prepare('velvet otter juggles nine lamps')).keep()
  const p = await project()
  const add = async (projectId: string | null, entry: EntryInput) => (await addEntries([{ projectId, entry: entryOf(entry) }]))[0]
  const envs = await add(p.id, { type: 'environments', title: 'Environments', names, agentsMay: [...agentsMay] })
  const bank = await add(null, { title: 'My bank', fields: { password: 'bank-pass' } })
  await add(p.id, { kind: 'service', title: 'Stripe' })
  const key = await add(p.id, { kind: 'key', title: 'STRIPE_KEY', notes: 'keep', fields: { rotated: '2020-01-01', scopes: 'all' },
    envs: { development: { value: 'sk_1' }, production: { value: 'sk_live' } } })
  await add(p.id, { kind: 'login', title: 'Bank', login: bank })
  const write = (...changes: object[]) => call('credentials_write', { projectId: p.id, changes })
  const all = async () => new Map((await openRecords(keysNow()!, (await db.secrets.toArray()).filter(s => !s.deletedAt))).items.map(i => [i.entry.title, i]))
  return { p, envs, key, write, all }
}

it('an agent adds, changes and deletes; what it doesn’t name stays', async () => {
  const { p, key, write, all } = await shop()
  const said = await write(
    { do: 'add', name: 'VITE_URL', value: 'https://a.test', environment: 'production', service: 'stripe' },
    { do: 'add', name: 'Main', kind: 'database', fields: { host: 'db.local', Password: 'db-pass', Environment: 'Production' }, ownFields: { Region: 'eu' } },
    { do: 'change', name: 'stripe_key', value: 'sk_2', rename: 'STRIPE_SECRET' },
  )
  expect(said.isError).toBe(false)
  expect(said.text).not.toMatch(/sk_2|db-pass/)
  const now = await all()
  expect(now.get('VITE_URL')!).toMatchObject({ projectId: p.id, entry: { kind: 'key', service: now.get('Stripe')!.id, fields: { open: 'Public' }, envs: { production: { value: 'https://a.test' } } } })
  expect(now.get('Main')!.entry.fields).toMatchObject({ host: 'db.local', password: 'db-pass', environment: 'production' })
  expect(Object.values(now.get('Main')!.entry.own)).toMatchObject([{ label: 'Region', value: 'eu', type: 'hidden' }])
  const changed = now.get('STRIPE_SECRET')!
  expect(changed.id).toBe(key)
  expect(changed.entry).toMatchObject({ notes: 'keep', fields: { scopes: 'all', rotated: todayUtc() }, envs: { development: { value: 'sk_2' }, production: { value: 'sk_live' } } })
  expect(changed.entry.past.map(x => x.value)).toContain('sk_1')

  expect((await write({ do: 'delete', name: 'STRIPE_SECRET' })).isError).toBe(false)
  expect((await db.secrets.get(key))!.deletedAt).toBeTruthy()
})

it('only what is allowed: each of the four on its own', async () => {
  const { p, envs, write } = await shop([])
  const tries: Record<AgentMay, () => Promise<{ isError: boolean; text: string }>> = {
    read: () => call('credentials', { projectId: p.id, names: ['Stripe'] }),
    add: () => write({ do: 'add', name: `NEW_${Math.random()}`, value: 'x' }),
    change: () => write({ do: 'change', name: 'STRIPE_KEY', value: `v${Math.random()}` }),
    delete: () => write({ do: 'delete', name: 'Bank' }),
  }
  for (const what of AGENTS_MAY) expect((await tries[what]()).text).toContain('doesn’t share')
  for (const on of AGENTS_MAY) {
    await saveEntry(envs, p.id, e => ({ ...e!, agentsMay: [on] }))
    for (const what of AGENTS_MAY) expect((await tries[what]()).isError, `${what} with ${on}`).toBe(what !== on)
  }
})

it('one that isn’t allowed stops all of them before the first', async () => {
  const { write, all } = await shop(['add'])
  expect((await write({ do: 'add', name: 'A', value: 'x' }, { do: 'delete', name: 'STRIPE_KEY' })).text).toContain('doesn’t let agents delete')
  expect((await all()).has('A')).toBe(false)
})

it('without Read it sees what there is, and no value', async () => {
  const { p, write } = await shop(['add'])
  await write({ do: 'add', name: 'Main', kind: 'server', fields: { host: 'srv.local' } })
  const list = (await call('credentials', { projectId: p.id })).text
  for (const seen of ['STRIPE_KEY', 'Main', 'Host']) expect(list).toContain(seen)
  expect(list).not.toMatch(/srv\.local|sk_/)
})

it('says what is wrong, and changes nothing by it', async () => {
  const { write } = await shop(), before = JSON.stringify(await db.secrets.toArray())
  const wrong: [object, string][] = [
    [{ do: 'add', name: 'stripe_key', value: 'x' }, 'already a credential'],
    [{ do: 'change', name: 'Nope', value: 'x' }, 'no credential “Nope”'],
    [{ do: 'change', name: 'STRIPE_KEY', value: 'x', environment: 'moon' }, 'Use: Development, Production'],
    [{ do: 'change', name: 'STRIPE_KEY', fields: { Hots: 'x' } }, 'no field “Hots”'],
    [{ do: 'change', name: 'STRIPE_KEY', fields: { Ends: 'soon' } }, 'is a day'],
    [{ do: 'change', name: 'STRIPE_KEY', service: 'Nope' }, 'no credential “Nope”'],
    // What a login here stands for is in Passwords, and the environments with what is allowed aren't a credential.
    [{ do: 'change', name: 'Bank', fields: { Password: 'x' } }, 'kept in Passwords'],
    [{ do: 'delete', name: 'My bank' }, 'no credential'],
    [{ do: 'delete', name: 'Environments' }, 'no credential'],
  ]
  for (const [change, says] of wrong) expect((await write(change)).text).toContain(says)
  expect(JSON.stringify(await db.secrets.toArray())).toBe(before)
})

it('one that fails says which are saved', async () => {
  const { write, all } = await shop()
  const said = (await write({ do: 'add', name: 'A', value: 'x' }, { do: 'change', name: 'Nope' })).text
  expect(said).toContain('add A')
  expect(said).toContain('no credential “Nope”')
  expect((await all()).has('A')).toBe(true)
})

it('Activity has the agent’s name, not the credential’s; locked, nothing is changed', async () => {
  const { p, write } = await shop()
  await write({ do: 'add', name: 'HUSH', value: 'x' })
  const mine = (await db.activity.toArray()).filter(a => a.via === 'agent')
  expect(mine).toMatchObject([{ actor: 'Claude', action: 'passwords.save', projectId: p.id }])
  expect(JSON.stringify(mine)).not.toContain('HUSH')
  await lock()
  const before = await db.secrets.count()
  expect((await write({ do: 'add', name: 'B', value: 'x' })).text).toContain('locked')
  expect(await db.secrets.count()).toBe(before)
})

it('an agent puts a credential in several environments, by their names', async () => {
  const { write, all } = await shop(), envOf = async () => (await all()).get('Stripe')!.entry.fields.environment
  for (const [said, kept] of [['production', 'production'], ['Development, production', '*'], ['', '']]) {
    expect((await write({ do: 'change', name: 'Stripe', fields: { Environments: said } })).isError).toBe(false)
    expect(await envOf()).toBe(kept)
  }
  expect((await write({ do: 'change', name: 'Stripe', fields: { Environments: 'Production, Moon' } })).text).toContain('Use: Development, Production')
})
