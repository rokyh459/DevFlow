import { describe, expect, it } from 'vitest'
import { dueOn, guessLine, linesFor, monthId, planFor, plannedLeft, planView } from '@devflow/core/money/plan'
import { monthOf } from '@devflow/core/money/sums'
import { mergeRecord } from '@devflow/core/sync/merge'
import { moneyEntrySchema, moneyPlanSchema, moneyTemplateSchema, planLineSchema } from '@devflow/core/model/schemas/money'

const NOW = '2026-12-30T03:04:05.000Z', base = { createdAt: NOW, updatedAt: NOW }
const line = (kind: string, amount: number, over = {}) => planLineSchema.parse({ kind, amount, ...over })
let n = 0
const entry = (amount: number, over: { kind?: string; categoryId?: string; pays?: object; date?: string; refund?: boolean; title?: string } = {}) => {
  const { kind = 'expense', categoryId = null, pays = null, date = '2026-12-05', refund, title } = over
  return moneyEntrySchema.parse({ ...base, id: `e${n++}`, date, title, pays, money: { kind, accountId: 'a', currency: 'USD', amount, refund, parts: [{ categoryId, amount }] } })
}
const LINES = {
  pay: line('income', 5000, { title: 'Salary', day: 1 }), net: line('bill', 1500, { title: 'Internet', categoryId: 'bills', day: 31 }), rent: line('bill', 2000, { title: 'Rent' }),
  food: line('budget', 800, { categoryId: 'food' }),
}
const at = (month: string, id: string, part = false) => ({ month, line: id, part })
const view = (...entries: ReturnType<typeof entry>[]) => planView(LINES, entries, '2026-12', 'USD')

describe('a bill', () => {
  it('is paid by one payment, also when it was less or more', () => {
    const v = view(entry(1320, { pays: at('2026-12', 'net') })), net = v.bills.find(b => b.id === 'net')!
    expect(net).toMatchObject({ done: 1320, left: 0, closed: true })
    expect(v.other.spent).toBe(0)
  })
  it('stays open after a part of it, until the parts make it', () => {
    const half = entry(1000, { pays: at('2026-12', 'rent', true) }), of = (...e: ReturnType<typeof entry>[]) => view(...e).bills.find(b => b.id === 'rent')
    expect(of(half)).toMatchObject({ done: 1000, left: 1000, closed: false })
    expect(of(half, entry(1000, { pays: at('2026-12', 'rent', true) }))).toMatchObject({ left: 0, closed: true })
  })
  it('counts in its own month when it is paid in another', () => {
    const early = entry(2000, { date: '2026-11-30', pays: at('2026-12', 'rent') })
    expect(monthOf(early)).toBe('2026-12')
    expect(view(early).bills.find(b => b.id === 'rent')!.closed).toBe(true)
    expect(planView({}, [early], '2026-11', 'USD').actual.spent).toBe(0)
  })
  it('comes out of the budget of its category, and is planned and spent once', () => {
    const paid = entry(1500, { categoryId: 'bills', pays: at('2026-12', 'net') }), more = entry(300, { categoryId: 'bills' })
    const of = (amount: number, ...e: ReturnType<typeof entry>[]) => planView({ ...LINES, all: line('budget', amount, { categoryId: 'bills' }) }, e, '2026-12', 'USD')
    const v = of(2000, paid, more)
    expect(v.budgets.find(b => b.id === 'all')).toMatchObject({ done: 1800, billed: 1500, left: 200, closed: false })
    expect([v.other.spent, v.actual.spent]).toEqual([0, 1800])
    // 1500 and 2000 of bills, 800 for food, and what the budget has beside its bill.
    expect(v.planned.spent).toBe(4800)
    expect(of(1000, paid).planned.spent).toBe(4300)
    expect(of(1000, paid).budgets.find(b => b.id === 'all')).toMatchObject({ left: -500, closed: true })
  })
  it('without a category is of the one it was paid in', () => {
    const lines = { rent: LINES.rent, home: line('budget', 2500, { categoryId: 'home' }) }, paid = entry(2000, { categoryId: 'home', pays: at('2026-12', 'rent') })
    expect(planView(lines, [paid], '2026-12', 'USD')).toMatchObject({ planned: { spent: 2500 }, budgets: [{ done: 2000, left: 500 }] })
  })
  it('that was paid without a category fills the budget of its own', () => {
    const lines = { net: LINES.net, all: line('budget', 2000, { categoryId: 'bills' }) }
    expect(planView(lines, [entry(1500, { pays: at('2026-12', 'net') })], '2026-12', 'USD').budgets[0]).toMatchObject({ done: 1500, left: 500 })
  })
  it('that was removed leaves its payment as not planned', () => {
    expect(view(entry(300, { pays: at('2026-12', 'gone') })).other.spent).toBe(300)
  })
  it('on the 31st is on the last day of a shorter month', () => {
    expect([dueOn('2026-02', 31), dueOn('2028-02', 31), dueOn('2026-04', 31), dueOn('2026-04', 5)]).toEqual(['2026-02-28', '2028-02-29', '2026-04-30', '2026-04-05'])
  })
})

