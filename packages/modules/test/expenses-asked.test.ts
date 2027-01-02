import { expect, it } from 'vitest'
import { moneyAccountSchema, moneyCategorySchema, moneyEntrySchema, type MoneyEntry } from '@devflow/core/model/schemas'
import { totalsOf } from '@devflow/core/money/sums'
import { foundIn, NO_CATEGORY, partIn, sumsOf, type Asked } from '@devflow/modules/expenses/ui/asked'
import type { MoneyData } from '@devflow/modules/expenses/ui/data'
import { csvOf } from '@devflow/modules/expenses/ui/download'

const base = { createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' }
const category = (id: string, kind = 'expense') => moneyCategorySchema.parse({ ...base, id, name: id, kind })
const entry = (id: string, date: string, money: object, over = {}) => moneyEntrySchema.parse({ ...base, id, date, money: { accountId: 'cash', currency: 'USD', ...money }, ...over })
const spent = (amount: number, ...parts: [string | null, number][]) => ({ kind: 'expense', amount, parts: parts.map(([categoryId, n]) => ({ categoryId, amount: n })) })

const entries = [
  entry('market', '2026-12-05', spent(10_000, ['Food', 3000], ['Fun', 7000]), { title: 'Market' }),
  entry('bread', '2026-12-04', spent(250, ['Food', 250])),
  entry('yen', '2026-12-03', { ...spent(1001, ['Food', 500], ['Fun', 501]), currency: 'JPY', rate: '0.0065' }),
  // Paid in December for November's bill, and one whose category is gone.
  entry('rent', '2026-12-01', spent(125_000, [null, 125_000]), { title: 'Rent', pays: { month: '2026-11', line: 'rent' } }),
  entry('old', '2026-11-02', spent(40, ['gone', 40])),
  entry('salary', '2026-11-01', { kind: 'income', amount: 200_000, parts: [{ categoryId: 'Work', amount: 200_000 }] }, { note: 'With the bonus' }),
  entry('loan', '2026-11-01', { kind: 'debt', debtId: 'd', way: 'in', amount: 900 }),
  entry('goal', '2026-11-01', { kind: 'save', goalId: 'g', way: 'out', amount: 400 }),
]
const categories = [category('Food'), category('Fun'), category('Work', 'income')]
const data = {
  prefs: { currency: 'USD', rates: {}, accounts: false, vaultNotNow: null }, main: 'USD', today: '2026-12-30', entries, categories, category: new Map(categories.map(c => [c.id, c])),
  account: new Map([['cash', moneyAccountSchema.parse({ ...base, id: 'cash', name: 'Cash', currency: 'USD' })]]), debt: new Map(), goal: new Map(),
} as unknown as MoneyData
const NOTHING: Asked = { text: '', kind: null, category: null, month: null }
const ids = (a: Partial<Asked>) => foundIn(data, { ...NOTHING, ...a }).map((e: MoneyEntry) => e.id)

it('finds by words, amount, kind, category and month, and by all of them at once', () => {
  expect(ids({})).toHaveLength(entries.length)
  expect([ids({ text: ' MARK ' }), ids({ text: '1250' }), ids({ text: '1,250' }), ids({ text: 'bonus' }), ids({ text: 'zzz' })]).toEqual([['market'], ['rent'], ['rent'], ['salary'], []])
  expect(ids({ kind: 'income' })).toEqual(['salary'])
  expect([ids({ category: 'Food' }), ids({ category: NO_CATEGORY }), ids({ category: 'debt' }), ids({ category: 'save' })]).toEqual([['market', 'bread', 'yen'], ['rent', 'old'], ['loan'], ['goal']])
  // A bill counts for its own month, as everywhere.
  expect([ids({ month: '2026-12' }), ids({ month: '2026-11' })]).toEqual([['market', 'bread', 'yen'], ['rent', 'old', 'salary', 'loan', 'goal']])
  expect(ids({ month: '2026-11', kind: 'expense', category: NO_CATEGORY, text: 'rent' })).toEqual(['rent'])
})

it('counts only a category’s part of what is split, and the categories make the whole', () => {
  const sums = (category: string | null, a: Partial<Asked> = {}) => sumsOf(data, foundIn(data, { ...NOTHING, ...a, category }), category)
  const whole = totalsOf(entries, 'USD')
  expect(sums(null)).toMatchObject({ earned: 200_000, spent: whole.spent, loans: 900, saved: 400, left: 200_000 - whole.spent + 900 - 400 })
  expect(sums('Fun', { month: '2026-12' }).spent + sums('Food', { month: '2026-12' }).spent).toBe(sums(null, { month: '2026-12' }).spent)
  expect(['Food', 'Fun', NO_CATEGORY].reduce((n, c) => n + sums(c).spent, 0)).toBe(whole.spent)
  expect([sums('Food').spent, sums('Food').left]).toEqual([whole.spentBy.get('Food'), -whole.spentBy.get('Food')!])
  expect(sums('debt')).toMatchObject({ earned: 0, spent: 0, loans: 900, left: 900 })
  expect([partIn(entries[0], 'Food', data), partIn(entries[1], 'Food', data), partIn(entries[0], null, data), partIn(entries[6], 'debt', data)]).toEqual([3000, null, null, null])
})

it('downloads what is shown', () => {
  expect(csvOf(data, foundIn(data, { ...NOTHING, category: 'Food' })).trim().split('\n')).toHaveLength(4)
  expect(csvOf(data).trim().split('\n')).toHaveLength(entries.length + 1)
})
