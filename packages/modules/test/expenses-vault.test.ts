import '@devflow/modules/system/actions'
import { beforeEach, describe, expect, it } from 'vitest'
import { undoRun } from '@devflow/core/actions/registry'
import type { MoneyEntry, MoneyGoal, MoneyPlan } from '@devflow/core/model/schemas'
import { monthBeside } from '@devflow/core/money/plan'
import { getMoneyPrefs } from '@devflow/core/money/prefs'
import { flowOf, periodOf } from '@devflow/core/money/report'
import { VAULT_ID } from '@devflow/core/money/start'
import { balancesOf, savedOf } from '@devflow/core/money/sums'
import { leftoverOf, withVault } from '@devflow/core/money/vault'
import { db, execute } from '../../../tests/support/helpers'

const d = new Date(), NOW = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, OLD = monthBeside(NOW, -1)
const run = async <T>(name: string, input: object) => (await execute(name, input)).result as T
const add = async (kind: 'expense' | 'income', amount: number, over = {}) => run<MoneyEntry>('moneyEntry.create', {
  date: `${OLD}-10`, money: { kind, accountId: (await db.moneyAccounts.toArray())[0].id, currency: 'USD', amount, parts: [{ amount }] }, ...over,
})
const state = async () => {
  const entries = (await db.moneyEntries.toArray()).filter(e => !e.deletedAt), accounts = await db.moneyAccounts.toArray()
  const goals = withVault((await db.moneyGoals.toArray()).filter(g => !g.deletedAt))
  const { currency, rates } = await getMoneyPrefs(), all = { entries, goals, plans: await db.moneyPlans.toArray(), templates: await db.moneyTemplates.toArray(), main: currency!, rates }
  const vault = savedOf(goals, entries).get(VAULT_ID)!
  return { vault, have: [...balancesOf(accounts, entries).values()][0], left: flowOf(all, periodOf('month', `${OLD}-01`)).left, ask: leftoverOf(all, vault, OLD, NOW) }
}
const move = () => execute('expenses.vault.move', { month: OLD })
beforeEach(async () => { await execute('expenses.start', { currency: 'USD', have: 1000 }) })

describe('what a month left', () => {
  it('goes to the Vault on its last day, out of what you have, and is one Undo', async () => {
    await add('income', 500); await add('expense', 200)
    expect(await state()).toEqual({ vault: 0, have: 1300, left: 300, ask: { month: OLD, bills: 0, left: 300, move: 300 } })
    const { runId } = await move()
    expect(await state()).toEqual({ vault: 300, have: 1000, left: 0, ask: null })
    expect((await db.moneyEntries.toArray()).find(e => e.money.kind === 'save')!.date).toMatch(new RegExp(`^${OLD}-(28|29|30|31)$`))
    await expect(move()).rejects.toThrow('Nothing is left of that month to move.')
    await undoRun(runId!)
    expect(await state()).toMatchObject({ vault: 0, have: 1300, left: 300 })
    // After that it can go there again.
    await move()
    expect((await state()).vault).toBe(300)
  })
  it('is offered again for what came after a part was moved, or an old bill was paid', async () => {
    await add('income', 500)
    const money = { kind: 'save', accountId: (await db.moneyAccounts.toArray())[0].id, currency: 'USD', amount: 100, goalId: VAULT_ID, way: 'out' }
    await run('moneyEntry.create', { date: `${OLD}-20`, money })
    expect((await state()).ask).toMatchObject({ move: 400 })
    await move()
    await add('expense', 50)
    expect(await state()).toMatchObject({ vault: 500, left: -50, ask: { left: -50, move: -50 } })
    await move()
    expect(await state()).toMatchObject({ vault: 450, left: 0, ask: null })
  })
  it('that spent too much takes from the Vault only what is in it, and nothing from an empty one', async () => {
    await add('expense', 80)
    expect((await state()).ask).toBeNull()
    const money = { kind: 'save', accountId: (await db.moneyAccounts.toArray())[0].id, currency: 'USD', amount: 30, goalId: VAULT_ID, way: 'out' }
    await run('moneyEntry.create', { date: `${NOW}-01`, money })
    expect((await state()).ask).toMatchObject({ left: -80, move: -30 })
    await move()
    expect(await state()).toMatchObject({ vault: 0, left: -50, ask: null })
  })
  it('waits for the bills of that month, and for exchange rates; the month that is on is never asked about', async () => {
    await add('income', 500)
    const plan = await run<MoneyPlan>('expenses.monthly.line', { month: OLD, line: { kind: 'bill', title: 'Rent', amount: 200 } })
    expect((await state()).ask).toMatchObject({ bills: 1 })
    await add('expense', 200, { pays: { month: OLD, line: Object.keys(plan.lines)[0] } })
    expect((await state()).ask).toMatchObject({ bills: 0, move: 300 })
    const goals = withVault([])
    const foreign = { date: `${OLD}-02`, pays: null, money: { kind: 'expense', accountId: 'x', currency: 'JPY', amount: 5, parts: [{ categoryId: null, amount: 5 }], rate: null } }
    const all = { goals, plans: [], templates: [], main: 'USD', rates: {} }
    expect(leftoverOf({ ...all, entries: [...(await db.moneyEntries.toArray()), foreign as never] }, 0, OLD, NOW)).toBeNull()
    expect(leftoverOf({ ...all, entries: [(await add('income', 9, { date: `${NOW}-01` }))] }, 0, NOW, NOW)).toBeNull()
    await expect(execute('expenses.vault.move', { month: NOW })).rejects.toThrow(/Nothing is left/)
  })
})

it('a goal is filled from the Vault, what you have stays, and it is one Undo', async () => {
  await add('income', 500); await move()
  const { id } = await run<MoneyGoal>('moneyGoal.create', { name: 'Laptop', target: 900 })
  const fill = (amount: number, to = id) => execute('expenses.goal.fromVault', { id: to, amount, date: `${NOW}-01` })
  await expect(fill(501)).rejects.toThrow('Only $5 is set aside.')
  expect((await db.moneyEntries.toArray()).filter(e => e.money.kind === 'save')).toHaveLength(1)
  const { runId } = await fill(200), saved = async () => savedOf([{ id, log: {} }], (await db.moneyEntries.toArray()).filter(e => !e.deletedAt)).get(id)
  expect([await saved(), (await state()).vault, (await state()).have]).toEqual([200, 300, 1000])
  await undoRun(runId!)
  expect([await saved(), (await state()).vault]).toEqual([0, 500])
  await expect(fill(1, VAULT_ID)).rejects.toThrow(/another goal/)
})

it('the Vault can’t be deleted, nor have less than nothing', async () => {
  await add('income', 500); await move()
  await expect(execute('moneyGoal.delete', { id: VAULT_ID })).rejects.toThrow('The Vault can’t be deleted.')
  const money = { kind: 'save', accountId: (await db.moneyAccounts.toArray())[0].id, currency: 'USD', amount: 501, goalId: VAULT_ID, way: 'in' }
  await expect(run('moneyEntry.create', { date: `${NOW}-01`, money })).rejects.toThrow('Only $5 is set aside.')
})
