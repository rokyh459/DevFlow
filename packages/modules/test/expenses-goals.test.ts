import '@devflow/modules/system/actions'
import { beforeEach, expect, it } from 'vitest'
import type { MoneyAccount, MoneyEntry, MoneyGoal } from '@devflow/core/model/schemas'
import { flowOf, periodOf } from '@devflow/core/money/report'
import { balancesOf, savedOf } from '@devflow/core/money/sums'
import { db, execute } from '../../../tests/support/helpers'

const run = async <T>(name: string, input: object) => (await execute(name, input)).result as T
const live = async () => (await db.moneyEntries.toArray()).filter(e => !e.deletedAt)
let cash: MoneyAccount, goal: MoneyGoal
beforeEach(async () => {
  await execute('expenses.start', { currency: 'USD' })
  cash = (await db.moneyAccounts.toArray())[0]
  goal = await run<MoneyGoal>('moneyGoal.create', { name: 'Laptop', target: 100_000 })
})

const money = (amount: number, way = 'out', over = {}) => ({ kind: 'save', accountId: cash.id, currency: 'USD', amount, goalId: goal.id, way, ...over })
const save = (amount: number, way = 'out', date = '2026-12-01') => run<MoneyEntry>('moneyEntry.create', { date, money: money(amount, way) })
/** In the account, in the goal, and left of the month. */
const now = async (month = '2026-12') => {
  const entries = await live(), goals = (await db.moneyGoals.toArray()).filter(g => !g.deletedAt)
  return [balancesOf([cash], entries).get(cash.id), savedOf(goals, entries).get(goal.id), flowOf({ entries, goals, main: 'USD', rates: {} }, periodOf('month', `${month}-01`)).left]
}

it('what is set aside leaves the account and the month, and comes back when it is taken out', async () => {
  await save(3000)
  expect(await now()).toEqual([-3000, 3000, -3000])
  await save(500, 'in', '2027-01-02')
  expect([await now(), await now('2027-01')]).toEqual([[-2500, 2500, -3000], [-2500, 2500, 500]])
})

it('no more is taken out than is there, whichever way it is changed', async () => {
  const first = await save(3000)
  await expect(save(3001, 'in')).rejects.toThrow('Only $30 is set aside.')
  const out = await save(2000, 'in')
  await expect(execute('moneyEntry.update', { id: first.id, money: money(1999) })).rejects.toThrow('taken out again')
  await expect(execute('moneyEntry.delete', { id: first.id })).rejects.toThrow('taken out again')
  await expect(execute('moneyEntry.update', { id: first.id, money: { kind: 'expense', accountId: cash.id, currency: 'USD', amount: 1, parts: [{ amount: 1 }] } })).rejects.toThrow('taken out again')
  await execute('moneyEntry.update', { id: first.id, money: money(2000), note: 'Less' })
  expect(await now()).toEqual([0, 0, 0])
  await execute('moneyEntry.delete', { id: out.id })
  await execute('moneyEntry.delete', { id: first.id })
  await expect(execute('moneyEntry.restore', { id: out.id })).rejects.toThrow('Only $0 is set aside.')
})

it('a goal takes its savings to Trash, so the money is back, and brings them with it', async () => {
  await save(3000)
  await save(1000, 'in')
  await execute('moneyGoal.delete', { id: goal.id })
  expect(await now()).toEqual([0, undefined, 0])
  const [entry] = await db.moneyEntries.toArray()
  await expect(execute('moneyEntry.restore', { id: entry.id })).rejects.toThrow('Restore its goal first.')
  await execute('moneyGoal.restore', { id: goal.id })
  expect(await now()).toEqual([-2000, 2000, -2000])
})

it('what was set aside before counts in its goal and month, in no account, until it is removed', async () => {
  await execute('moneyGoal.update', { id: goal.id, log: { old: { date: '2026-12-03', amount: 700, at: '' } } })
  expect(await now()).toEqual([0, 700, -700])
  await save(500, 'in')
  await expect(execute('expenses.goal.forget', { id: goal.id, entry: 'old' })).rejects.toThrow('taken out again')
  await save(500)
  await execute('expenses.goal.forget', { id: goal.id, entry: 'old' })
  expect(await now()).toEqual([0, 0, 0])
})

it('only an account in the main currency, as goals are counted in it', async () => {
  const yen = await run<MoneyAccount>('moneyAccount.create', { name: 'Yen', kind: 'bank', currency: 'JPY', opening: 0 })
  await expect(run('moneyEntry.create', { date: '2026-12-01', money: money(5, 'out', { accountId: yen.id }) })).rejects.toThrow('Goals are in USD')
})
