import type { MoneyEntry } from '@devflow/core/model/schemas'
import { flowOf, type Flow } from '@devflow/core/money/report'
import { monthOf } from '@devflow/core/money/sums'
import type { MoneyData } from './data'
import { amountText, wordsOf } from './shared'

/* What the Transactions page is asked for, and what that comes to. */

export type AskedKind = 'expense' | 'income'
/** What has no category, and what never has one, are chosen where categories are. */
export const NO_CATEGORY = 'none'
const OTHERS = ['debt', 'save', 'transfer']
export interface Asked { text: string; kind: AskedKind | null; /** A category, NO_CATEGORY, or a kind without one. */ category: string | null; /** The month it counts for. */ month: string | null }

type Known = Pick<MoneyData, 'category'>
const isOf = (id: string | null, asked: string, data: Known) => (asked === NO_CATEGORY ? !id || !data.category.has(id) : id === asked)
const hasCategory = ({ money: m }: MoneyEntry, asked: string, data: Known) => ('parts' in m ? m.parts.some(p => isOf(p.categoryId, asked, data)) : m.kind === asked)
const says = (e: MoneyEntry, data: MoneyData, text: string) => {
  const { title, category } = wordsOf(e, data), amount = amountText(e)
  return [title, category, e.note, amount, amount.replace(/,/g, '')].some(s => s.toLowerCase().includes(text))
}
export function foundIn(data: MoneyData, { text, kind, category, month }: Asked): MoneyEntry[] {
  const words = text.trim().toLowerCase()
  return data.entries.filter(e => (!month || monthOf(e) === month) && (!kind || e.money.kind === kind) && (!category || hasCategory(e, category, data)) && (!words || says(e, data, words)))
}

/** What a payment that is split has for the category that is asked for; null when that is all of it. */
export function partIn({ money: m }: MoneyEntry, category: string | null, data: Known): number | null {
  if (!category || !('parts' in m) || m.parts.length < 2) return null
  const part = m.parts.filter(p => isOf(p.categoryId, category, data)).reduce((n, p) => n + p.amount, 0)
  return part === m.amount ? null : part
}
type Sums = Pick<Flow, 'earned' | 'spent' | 'loans' | 'saved' | 'left' | 'unknown'>
/** With a category only its part of each counts, as in Categories. */
export function sumsOf(data: MoneyData, entries: readonly MoneyEntry[], category: string | null): Sums {
  const flow = flowOf({ entries, goals: [], main: data.main, rates: data.prefs.rates }, { span: 'dates', from: '', to: '9999' })
  if (!category || OTHERS.includes(category)) return flow
  const of = (by: Flow['spentBy']) => [...by].reduce((n, [id, amount]) => (isOf(id, category, data) ? n + amount : n), 0)
  const earned = of(flow.earnedBy), spent = of(flow.spentBy)
  return { earned, spent, loans: 0, saved: 0, left: earned - spent, unknown: flow.unknown }
}
