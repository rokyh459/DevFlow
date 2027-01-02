import { beforeEach, describe, expect, it } from 'vitest'
import { execute, undoRun } from '@devflow/core/actions/registry'
import { setKV } from '@devflow/core/database/db'
import { MONEY_PREFS_KEY } from '@devflow/core/money/prefs'
import { balancesOf, totalsOf } from '@devflow/core/money/sums'
import type { MoneyAccount, MoneyCategory, MoneyEntry } from '@devflow/core/model/schemas'
import { db } from '../../../tests/support/helpers'

type Input = Record<string, unknown>
const run = async <T>(name: string, input: Input) => (await execute(name, input)).result as T
const account = (over: Input = {}) => run<MoneyAccount>('moneyAccount.create', { name: 'Cash', currency: 'USD', ...over })
const category = (over: Input = {}) => run<MoneyCategory>('moneyCategory.create', { name: 'Food', ...over })
const add = (money: Input, date = '2026-12-30') => run<MoneyEntry>('moneyEntry.create', { date, money })
const spend = (a: MoneyAccount, amount: number, over: Input = {}) => ({ kind: 'expense', accountId: a.id, currency: a.currency, amount, parts: [{ categoryId: null, amount }], ...over })
const live = async () => (await db.moneyEntries.toArray()).filter(e => !e.deletedAt)
const balance = async (a: MoneyAccount) => balancesOf([a], await live()).get(a.id)

beforeEach(async () => { await setKV(MONEY_PREFS_KEY, { currency: 'USD', rates: {} }) })

describe('what is kept', () => {
  it('refuses parts that don’t add up, and amounts that aren’t whole', async () => {
    const a = await account()
    await expect(add(spend(a, 500, { parts: [{ categoryId: null, amount: 499 }] }))).rejects.toThrow(/add up/)
    await expect(add(spend(a, 1.5))).rejects.toThrow()
    await expect(add(spend(a, 0))).rejects.toThrow()
  })

  it('needs a main currency, and a rate for any other', async () => {
    const euros = await account({ currency: 'EUR' })
    await expect(add(spend(euros, 100))).rejects.toThrow('Say what one EUR is in USD.')
    expect((await add(spend(euros, 100, { rate: '1.1' }))).money).toMatchObject({ rate: '1.1' })
    await setKV(MONEY_PREFS_KEY, {})
    await expect(add(spend(euros, 100, { rate: '1.1' }))).rejects.toThrow('Choose your main currency first.')
  })

  it('takes the currency from the account, whatever was sent', async () => {
    const a = await account()
    expect((await add(spend(a, 100, { currency: 'EUR', rate: '2' }))).money).toMatchObject({ currency: 'USD', rate: null })
  })

  it('has no income in a category for expenses', async () => {
    const a = await account(), food = await category()
    await expect(add(spend(a, 100, { kind: 'income', parts: [{ categoryId: food.id, amount: 100 }] }))).rejects.toThrow('“Food” is for expenses.')
  })

  it('moves the same amount between accounts of one currency', async () => {
    const a = await account(), b = await account({ name: 'Bank' })
    const move = { kind: 'transfer', accountId: a.id, currency: 'USD', amount: 500, toAccountId: b.id, toCurrency: 'USD', toAmount: 500 }
    await add(move)
    expect([await balance(a), await balance(b)]).toEqual([-500, 500])
    await expect(add({ ...move, toAmount: 400 })).rejects.toThrow(/what arrives/)
    await expect(add({ ...move, toAccountId: a.id })).rejects.toThrow('Choose two different accounts.')
  })

  it('keeps an account that has entries, and its currency', async () => {
    const a = await account()
    const e = await add(spend(a, 100))
    await expect(run('moneyAccount.delete', { id: a.id })).rejects.toThrow(/Archive it/)
    await expect(run('moneyAccount.update', { id: a.id, currency: 'EUR' })).rejects.toThrow(/keeps its currency/)
    await run('moneyEntry.delete', { id: e.id })
    await run('moneyAccount.delete', { id: a.id })
  })

  it('lets an entry of a deleted category still be changed', async () => {
    const a = await account(), food = await category()
    const e = await add(spend(a, 100, { parts: [{ categoryId: food.id, amount: 100 }] }))
    await run('moneyCategory.delete', { id: food.id })
    await run('moneyEntry.update', { id: e.id, money: spend(a, 200, { parts: [{ categoryId: food.id, amount: 200 }] }) })
    await expect(add(spend(a, 100, { parts: [{ categoryId: food.id, amount: 100 }] }))).rejects.toThrow()
  })
})

it('a refund lowers what was spent, and is no income', async () => {
  const a = await account({ opening: 1000 }), food = await category(), parts = (amount: number) => [{ categoryId: food.id, amount }]
  await add(spend(a, 700, { parts: parts(700) }))
  await add(spend(a, 200, { parts: parts(200), refund: true }))
  expect(totalsOf(await live(), 'USD')).toMatchObject({ earned: 0, spent: 500, left: -500, spentBy: new Map([[food.id, 500]]) })
  expect(await balance(a)).toBe(500)
})

it('undoing a change of amount brings its parts back with it', async () => {
  const a = await account()
  const e = await add(spend(a, 100))
  const { runId } = await execute('moneyEntry.update', { id: e.id, money: spend(a, 900) })
  await undoRun(runId!)
  expect((await db.moneyEntries.get(e.id))!.money).toMatchObject({ amount: 100, parts: [{ amount: 100 }] })
})
