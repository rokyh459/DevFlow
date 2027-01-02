import { beforeEach, describe, expect, it } from 'vitest'
import type { MoneyEntry } from '@devflow/core/model/schemas'
import { agentTools, runTool } from '../../../tests/support/agentTools'
import { unpacked } from '@devflow/core/agent/compact'
import { db, execute } from '../../../tests/support/helpers'

const tools = agentTools({ openPage: () => {} })
type Answer = ReturnType<typeof JSON.parse>
const call = async (name: string, input: object) => {
  const r = await runTool(tools, name, input, { name: 'Claude', session: 's' }), text = r.content[0].text
  if ('isError' in r) throw new Error(text)
  return unpacked(JSON.parse(text)) as Answer
}
const get = (what: string, input: object = {}) => call('expenses_get', { what, ...input }), write = (action: string, input: object) => call('expenses_write', { changes: [{ action, input }] })
const entries = async () => (await db.moneyEntries.toArray()).filter(e => !e.deletedAt)
const last = async (): Promise<MoneyEntry> => (await entries()).sort((a, b) => b.id.localeCompare(a.id))[0]
const d = new Date(), MONTH = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`

it('says what to do while no currency is chosen', async () => { await expect(get('month')).rejects.toThrow(/chooses the main currency/) })

describe('an agent', () => {
  beforeEach(async () => { await execute('expenses.start', { currency: 'USD' }) })

  it('adds as people write it, by name, and changes only what it says', async () => {
    await write('entry.add', { amount: '12.50', category: 'groceries', title: 'Market' })
    const e = await last()
    expect(e).toMatchObject({ title: 'Market', via: 'agent', money: { kind: 'expense', amount: 1250, currency: 'USD' } })
    await write('entry.update', { id: e.id, amount: 20 })
    expect((await last()).money).toMatchObject({ amount: 2000, parts: [{ amount: 2000, categoryId: 'parts' in e.money ? e.money.parts[0].categoryId : '' }] })
    await write('entry.update', { id: e.id, note: 'For the week' })
    expect(await last()).toMatchObject({ title: 'Market', note: 'For the week', money: { amount: 2000 } })
    expect(await get('month')).toMatchObject({ spent: '20', left: '-20', spentBy: { Groceries: '20' } })
  })

  it('splits, transfers, and is told in words what is wrong', async () => {
    await write('entry.add', { amount: 10, parts: [{ category: 'Food', amount: 4 }, { amount: 6 }] })
    expect((await last()).money).toMatchObject({ parts: [{ amount: 400 }, { amount: 600, categoryId: null }] })
    await expect(write('entry.add', { amount: 10, parts: [{ amount: 4 }] })).rejects.toThrow(/add up/)
    await expect(write('entry.add', { amount: '-5' })).rejects.toThrow(/Not an amount/)
    await expect(write('entry.add', { amount: 5, category: 'Rockets' })).rejects.toThrow(/There is no category for expenses “Rockets”/)
    await write('account.add', { name: 'City bank', balance: '100.25' })
    await write('entry.add', { kind: 'transfer', amount: 50, account: 'City bank', to: 'Cash' })
    expect((await get('setup')).accounts).toMatchObject([{ name: 'Cash', balance: '40' }, { name: 'City bank', balance: '50.25' }])
  })

  it('plans a month, pays a bill, and sees what the pages show', async () => {
    await write('monthly.add', { kind: 'bill', title: 'Internet', amount: 15, day: 5 })
    await write('monthly.add', { kind: 'budget', category: 'Food', amount: 300 })
    const { bills } = (await get('month')).plan
    expect(bills).toMatchObject([{ title: 'Internet', planned: '15', left: '15', due: `${MONTH}-05` }])
    await write('entry.add', { amount: '13.2', title: 'Internet', pays: bills[0].id })
    expect((await get('month')).plan).toMatchObject({ bills: [{ done: '13.20', left: '0', closed: true }], budgets: [{ category: 'Food', left: '300' }] })
    await write('monthly.update', { id: bills[0].id, amount: 20 })
    expect((await db.moneyTemplates.toArray())[0].lines[bills[0].id]).toMatchObject({ title: 'Internet', amount: 2000 })
    await write('monthly.remove', { id: bills[0].id })
    expect((await get('month')).plan.notPlanned).toEqual({ spent: '13.20' })
  })

  it('keeps loans and goals', async () => {
    await write('loan.add', { person: 'Rahim', way: 'lent', amount: 50, account: 'Cash' })
    const { loans } = await get('goals')
    await write('loan.pay', { id: loans[0].id, amount: 20 })
    await write('goal.add', { name: 'Laptop', target: 1000 })
    const { goals } = await get('goals')
    // The Vault is there from the start.
    expect(goals[0]).toMatchObject({ name: 'Vault', saved: '0' })
    await write('goal.save', { id: goals[1].id, amount: 250 })
    expect(await get('goals')).toMatchObject({ loans: [{ total: '50', left: '30' }], goals: [{ name: 'Vault' }, { target: '1000', saved: '250' }] })
    expect(await get('month')).toMatchObject({ spent: '0', loans: '-30', setAside: '250', left: '-280' })
    expect((await get('setup')).accounts[0].balance).toBe('-280')
    expect((await get('entries')).entries).toContainEqual(expect.objectContaining({ kind: 'saving', goal: 'Laptop', amount: '250' }))
  })

  it('finds entries, and moves one to Trash and back', async () => {
    await write('entry.add', { amount: 5, title: 'Bus' }); await write('entry.add', { amount: 6, title: 'Tea' })
    const { entries: found } = await get('entries', { text: 'bus' })
    expect(found).toHaveLength(1)
    await write('delete', { type: 'entry', id: found[0].id })
    expect((await get('month')).spent).toBe('6')
    await write('restore', { type: 'entry', id: found[0].id })
    expect((await get('month')).spent).toBe('11')
  })

  it('is told all of it with what:actions', async () => {
    const r = await runTool(tools, 'expenses_get', { what: 'actions' }, { name: 'Claude', session: 's' })
    expect(r.content[0].text).toMatch(/entry\.add\(/)
    expect(r.content[0].text.length).toBeLessThan(6500)
  })
})
