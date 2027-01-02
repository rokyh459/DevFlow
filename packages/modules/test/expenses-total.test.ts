import '@devflow/modules/system/actions'
import { beforeEach, describe, expect, it } from 'vitest'
import { undoRun } from '@devflow/core/actions/registry'
import type { MoneyAccount } from '@devflow/core/model/schemas'
import { planFor, planView, spentRows } from '@devflow/core/money/plan'
import { getMoneyPrefs } from '@devflow/core/money/prefs'
import { flowOf, periodOf } from '@devflow/core/money/report'
import { balancesOf, debtsOf, haveOf, mainAccount, savedOf } from '@devflow/core/money/sums'
import { db, execute } from '../../../tests/support/helpers'

const TODAY = '2026-12-30', run = async <T>(name: string, input: object) => (await execute(name, input)).result as T
const have = async () => {
  const accounts = await db.moneyAccounts.toArray(), { currency, rates } = await getMoneyPrefs()
  return haveOf(accounts, balancesOf(accounts, (await db.moneyEntries.toArray()).filter(e => !e.deletedAt && e.date <= TODAY)), currency!, rates)
}
const spend = (accountId: string, currency: string, amount: number, over = {}) =>
  run('moneyEntry.create', { date: '2026-12-02', money: { kind: 'expense', accountId, currency, amount, parts: [{ amount }], ...over } })

describe('all the money there is', () => {
  let cash: string
  beforeEach(async () => { await execute('expenses.start', { currency: 'USD', have: 50_000 }); cash = (await db.moneyAccounts.toArray())[0].id })

  it('starts with what was said, and accounts are not kept apart until that is turned on', async () => {
    expect([await have(), (await getMoneyPrefs()).accounts]).toEqual([{ total: 50_000, others: [] }, false])
    await execute('expenses.prefs.update', { accounts: true })
    expect((await getMoneyPrefs()).accounts).toBe(true)
  })
  it('is every account together, turned over by the rates; what has none is said by itself', async () => {
    const yen = await run<MoneyAccount>('moneyAccount.create', { name: 'Yen', currency: 'JPY', opening: 10_000 })
    await run('moneyAccount.create', { name: 'Bank', currency: 'USD', opening: 2500 })
    await run('moneyEntry.create', { date: '2026-12-01', money: { kind: 'transfer', accountId: cash, currency: 'USD', amount: 1000, toAccountId: yen.id, toCurrency: 'JPY', toAmount: 1500 } })
    expect(await have()).toEqual({ total: 51_500, others: [['JPY', 11_500]] })
    await execute('expenses.prefs.update', { rates: { JPY: '0.01' } })
    expect(await have()).toEqual({ total: 51_500 + 11_500, others: [] })
  })
  it('is changed to what it is, which is neither earned nor spent, and undone', async () => {
    await run('moneyAccount.create', { name: 'Bank', currency: 'USD', opening: 2500 })
    await spend(cash, 'USD', 700)
    const { runId } = await execute('expenses.have', { amount: -120, today: TODAY })
    expect((await have()).total).toBe(-120)
    expect(flowOf({ entries: await db.moneyEntries.toArray(), goals: [], main: 'USD', rates: {} }, periodOf('month', TODAY)).left).toBe(-700)
    await undoRun(runId!)
    expect((await have()).total).toBe(51_800)
  })
  it('goes to the first open account in the main currency', () => {
    const a = (id: string, currency: string, archived = false) => ({ id, currency, archived })
    expect(mainAccount([a('old', 'USD', true), a('yen', 'JPY'), a('bank', 'USD')], 'USD')?.id).toBe('bank')
    expect(mainAccount([a('old', 'USD', true), a('yen', 'JPY')], 'USD')?.id).toBe('yen')
    expect(mainAccount([a('old', 'USD', true)], 'USD')).toBeUndefined()
  })
})

