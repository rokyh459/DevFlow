import '@devflow/modules/system/actions'
import { beforeEach, expect, it } from 'vitest'
import { undoRun } from '@devflow/core/actions/registry'
import type { MoneyAccount, MoneyDebt, MoneyEntry } from '@devflow/core/model/schemas'
import { balancesOf, debtsOf, totalsOf } from '@devflow/core/money/sums'
import { db, execute } from '../../../tests/support/helpers'

const run = async <T>(name: string, input: object) => (await execute(name, input)).result as T
const live = async () => (await db.moneyEntries.toArray()).filter(e => !e.deletedAt)
let cash: MoneyAccount
beforeEach(async () => { await execute('expenses.start', { currency: 'USD' }); cash = (await db.moneyAccounts.toArray())[0] })

const lend = (over = {}) => run<MoneyDebt>('expenses.loan.start', { person: 'Rahim', way: 'lent', currency: 'USD', amount: 5000, accountId: cash.id, date: '2026-12-01', ...over })
const of = ({ id, person, way, currency }: MoneyDebt) => ({ id, person, way, currency, date: '2026-12-01' })
const pay = (debt: MoneyDebt, amount: number, way = 'in') => run<MoneyEntry>('moneyEntry.create', { date: '2026-12-05', money: { kind: 'debt', accountId: cash.id, currency: 'USD', amount,
  debtId: debt.id, way } })
const standing = async (debt: MoneyDebt) => debtsOf([debt], await live()).get(debt.id)!
const balance = async () => balancesOf([cash], await live()).get(cash.id)

it('money lent leaves the account and comes back in parts, and is neither spent nor earned', async () => {
  const debt = await lend()
  expect([await balance(), (await standing(debt)).left]).toEqual([-5000, 5000])
  const part = await pay(debt, 2000)
  expect([await balance(), await standing(debt)]).toEqual([-3000, { total: 5000, back: 2000, left: 3000, entries: 2 }])
  expect(totalsOf(await live(), 'USD')).toMatchObject({ earned: 0, spent: 0 })
  await execute('moneyEntry.delete', { id: part.id })
  expect((await standing(debt)).left).toBe(5000)
})

it('money borrowed comes in, and one from before touches no account', async () => {
  await lend({ way: 'borrowed' })
  expect(await balance()).toBe(5000)
  const old = await lend({ way: 'borrowed', accountId: null })
  expect([await balance(), (await standing(old)).left]).toEqual([5000, 5000])
})

it('a loan takes its payments to Trash and back, and one Undo takes back all of a new one', async () => {
  const debt = await lend()
  await pay(debt, 100)
  await execute('moneyDebt.delete', { id: debt.id })
  expect(await live()).toEqual([])
  await execute('moneyDebt.restore', { id: debt.id })
  expect(await standing(debt)).toMatchObject({ back: 100, left: 4900 })
  const { runId } = await execute('expenses.loan.start', { person: 'Karim', way: 'lent', currency: 'USD', amount: 1, accountId: cash.id, date: '2026-12-01' })
  await undoRun(runId!)
  expect([(await live()).length, (await db.moneyDebts.toArray()).filter(d => !d.deletedAt).length]).toEqual([2, 1])
})

it('a loan has its amount from the start, also when the money moves on a later day', async () => {
  const debt = await lend({ date: '2099-01-05' })
  await pay(debt, 2900)
  expect(await standing(debt)).toMatchObject({ total: 5000, back: 2900, left: 2100 })
  expect(await execute('expenses.loan.update', { ...of(debt), amount: 5000, accountId: cash.id, date: '2099-02-01' })).toBeTruthy()
  expect((await live()).map(e => e.date).sort()).toEqual(['2026-12-05', '2099-02-01'])
})

it('what a loan started with goes only with the loan', async () => {
  const debt = await lend(), [first] = await live(), more = await pay(debt, 1000, 'out')
  await expect(execute('moneyEntry.delete', { id: first.id })).rejects.toThrow('Delete the loan instead')
  await expect(execute('moneyEntry.update', { id: first.id, money: { ...first.money, way: 'in' } })).rejects.toThrow(/started with/)
  const spent = { kind: 'expense', accountId: cash.id, currency: 'USD', amount: 5000, parts: [{ amount: 5000 }] }
  await expect(execute('moneyEntry.update', { id: first.id, money: spent })).rejects.toThrow('Delete the loan instead')
  await execute('moneyEntry.delete', { id: more.id })
  expect((await standing(debt)).left).toBe(5000)
})

