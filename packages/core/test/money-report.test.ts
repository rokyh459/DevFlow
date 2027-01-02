import { expect, it } from 'vitest'
import { flowOf, isIn, periodOf, type Period } from '@devflow/core/money/report'

const e = (date: string, month?: string) => ({ date, pays: month ? { month, line: 'x', part: false } : null })
const dates = (from: string, to: string): Period => ({ span: 'dates', from, to })

it('a month and a year have their own days', () => {
  expect(periodOf('year', '2028-02-10')).toEqual({ span: 'year', from: '2028-01-01', to: '2028-12-31' })
  expect(periodOf('month', '2028-02-10')).toEqual({ span: 'month', from: '2028-02-01', to: '2028-02-29' })
})

it('a bill paid early is in its own month, and in dates on the day it was paid', () => {
  const early = e('2026-12-30', '2027-01')
  expect([isIn(early, periodOf('month', '2026-12-01')), isIn(early, periodOf('month', '2027-01-01')), isIn(early, periodOf('year', '2027-01-01')), isIn(early, dates('2026-12-30',
    '2026-12-30'))]).toEqual([false, true, true, true])
})

it('what is left has the loans and what was set aside, each on its day, and says what has no rate', () => {
  const loan = (date: string, way: 'in' | 'out', amount: number, currency = 'USD') => ({ ...e(date), money: { kind: 'debt', accountId: 'a', currency, amount, debtId: 'd', way } })
  const pay = { ...e('2026-12-01'), money: { kind: 'income', accountId: 'a', currency: 'USD', amount: 10_000, parts: [{ categoryId: null, amount: 10_000 }], rate: null } }
  const entries = [pay, loan('2026-12-02', 'out', 3000), loan('2026-12-20', 'in', 500), loan('2026-12-21', 'in', 100, 'EUR'), loan('2026-12-22', 'in', 100, 'JPY'), loan('2027-01-01', 'in', 900)]
  const goals = [{ log: { a: { date: '2026-12-31', amount: 1000, at: '' }, b: { date: '2027-01-01', amount: -400, at: '' } } }]
  const flow = (day: string) => flowOf({ entries: entries as never, goals, main: 'USD', rates: { EUR: '2' } }, periodOf('month', day))
  expect(flow('2026-12-05')).toMatchObject({ earned: 10_000, spent: 0, loans: -2300, saved: 1000, left: 6700, unknown: 1 })
  expect(flow('2027-01-05')).toMatchObject({ earned: 0, loans: 900, saved: -400, left: 1300, unknown: 0 })
})