it('what was kept with plans, templates and accounts says the same on the one page', async () => {
  await execute('expenses.start', { currency: 'USD' })
  const cash = (await db.moneyAccounts.toArray())[0].id, food = (await db.moneyCategories.toArray()).find(c => c.name === 'Food')!.id
  const bank = (await run<MoneyAccount>('moneyAccount.create', { name: 'Bank', currency: 'USD', opening: 100_000 })).id, stamp = { createdAt: 'x', updatedAt: 'x', deletedAt: null, via: 'person' }
  const line = (kind: string, title: string, amount: number, over = {}) => ({ kind, title, amount, day: null, months: null, categoryId: null, accountId: null, order: 1, at: '', ...over })
  const lines = { pay: line('income', 'Pay', 45_000), rent: line('bill', 'Rent', 20_000), food: line('budget', '', 5000, { categoryId: food }) }
  await db.moneyPlans.put({ ...stamp, id: 'p', month: '2026-12', templateId: 't', lines: { ...lines, rent: line('bill', 'Rent', 21_000) } } as never)
  await db.moneyTemplates.bulkPut([{ ...stamp, id: 't', name: 'Normal', usual: true, lines }, { ...stamp, id: 't2', name: 'Eid', usual: false, lines: {} }] as never)
  await db.moneyDebts.put({ ...stamp, id: 'd', person: 'Karim', way: 'borrowed', currency: 'USD', opening: 900, due: null, note: '' } as never)
  await db.moneyGoals.put({ ...stamp, id: 'g', name: 'Laptop', icon: '', target: 90_000, date: null, log: { a: { date: '2026-12-03', amount: 300, at: '' } } } as never)
  await spend(cash, 'USD', 3200, { parts: [{ amount: 3200, categoryId: food }] })
  await run('moneyEntry.create', { date: '2026-12-01', pays: { month: '2026-12', line: 'pay' },
    money: { kind: 'income', accountId: bank, currency: 'USD', amount: 45_000, parts: [{ amount: 45_000 }] } })
  await run('moneyEntry.create', { date: '2026-12-01', pays: { month: '2026-12', line: 'rent' },
    money: { kind: 'expense', accountId: bank, currency: 'USD', amount: 21_000, parts: [{ amount: 21_000 }] } })
  await run('moneyEntry.create', { date: '2026-12-04', money: { kind: 'debt', accountId: cash, currency: 'USD', amount: 400, debtId: 'd', way: 'out' } })
  await run('moneyEntry.create', { date: '2026-12-05', money: { kind: 'save', accountId: bank, currency: 'USD', amount: 1000, goalId: 'g', way: 'out' } })

  const entries = await db.moneyEntries.toArray(), goals = await db.moneyGoals.toArray(), plans = await db.moneyPlans.toArray(), templates = await db.moneyTemplates.toArray()
  const flow = flowOf({ entries, goals, main: 'USD', rates: {} }, periodOf('month', TODAY)), view = planView(planFor('2026-12', plans, templates, '2026-12')!.lines, entries, '2026-12', 'USD')
  expect(flow).toMatchObject({ earned: 45_000, spent: 24_200, loans: -400, saved: 1300, left: 19_100 })
  expect((await have()).total).toBe(100_000 + 45_000 - 21_000 - 1000 - 3200 - 400)
  expect([...view.bills, ...view.income].map(s => [s.line.title, s.done, s.closed])).toEqual([['Rent', 21_000, true], ['Pay', 45_000, true]])
  expect(spentRows(flow, view.budgets, new Set([food])).map(r => [r.id, r.done, r.limit?.line.amount])).toEqual([[food, 3200, 5000], [null, 21_000, undefined]])
  expect([savedOf(goals, entries).get('g'), debtsOf(await db.moneyDebts.toArray(), entries).get('d')!.left]).toEqual([1300, 500])
  expect(Object.values(planFor('2027-01', plans, templates, '2026-12')!.lines).map(l => l.amount)).toEqual([45_000, 20_000, 5000])
})
