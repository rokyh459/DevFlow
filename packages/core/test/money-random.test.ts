import { expect, it } from 'vitest'
import { execute, undoRun } from '@devflow/core/actions/registry'
import { setKV } from '@devflow/core/database/db'
import { convert } from '@devflow/core/money/currency'
import { MONEY_PREFS_KEY } from '@devflow/core/money/prefs'
import { monthId, planView, spentRows } from '@devflow/core/money/plan'
import { flowOf, periodOf } from '@devflow/core/money/report'
import { balancesOf, debtsOf, groupBy, monthOf, savedOf, totalsOf } from '@devflow/core/money/sums'
import type { MoneyAccount, MoneyCategory, MoneyDebt, MoneyEntry, MoneyGoal } from '@devflow/core/model/schemas'
import { moneyPlanSchema } from '@devflow/core/model/schemas/money'
import { withVault } from '@devflow/core/money/vault'
import '@devflow/modules/system/actions'
import { db } from '../../../tests/support/helpers'

/** The same numbers every time, so a failure can be found again. */
function dice(seed: number) {
  return (below: number) => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * below)
  }
}
type Input = Record<string, unknown>
const run = async <T>(name: string, input: Input) => (await execute(name, input)).result as T
const sum = (list: Iterable<number>) => [...list].reduce((a, b) => a + b, 0)

/** Counted by hand and apart from core/money, the slow and plain way. */
function byHand(accounts: MoneyAccount[], entries: MoneyEntry[]) {
  const balance = Object.fromEntries(accounts.map(a => [a.id, a.opening]))
  let earned = 0, spent = 0, owed = 0, saved = 0
  for (const { money: m } of entries) {
    if (m.kind === 'transfer') { balance[m.accountId] -= m.amount; balance[m.toAccountId] += m.toAmount; continue }
    if (m.kind === 'debt') { balance[m.accountId] += m.way === 'in' ? m.amount : -m.amount; owed += m.way === 'out' ? m.amount : -m.amount; continue }
    if (m.kind === 'save') { balance[m.accountId] += m.way === 'in' ? m.amount : -m.amount; saved += m.way === 'out' ? m.amount : -m.amount; continue }
    const main = m.currency === 'USD' ? m.amount : convert(m.amount, m.currency, 'USD', m.rate!)
    if (m.kind === 'income') { balance[m.accountId] += m.amount; earned += main }
    else if (m.refund) { balance[m.accountId] += m.amount; spent -= main }
    else { balance[m.accountId] -= m.amount; spent += main }
  }
  return { balance, earned, spent, owed, saved }
}