it('a budget says what is left, below zero when it is over, and a refund gives some back', () => {
  expect(view(entry(900, { categoryId: 'food' })).budgets[0]).toMatchObject({ done: 900, left: -100, closed: true })
  expect(view(entry(900, { categoryId: 'food' }), entry(200, { categoryId: 'food', refund: true })).budgets[0]).toMatchObject({ done: 700, left: 100, closed: false })
})

it('the lines and what isn’t planned always make the month', () => {
  const v = view(entry(5200, { kind: 'income', pays: at('2026-12', 'pay') }), entry(50, { kind: 'income' }), entry(1320, { pays: at('2026-12', 'net') }), entry(300, { categoryId: 'food' }),
    entry(77), entry(10, { categoryId: 'x' }))
  const sum = (list: { done: number }[]) => list.reduce((a, s) => a + s.done, 0)
  expect(sum(v.income) + v.other.earned).toBe(v.actual.earned)
  expect(sum(v.bills) + sum(v.budgets) + v.other.spent).toBe(v.actual.spent)
  expect(v.planned).toEqual({ earned: 5000, spent: 4300, left: 700 })
  expect(plannedLeft(v, { loans: 400, saved: 1 })).toBe(1099)
})

it('asks about a bill it looks like, and never about one that is paid', () => {
  expect(guessLine(entry(1, { title: ' internet ' }), view(), 'USD')?.id).toBe('net')
  expect(guessLine(entry(1450, { categoryId: 'bills' }), view(), 'USD')?.id).toBe('net')
  expect(guessLine(entry(900, { categoryId: 'bills' }), view(), 'USD')).toBeUndefined()
  expect(guessLine(entry(1450, { categoryId: 'bills' }), view(entry(1500, { pays: at('2026-12', 'net') })), 'USD')).toBeUndefined()
})

describe('a month that hasn’t started', () => {
  const template = moneyTemplateSchema.parse({ ...base, id: 't', name: 'Normal', usual: true, lines: { a: line('bill', 100, { title: 'A' }), march: line('bill', 900, { title: 'Insurance',
    months: [3] }) } })
  it('follows the usual template, with the bills of that month only', () => {
    expect(Object.keys(planFor('2027-03', [], [template], '2026-12')!.lines)).toEqual(['a', 'march'])
    expect(planFor('2027-01', [], [template], '2026-12')).toMatchObject({ ahead: true, templateId: 't', lines: { a: { amount: 100, months: null } } })
    expect(Object.keys(linesFor(template.lines, '2027-04'))).toEqual(['a'])
  })
  it('isn’t made up for months gone by, and its own plan goes first', () => {
    expect(planFor('2026-11', [], [template], '2026-12')).toBeNull()
    const own = moneyPlanSchema.parse({ ...base, id: monthId('2026-12'), month: '2026-12' })
    expect(planFor('2026-12', [own], [template], '2026-12')).toMatchObject({ ahead: false, lines: {} })
  })
})

it('two computers changing one month keep both changes', () => {
  const plan = (lines: object, updatedAt = NOW) => ({ ...moneyPlanSchema.parse({ ...base, id: monthId('2026-12'), month: '2026-12', lines }), updatedAt })
  const before = plan(LINES), here = plan({ ...LINES, rent: { ...LINES.rent, amount: 2100, at: '1' } }), there = plan({ ...LINES, gym: line('bill', 30, { title: 'Gym' }) }, '2026-12-30T04:00:00.000Z')
  const { merged, conflicts } = mergeRecord(before, here, there)
  expect(conflicts).toEqual([])
  expect(merged.lines).toMatchObject({ rent: { amount: 2100 }, gym: { amount: 30 }, net: { amount: 1500 } })
})
