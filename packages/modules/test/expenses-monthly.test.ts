import '@devflow/modules/system/actions'
import { beforeEach, describe, expect, it } from 'vitest'
import { undoRun } from '@devflow/core/actions/registry'
import { monthBeside, monthId, planFor } from '@devflow/core/money/plan'
import type { MoneyEntry, MoneyPlan } from '@devflow/core/model/schemas'
import { moneyNotices } from '@devflow/modules/expenses/notify'
import { startMonth } from '@devflow/modules/expenses/worker'
import { db, execute } from '../../../tests/support/helpers'

const run = async <T>(name: string, input: object) => (await execute(name, input)).result as T
const bill = (title: string, amount: number, over = {}) => ({ kind: 'bill', title, amount, ...over })
const line = (month: string, l: object | null, id?: string, every = true) => run<MoneyPlan>('expenses.monthly.line', { month, line: l, every, ...(id ? { id } : {}) })
const idOf = (p: { lines: MoneyPlan['lines'] }, title: string) => Object.keys(p.lines).find(id => p.lines[id].title === title)!
const now = new Date(), MONTH = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`, NEXT = monthBeside(MONTH, 1), LATER = monthBeside(MONTH, 2), BEFORE = monthBeside(MONTH, -1)
const pay = async (month: string, id: string, amount = 100, over = {}) => run<MoneyEntry>('moneyEntry.create', {
  date: `${MONTH}-05`, pays: { month, line: id }, money: { kind: 'expense', accountId: (await db.moneyAccounts.toArray())[0].id, currency: 'USD', amount, parts: [{ amount }], ...over },
})
/** What a month has, as the page shows it: written down or not. */
const has = async (month: string) => {
  const plan = planFor(month, await db.moneyPlans.toArray(), await db.moneyTemplates.toArray(), MONTH)
  return Object.fromEntries(Object.values(plan?.lines ?? {}).map(l => [l.title, l.amount]))
}
beforeEach(async () => { await execute('expenses.start', { currency: 'USD' }) })

describe('a bill', () => {
  it('comes back every month, and not in one gone by', async () => {
    await line(MONTH, bill('Rent', 900))
    expect([await has(BEFORE), await has(MONTH), await has(NEXT), await has(LATER)]).toEqual([{}, { Rent: 900 }, { Rent: 900 }, { Rent: 900 }])
  })
  it('that comes once is in its month only, also the first there is', async () => {
    await line(MONTH, bill('Doctor', 50), undefined, false)
    await line(NEXT, bill('Rent', 900))
    expect([await has(MONTH), await has(NEXT), await has(LATER)]).toEqual([{ Doctor: 50 }, { Rent: 900 }, { Rent: 900 }])
  })
  it('that is changed counts from that month on, in months that began too', async () => {
    const id = idOf(await line(BEFORE, bill('Rent', 900)), 'Rent')
    await line(MONTH, bill('Gym', 30)); await line(LATER, bill('Party', 70), undefined, false)
    await line(MONTH, bill('Rent', 950), id)
    expect([await has(BEFORE), await has(MONTH), await has(NEXT), await has(LATER)]).toEqual([{ Rent: 900 }, { Rent: 950, Gym: 30 }, { Rent: 950, Gym: 30 }, { Rent: 950, Gym: 30, Party: 70 }])
  })
  it('that is stopped is gone from then on, but stays where it was paid already', async () => {
    const id = idOf(await line(BEFORE, bill('Rent', 900)), 'Rent')
    await pay(NEXT, id)
    await line(MONTH, null, id)
    expect([await has(BEFORE), await has(MONTH), await has(NEXT), await has(LATER)]).toEqual([{ Rent: 900 }, {}, { Rent: 900 }, {}])
  })
  it('is all of it one Undo, without taking what was added since', async () => {
    const id = idOf(await line(MONTH, bill('Rent', 900)), 'Rent')
    await line(NEXT, bill('Net', 15))
    const { runId } = await execute('expenses.monthly.line', { month: MONTH, id, line: null })
    await line(MONTH, bill('Gym', 30))
    await undoRun(runId!)
    expect([await has(MONTH), await has(NEXT), await has(LATER)]).toEqual([{ Rent: 900, Gym: 30 }, { Rent: 900, Net: 15, Gym: 30 }, { Rent: 900, Net: 15, Gym: 30 }])
  })
  it('of a month planned before there was “every month” comes back too', async () => {
    const stamp = { createdAt: 'x', updatedAt: 'x', deletedAt: null }, old = { kind: 'bill', title: 'Rent', amount: 900, day: null, months: null, categoryId: null, accountId: null, order: 1, at: '' }
    await db.moneyPlans.put({ ...stamp, id: monthId(BEFORE), month: BEFORE, templateId: null, lines: { r: old } } as unknown as MoneyPlan)
    expect(await has(MONTH)).toEqual({ Rent: 900 })
    await line(MONTH, bill('Gym', 30))
    expect([await has(BEFORE), await has(MONTH), await has(NEXT)]).toEqual([{ Rent: 900 }, { Rent: 900, Gym: 30 }, { Rent: 900, Gym: 30 }])
  })
})

it('a month is written down when it begins, and only then', async () => {
  await line(MONTH, bill('Rent', 900))
  await db.moneyPlans.clear()
  await startMonth(now)
  expect((await db.moneyPlans.get(monthId(MONTH)))!.via).toBe('system')
  const runs = await db.runs.count()
  await startMonth(now)
  expect(await db.runs.count()).toBe(runs)
})

describe('paying', () => {
  it('a bill of a month that is only expected writes that month down', async () => {
    const id = idOf(await line(MONTH, bill('Rent', 900)), 'Rent')
    await pay(NEXT, id)
    expect((await db.moneyPlans.get(monthId(NEXT)))!.lines).toHaveProperty(id)
  })
  it('takes no refund, no other kind, and no line that is gone', async () => {
    const p = await line(MONTH, { kind: 'income', title: 'Salary', amount: 5 }), rent = idOf(await line(MONTH, bill('Rent', 900)), 'Rent')
    await expect(pay(MONTH, idOf(p, 'Salary'))).rejects.toThrow('“Salary” can’t be paid with this.')
    await expect(pay(MONTH, rent, 5, { refund: true })).rejects.toThrow('A refund doesn’t pay a bill.')
    await expect(pay(MONTH, 'nope')).rejects.toThrow(/any more/)
  })
})

describe('a limit', () => {
  const food = async () => ({ kind: 'budget', amount: 100, categoryId: (await db.moneyCategories.toArray()).find(c => c.name === 'Food')!.id })
  it('is one for a category, and a line keeps its kind', async () => {
    const limit = await food(), p = await line(MONTH, limit)
    await expect(line(MONTH, limit)).rejects.toThrow('That category already has a budget.')
    await expect(line(MONTH, bill('X', 1), Object.keys(p.lines)[0])).rejects.toThrow(/stays income/)
  })
  it('that a later month has already is changed and removed there, not added twice', async () => {
    const limit = await food()
    await line(NEXT, limit, undefined, false)
    const id = Object.keys((await line(MONTH, { ...limit, amount: 200 })).lines)[0], at = async () => Object.values((await db.moneyPlans.get(monthId(NEXT)))!.lines).map(l => l.amount)
    expect(await at()).toEqual([200])
    await line(MONTH, null, id)
    expect(await at()).toEqual([])
  })
})

it('tells of a bill on its day from nine, not once it is paid, and of a budget at 80% and when it is gone', async () => {
  const food = (await db.moneyCategories.toArray()).find(c => c.name === 'Food')!.id, day = (h: number) => new Date(`${MONTH}-05T${String(h).padStart(2, '0')}:00:00`)
  const rent = idOf(await line(MONTH, bill('Rent', 900, { day: 5 })), 'Rent')
  await line(MONTH, { kind: 'budget', amount: 1000, categoryId: food })
  const tell = async (at: Date) => moneyNotices({ entries: await db.moneyEntries.toArray(), plans: await db.moneyPlans.toArray(), templates: [],
    categories: await db.moneyCategories.toArray(), main: 'USD' }, at).map(n => n.title)
  expect(await tell(day(8))).toEqual([])
  expect(await tell(day(10))).toEqual(['Rent is due today'])
  await pay(MONTH, rent)
  const eat = async (amount: number) => run('moneyEntry.create', { date: `${MONTH}-05`, money: { kind: 'expense', accountId: (await db.moneyAccounts.toArray())[0].id, currency: 'USD',
    amount, parts: [{ categoryId: food, amount }] } })
  await eat(850)
  expect(await tell(day(10))).toEqual(['Food: $1.50 left'])
  await eat(150)
  expect(await tell(day(10))).toEqual(['Food: the budget is used up'])
})