it.each([1, 2, 3])('stays right through any changes, undone and restored (%i)', async seed => {
  const roll = dice(seed), pick = <T>(list: T[]) => list[roll(list.length)]
  await setKV(MONEY_PREFS_KEY, { currency: 'USD', rates: {} })
  const accounts: MoneyAccount[] = [], cats: Record<'expense' | 'income', MoneyCategory[]> = { expense: [], income: [] }
  for (const [name, currency, opening] of [['Cash', 'USD', 10_000], ['Yen', 'JPY', 0], ['Dinar', 'KWD', -500]] as const) accounts.push(await run('moneyAccount.create', { name, currency, opening }))
  for (const kind of ['expense', 'income'] as const) for (const name of ['One', 'Two', 'Three']) cats[kind].push(await run('moneyCategory.create', { name, kind }))

  const debts: MoneyDebt[] = []
  for (const way of ['lent', 'borrowed']) debts.push(await run('moneyDebt.create', { person: way, way, currency: 'USD', opening: 5000 }))
  // One goal has something from before savings were entries.
  const goals: MoneyGoal[] = [], old = { a: { date: '2026-03-01', amount: 700, at: '' }, b: { date: '2026-05-31', amount: -200, at: '' } }
  for (const log of [old, {}]) goals.push(await run('moneyGoal.create', { name: 'Goal', target: 5000, log }))

  const money = (): Input => {
    const a = pick(accounts), amount = 1 + roll(100_000), kind = pick(['expense', 'expense', 'income', 'transfer', 'debt', 'save'] as const)
    if (kind === 'save') return { kind, accountId: accounts[0].id, currency: 'USD', amount: 1 + roll(9000), goalId: pick(goals).id, way: pick(['in', 'out']) }
    if (kind === 'debt') return { kind, accountId: accounts[0].id, currency: 'USD', amount: 1 + roll(9000), debtId: pick(debts).id, way: pick(['in', 'out']) }
    if (kind === 'transfer') {
      const to = pick(accounts.filter(x => x !== a))
      return { kind, accountId: a.id, currency: a.currency, amount, toAccountId: to.id, toCurrency: to.currency, toAmount: 1 + roll(100_000) }
    }
    const first = amount > 1 && roll(2) ? 1 + roll(amount - 1) : amount
    const parts = [first, amount - first].filter(Boolean).map(n => ({ categoryId: roll(4) ? pick(cats[kind]).id : null, amount: n }))
    return { kind, accountId: a.id, currency: a.currency, amount, parts, rate: a.currency === 'USD' ? null : `${roll(4)}.${1 + roll(9999)}`, ...(kind === 'expense' ? { refund: !roll(6) } : {}) }
  }
  const date = () => `2026-${String(1 + roll(12)).padStart(2, '0')}-${String(1 + roll(28)).padStart(2, '0')}`

  // A plan for every month, with a line of each kind. Its bills are paid from any month.
  const line = (kind: string, title: string, over = {}) => ({ kind, title, amount: 40_000, ...over, order: 0, at: '' })
  const lines = { pay: line('income', 'Pay'), rent: line('bill', 'Rent'), net: line('bill', 'Net'), one: line('budget', '', { categoryId: cats.expense[0].id }) }
  const all12 = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`), stamp = { createdAt: 'x', updatedAt: 'x' }
  await db.moneyPlans.bulkPut(all12.map(month => moneyPlanSchema.parse({ ...stamp, id: monthId(month), month, lines })))
  const pays = (m: Input) => (!m.parts || m.refund || roll(3) ? null : { month: pick(all12), line: m.kind === 'income' ? 'pay' : pick(['rent', 'net']),
    part: !roll(3) })

  let last: string | null = null, refused = 0
  for (let i = 0; i < 250; i++) {
    const all = await db.moneyEntries.toArray(), on = all.filter(e => !e.deletedAt), off = all.filter(e => e.deletedAt), what = roll(13)
    try {
      if (what === 12) last = (await execute('expenses.vault.move', { month: pick(all12) })).runId
      else if (what === 11) last = (await execute('expenses.goal.fromVault', { id: pick(goals).id, amount: 1 + roll(9000), date: date() })).runId
      else if (what === 10) last = (await execute('moneyDebt.update', { id: pick(debts).id, opening: 1 + roll(9000) })).runId
      else if (what === 9 && last) { await undoRun(last); last = null }
      else if (what === 8 && off.length) last = (await execute('moneyEntry.restore', { id: pick(off).id })).runId
      else if (what >= 6 && on.length) last = (await execute('moneyEntry.delete', { id: pick(on).id })).runId
      else {
        const m = money(), input = { money: m, date: date(), pays: pays(m) }
        last = (await (what >= 4 && on.length ? execute('moneyEntry.update', { id: pick(on).id, ...input }) : execute('moneyEntry.create', input))).runId
      }
    } catch (e) {
      // A loan never gets more back than was lent, nor a goal gives more than it has. What was refused changed nothing: the sums below still hold.
      expect((e as Error).message).toMatch(/ is left\.$| already came back|is set aside\.$|taken out again|Nothing is left of that month/)
      refused++
    }

    const now = (await db.moneyEntries.toArray()).filter(e => !e.deletedAt), right = byHand(accounts, now), t = totalsOf(now, 'USD')
    expect(Object.fromEntries(balancesOf(accounts, now))).toEqual(right.balance)
    expect([t.earned, t.spent, t.left, t.unknown]).toEqual([right.earned, right.spent, right.earned - right.spent, 0])
    // What others owe less what you owe: what each started with, and then all that went out less all that came back.
    const [lent, borrowed] = (await db.moneyDebts.bulkGet(debts.map(d => d.id))) as MoneyDebt[], owed = debtsOf([lent, borrowed], now)
    expect(owed.get(lent.id)!.left - owed.get(borrowed.id)!.left).toBe(lent.opening - borrowed.opening + right.owed)
    // What is left is what the accounts gained, with loans and savings; only what was set aside before those were entries is in no account.
    const saved = savedOf(withVault(goals), now)
    const flow = (p: Parameters<typeof flowOf>[1], of = goals) => flowOf({ entries: now, goals: of, main: 'USD', rates: {} }, p), whole = flow(periodOf('year', '2026-01-01'), [])
    expect([sum(saved.values()), Math.min(...saved.values()) >= 0]).toEqual([right.saved + 500, true])
    expect([whole.loans, whole.saved, whole.left]).toEqual([0 - right.owed, right.saved, right.earned - right.spent - right.owed - right.saved])
    // “You have” gained exactly what is left of all months, and only the old amounts of a goal were in no account.
    const dollars = now.filter(e => e.money.kind !== 'transfer' && e.money.currency === 'USD')
    expect(flowOf({ entries: dollars, goals: [], main: 'USD', rates: {} }, periodOf('year', '2026-01-01')).left).toBe(balancesOf([accounts[0]], dollars).get(accounts[0].id)! - accounts[0].opening)
    const each = all12.map(m => flow(periodOf('month', `${m}-01`)))
    expect([sum(each.map(f => f.loans)), sum(each.map(f => f.saved)), sum(each.map(f => f.left))]).toEqual([whole.loans, whole.saved + 500, whole.left - 500])
    // Every day by itself makes the year too.
    if (i % 50 === 0) {
      const days = Array.from({ length: 365 }, (_, n) => new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10)).map(d => flow({ span: 'dates', from: d, to: d }))
      expect([sum(days.map(f => f.earned)), sum(days.map(f => f.spent)), sum(days.map(f => f.left))]).toEqual([whole.earned, whole.spent, whole.left - 500])
    }
    // The categories make the whole, and so do the months.
    expect([sum(t.earnedBy.values()), sum(t.spentBy.values())]).toEqual([t.earned, t.spent])
    const by = groupBy(now, monthOf), months = [...by.values()].map(list => totalsOf(list, 'USD'))
    expect([sum(months.map(m => m.earned)), sum(months.map(m => m.spent))]).toEqual([t.earned, t.spent])
    // And in each month the plan's lines with what isn't planned.
    for (const month of all12) {
      const v = planView(lines as never, now, month, 'USD'), own = totalsOf(by.get(month) ?? [], 'USD')
      expect(sum(v.income.map(s => s.done)) + v.other.earned).toBe(own.earned)
      expect(sum([...v.bills, ...v.budgets].map(s => s.done - s.billed)) + v.other.spent).toBe(own.spent)
      // A budget has all that was spent on its category, and no more.
      expect(v.budgets[0].done).toBe(own.spentBy.get(cats.expense[0].id) ?? 0)
      expect(sum(v.other.spentBy.values())).toBe(v.other.spent)
      // The page's categories are all that was spent.
      expect(sum(spentRows(own, v.budgets, new Set(cats.expense.map(c => c.id))).map(r => r.done))).toBe(own.spent)
    }
  }
  expect(refused).toBeGreaterThan(0)
}, 60_000)
