import { z } from 'zod'
import type { MoneyEntry } from '@devflow/core/model/schemas'
import { dayDate } from '@devflow/core/model/schemas/base'
import { monthText } from '@devflow/core/model/schemas/money'
import { plainAmount } from '@devflow/core/money/currency'
import { dueOn, planFor, plannedLeft, planView, type Standing } from '@devflow/core/money/plan'
import { flowOf, isIn, periodOf, type Period } from '@devflow/core/money/report'
import { balancesOf, debtsOf, savedOf } from '@devflow/core/money/sums'
import { isOn } from '@devflow/core/modules/flags'
import { readMoney, type AgentMoney } from './data'

export const expensesGetInput = z.object({
  what: z.enum(['month', 'entries', 'report', 'setup', 'goals', 'actions']).default('month').describe('setup: accounts, categories; actions: what expenses_write takes'),
  month: monthText.optional(), from: dayDate.optional(), to: dayDate.optional(), text: z.string().optional(), limit: z.number().int().min(1).max(500).optional(),
}).strict()
type Asked = z.infer<typeof expensesGetInput>

/** Only what says something. */
const lean = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== false && !(Array.isArray(v) && !v.length)))

const flowBy = (d: AgentMoney, p: Period) => flowOf({ ...d, goals: isOn('expenses.goals') ? d.goals : [], rates: d.prefs.rates }, p)
export async function readExpenses(i: Asked) {
  const d = await readMoney(), say = (n: number) => plainAmount(n, d.main)
  const category = new Map(d.categories.map(c => [c.id, c.name])), account = new Map(d.accounts.map(a => [a.id, a.name])), person = new Map(d.debts.map(x => [x.id, x.person]))
  const goal = new Map(d.goals.map(g => [g.id, g.name]))
  const named = (id: string | null) => (id && category.get(id)) || 'No category'
  // Those of deleted categories are together, so they make the total.
  const by = (sums: ReadonlyMap<string | null, number>) => {
    const out = new Map<string, number>()
    for (const [id, n] of sums) out.set(named(id), (out.get(named(id)) ?? 0) + n)
    return Object.fromEntries([...out].map(([name, n]) => [name, say(n)]))
  }
  const totals = (p: Period) => {
    const t = flowBy(d, p)
    return lean({ earned: say(t.earned), spent: say(t.spent), loans: t.loans ? say(t.loans) : null,
      setAside: t.saved ? say(t.saved) : null, left: say(t.left), spentBy: by(t.spentBy), earnedBy: by(t.earnedBy), withoutRate: t.unknown || null })
  }
  const row = (e: MoneyEntry) => {
    const m = e.money, base = { id: e.id, date: e.date, kind: m.kind, amount: plainAmount(m.amount, m.currency), currency: m.currency === d.main ? null : m.currency,
      account: account.get(m.accountId), title: e.title, note: e.note }
    if (m.kind === 'transfer') return lean({ ...base, to: account.get(m.toAccountId), arrived: m.toCurrency === m.currency ? null : `${plainAmount(m.toAmount, m.toCurrency)} ${m.toCurrency}` })
    if (m.kind === 'debt') return lean({ ...base, kind: 'loan', loan: person.get(m.debtId), way: m.way })
    if (m.kind === 'save') return lean({ ...base, kind: 'saving', goal: goal.get(m.goalId), way: m.way })
    const parts = m.parts.length > 1 ? m.parts.map(p => ({ category: named(p.categoryId), amount: plainAmount(p.amount, m.currency) })) : null
    return lean({ ...base, category: parts ? null : named(m.parts[0].categoryId), parts, refund: m.kind === 'expense' && m.refund, rate: m.rate, projectId: e.projectId, billable: e.billable,
      pays: e.pays })
  }

  if (i.what === 'setup') {
    const until = d.entries.filter(e => e.date <= d.today), balances = balancesOf(d.accounts, until)
    return {
      mainCurrency: d.main, today: d.today, rates: d.prefs.rates,
      accounts: d.accounts.map(a => lean({ id: a.id, name: a.name, kind: a.kind, currency: a.currency, balance: plainAmount(balances.get(a.id) ?? 0, a.currency), archived: a.archived })),
      categories: d.categories.map(c => ({ id: c.id, name: c.name, for: c.kind })),
    }
  }
  if (i.what === 'goals') {
    const owed = debtsOf(d.debts, d.entries), saved = savedOf(d.goals, d.entries)
    return {
      currency: d.main,
      ...(isOn('expenses.goals') ? { goals: d.goals.map(g => lean({ id: g.id, name: g.name, target: g.target && say(g.target), saved: say(saved.get(g.id)!), by: g.date })) } : {}),
      ...(isOn('expenses.loans') ? { loans: d.debts.map(x => lean({ id: x.id, person: x.person, way: x.way, currency: x.currency, total: plainAmount(owed.get(x.id)!.total, x.currency),
        left: plainAmount(owed.get(x.id)!.left, x.currency), due: x.due, note: x.note })) } : {}),
    }
  }
  if (i.what === 'entries') {
    const text = i.text?.toLowerCase(), all = d.entries.filter(e => (!i.from || e.date >= i.from) && (!i.to || e.date <= i.to) && (!i.month || isIn(e, periodOf('month', `${i.month}-01`)))).map(row)
    const found = text ? all.filter(r => JSON.stringify(r).toLowerCase().includes(text)) : all, limit = i.limit ?? 50
    return { currency: d.main, entries: found.slice(0, limit), ...(found.length > limit ? { more: found.length - limit } : {}) }
  }
  if (i.what === 'report') {
    const from = i.from ?? `${d.today.slice(0, 7)}-01`, to = i.to ?? d.today
    return { currency: d.main, from, to, ...totals({ span: 'dates', from, to }) }
  }
  const month = i.month ?? d.today.slice(0, 7), p = periodOf('month', `${month}-01`), own = d.entries.filter(e => isIn(e, p)), plan = isOn('expenses.plan') ? planFor(month, d.plans, d.templates,
    d.today.slice(0, 7)) : null
  if (!plan) return { currency: d.main, month, ...totals(p) }
  const v = planView(plan.lines, own, month, d.main)
  const line = (s: Standing) => lean({ id: s.id, title: s.line.title, category: s.line.categoryId && named(s.line.categoryId), planned: say(s.line.amount), done: say(s.done),
    left: say(s.left), due: s.line.day && dueOn(month, s.line.day), closed: s.closed })
  return {
    currency: d.main, month, ...totals(p), plan: lean({
      notStarted: plan.ahead, income: v.income.map(line), bills: v.bills.map(line), budgets: v.budgets.map(s => { const { closed: _, ...rest } = line(s) as Record<string, unknown>; return rest }),
      leftOver: say(plannedLeft(v, flowBy(d, p))), notPlanned: lean({ spent: v.other.spent ? say(v.other.spent) : null, earned: v.other.earned ? say(v.other.earned) : null }),
    }),
  }
}
