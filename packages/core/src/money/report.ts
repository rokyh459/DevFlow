import type { MoneyEntry, MoneyGoal } from '../model/schemas'
import { lastOfMonth } from '../routine/day'
import { convert } from './currency'
import { monthOf, totalsOf, type Totals } from './sums'

/* Which entries a month, a year or some dates are about, and what they come to. The amounts come from totalsOf, as everywhere. */

export type Span = 'month' | 'year' | 'dates'
/** Both days are in it. A month and a year count by month (monthOf), so a bill paid early is in its own; dates count by the day itself. */
export interface Period { span: Span; from: string; to: string }
type Dated = Pick<MoneyEntry, 'date' | 'pays'>

export function periodOf(span: Exclude<Span, 'dates'>, day: string): Period {
  if (span === 'year') return { span, from: `${day.slice(0, 4)}-01-01`, to: `${day.slice(0, 4)}-12-31` }
  const month = day.slice(0, 7)
  return { span, from: `${month}-01`, to: `${month}-${lastOfMonth(`${month}-01`)}` }
}
export const isIn = (e: Dated, p: Period) => {
  if (p.span === 'dates') return e.date >= p.from && e.date <= p.to
  const month = monthOf(e)
  return month >= p.from.slice(0, 7) && month <= p.to.slice(0, 7)
}

/** `left` here is what is really at hand of it: earned and not spent, with the loans that came or went, and without what was set aside. */
export interface Flow extends Totals { /** Borrowed or paid back to you, less what you lent or paid back. */ loans: number; /** Set aside for goals, less what was taken out. */ saved: number }
interface FlowInput { entries: readonly MoneyEntry[]; goals: readonly Pick<MoneyGoal, 'log'>[]; main: string; rates: Readonly<Record<string, string>> }
export function flowOf({ entries, goals, main, rates }: FlowInput, p: Period): Flow {
  const own = entries.filter(e => isIn(e, p)), t = { ...totalsOf(own, main), loans: 0, saved: 0 }
  for (const { money: m } of own) {
    if (m.kind !== 'debt' && m.kind !== 'save') continue
    // These keep no rate of their own: the one from Settings is used.
    if (m.currency !== main && !rates[m.currency]) { t.unknown++; continue }
    const amount = m.currency === main ? m.amount : convert(m.amount, m.currency, main, rates[m.currency])
    // Both leave an account or come into it, which is all they are here.
    t[m.kind === 'debt' ? 'loans' : 'saved'] += (m.way === 'in') === (m.kind === 'debt') ? amount : -amount
  }
  for (const g of goals) for (const l of Object.values(g.log)) if (l.date >= p.from && l.date <= p.to) t.saved += l.amount
  t.left += t.loans - t.saved
  return t
}