it('no more comes back than is left, also from Trash or by changing one', async () => {
  const debt = await lend(), part = await pay(debt, 3000)
  await expect(pay(debt, 2001)).rejects.toThrow('Only $20 is left.')
  await execute('moneyEntry.delete', { id: part.id })
  const all = await pay(debt, 5000)
  await expect(execute('moneyEntry.restore', { id: part.id })).rejects.toThrow('Only $0 is left.')
  await expect(execute('moneyEntry.update', { id: all.id, money: { ...all.money, amount: 5001 } })).rejects.toThrow('Only $50 is left.')
  await execute('moneyEntry.update', { id: all.id, note: 'By card', money: all.money })
  await execute('moneyEntry.update', { id: all.id, money: { ...all.money, amount: 4000 } })
  expect((await standing(debt)).left).toBe(1000)
})

it('its amount and account change, but not to less than came back', async () => {
  const debt = await lend(), bank = await run<MoneyAccount>('moneyAccount.create', { name: 'Bank', kind: 'bank', currency: 'USD', opening: 0 }), now = of(debt)
  await pay(debt, 2000)
  await expect(execute('expenses.loan.update', { ...now, amount: 1999, accountId: cash.id })).rejects.toThrow('$20 already came back')
  await execute('expenses.loan.update', { ...now, person: 'Karim', amount: 8000, accountId: bank.id })
  expect(await standing(debt)).toEqual({ total: 8000, back: 2000, left: 6000, entries: 2 })
  expect([await balance(), balancesOf([bank], await live()).get(bank.id)]).toEqual([2000, -8000])
  // In no account after all: only the payment moved money.
  await execute('expenses.loan.update', { ...now, amount: 7000, accountId: null })
  const kept = (await db.moneyDebts.get(debt.id))!
  expect(debtsOf([kept], await live()).get(debt.id)).toEqual({ total: 7000, back: 2000, left: 5000, entries: 1 })
  await expect(execute('expenses.loan.update', { ...now, amount: 7000, accountId: cash.id })).rejects.toThrow(/from before/)
})

it('a loan that lost its amount takes no payment until it has one again', async () => {
  const debt = await lend(), [first] = await live()
  await db.moneyEntries.update(first.id, { deletedAt: '2026-12-02T00:00:00.000Z' })
  await expect(pay(debt, 2900)).rejects.toThrow('Set the amount of the loan first.')
  await execute('expenses.loan.update', { ...of(debt), amount: 6000, accountId: cash.id })
  await pay(debt, 2900)
  expect((await standing(debt)).left).toBe(3100)
})

it('a payment is in the currency of its loan, which stays while it has some', async () => {
  const yen = await run<MoneyDebt>('moneyDebt.create', { person: 'Yuki', way: 'lent', currency: 'JPY', opening: 10 })
  await expect(pay(yen, 5)).rejects.toThrow('This loan is in JPY')
  const debt = await lend()
  await expect(execute('moneyDebt.update', { id: debt.id, currency: 'JPY' })).rejects.toThrow(/keeps its currency/)
  await expect(execute('moneyDebt.update', { id: debt.id, way: 'borrowed' })).rejects.toThrow(/keeps its currency/)
  await execute('moneyDebt.update', { id: debt.id, person: 'Rahim K.', currency: 'USD', way: 'lent' })
})

it('a project adds up its own, and one that is gone can’t be chosen', async () => {
  const money = { kind: 'expense', accountId: cash.id, currency: 'USD', amount: 700, parts: [{ amount: 700 }] }
  await expect(run('moneyEntry.create', { date: '2026-12-01', projectId: 'nope', money })).rejects.toThrow()
  const project = await run<{ id: string }>('project.create', { name: 'Site' })
  await run('moneyEntry.create', { date: '2026-12-01', projectId: project.id, billable: true, money })
  await run('moneyEntry.create', { date: '2026-12-01', money })
  expect(totalsOf((await live()).filter(e => e.projectId === project.id), 'USD').spent).toBe(700)
})
