import type { Money, MoneyAccount, MoneyDebt, MoneyEntry, MoneyGoal } from '../model/schemas'
import { convert, shareOut } from './currency'

/*
 * Every sum of money in DevFlow. Pages, Home and agents ask here and add up nothing themselves, so two places never say
 * something else. All of it is worked out from the entries; no total is kept anywhere.
 */

type Entry = Pick<MoneyEntry, 'date' | 'money' | 'pays'>
/** The month it counts for, `2026-12`: that of the bill it pays, or else of its date. The only rule for it there is. */
export const monthOf = (e: Pick<MoneyEntry, 'date' | 'pays'>) => e.pays?.month ?? e.date.slice(0, 7)

export interface Share { categoryId: string | null; amount: number }
/** What an entry is in the main currency. `amount` is below zero for money that came back. */
export interface Worth { kind: 'expense' | 'income'; amount: number; shares: Share[] }

/** Null for a transfer, a loan or what is set aside, which are neither. 'unknown': in another currency, without a rate. */
export function worthOf({ money: m }: Entry, main: string): Worth | null | 'unknown' {
  if (m.kind === 'transfer' || m.kind === 'debt' || m.kind === 'save') return null
  if (m.currency !== main && !m.rate) return 'unknown'
  const sign = m.kind === 'expense' && m.refund ? -1 : 1
  const amount = m.currency === main ? m.amount : convert(m.amount, m.currency, main, m.rate!)
  // Each part turned over by itself would be rounded by itself, and the parts would no longer make the whole.
  const each = m.currency === main ? m.parts.map(p => p.amount) : shareOut(amount, m.parts.map(p => p.amount))
  return { kind: m.kind, amount: sign * amount, shares: m.parts.map((p, i) => ({ categoryId: p.categoryId, amount: sign * each[i] })) }
}

export interface Totals {
  earned: number
  spent: number
  /** Earned without what was spent. */
  left: number
  /** By category, null for none. Those of `earned` add up to it, and those of `spent` too. */
  earnedBy: Map<string | null, number>
  spentBy: Map<string | null, number>
  /** Entries that couldn't be counted, as they have no rate. */
  unknown: number
}
export function totalsOf(entries: Iterable<Entry>, main: string): Totals {
  const t: Totals = { earned: 0, spent: 0, left: 0, earnedBy: new Map(), spentBy: new Map(), unknown: 0 }
  for (const e of entries) {
    const w = worthOf(e, main)
    if (!w) continue
    if (w === 'unknown') { t.unknown++; continue }
    t[w.kind === 'income' ? 'earned' : 'spent'] += w.amount
    const by = w.kind === 'income' ? t.earnedBy : t.spentBy
    for (const s of w.shares) by.set(s.categoryId, (by.get(s.categoryId) ?? 0) + s.amount)
  }
  t.left = t.earned - t.spent
  return t
}

/** Into its account, instead of out of it. A transfer is both: it says no. */
export const cameIn = ({ money: m }: Pick<MoneyEntry, 'money'>) => (m.kind === 'debt' || m.kind === 'save' ? m.way === 'in' : m.kind === 'income' || (m.kind === 'expense' && m.refund))
/** What an entry does to each account, in that account's currency. */
export function movesOf(e: Entry): [accountId: string, amount: number][] {
  const m = e.money
  if (m.kind === 'transfer') return [[m.accountId, -m.amount], [m.toAccountId, m.toAmount]]
  return [[m.accountId, cameIn(e) ? m.amount : -m.amount]]
}
/** What is in each account now, in its own currency. */
export function balancesOf(accounts: Iterable<Pick<MoneyAccount, 'id' | 'opening'>>, entries: Iterable<Entry>): Map<string, number> {
  const out = new Map([...accounts].map(a => [a.id, a.opening]))
  for (const e of entries) for (const [id, n] of movesOf(e)) if (out.has(id)) out.set(id, out.get(id)! + n)
  return out
}

/** Where money goes when nobody says: the first open account, in the main currency if there is one. */
export const mainAccount = <A extends Pick<MoneyAccount, 'currency' | 'archived'>>(accounts: readonly A[], main: string): A | undefined => {
  const open = accounts.filter(a => !a.archived)
  return open.find(a => a.currency === main) ?? open[0]
}
export interface Have { total: number; /** In currencies without a rate: said by themselves. */ others: [currency: string, amount: number][] }
/** All the money there is, in the main currency. */
export function haveOf(accounts: Iterable<Pick<MoneyAccount, 'id' | 'currency'>>, balances: ReadonlyMap<string, number>, main: string, rates: Readonly<Record<string, string>>): Have {
  const by = new Map<string, number>()
  for (const a of accounts) by.set(a.currency, (by.get(a.currency) ?? 0) + (balances.get(a.id) ?? 0))
  let total = 0
  const others: Have['others'] = []
  for (const [code, n] of by) if (code === main) total += n; else if (rates[code]) total += Math.sign(n) * convert(Math.abs(n), code, main, rates[code]); else if (n) others.push([code, n])
  return { total, others }
}

/** Entries by a key, in one go. */
export function groupBy<E extends Entry>(entries: Iterable<E>, key: (e: E) => string): Map<string, E[]> {
  const out = new Map<string, E[]>()
  for (const e of entries) { const k = key(e), had = out.get(k); if (had) had.push(e); else out.set(k, [e]) }
  return out
}

export interface DebtStanding { /** Lent or borrowed in all. */ total: number; back: number; /** Below zero: more came back than was owed. */ left: number; entries: number }
/** Lending more goes out, borrowing more comes in; the other way is a payment back. */
export const addsTo = (debt: Pick<MoneyDebt, 'way'>, m: { way: 'in' | 'out' }) => (m.way === 'out') === (debt.way === 'lent')
/** The entry a loan started with. None when it was from before, or when that entry is gone. */
export const lendingOf = <E extends Pick<MoneyEntry, 'id' | 'money'>>(debt: Pick<MoneyDebt, 'id' | 'way' | 'opening'>, entries: Iterable<E>): E | undefined =>
  (debt.opening ? undefined : [...entries].filter(({ money: m }) => m.kind === 'debt' && m.debtId === debt.id && addsTo(debt, m)).sort((a, b) => a.id.localeCompare(b.id))[0])
/** What is left of each loan, in its currency. All of its entries count, also those of a later day: a loan has its amount from the start. */
export function debtsOf(debts: Iterable<Pick<MoneyDebt, 'id' | 'way' | 'opening'>>, entries: Iterable<Entry>): Map<string, DebtStanding> {
  const list = [...debts], of = new Map(list.map(d => [d.id, d])), out = new Map(list.map(d => [d.id, { total: d.opening, back: 0, left: d.opening, entries: 0 }]))
  for (const { money: m } of entries) {
    const at = m.kind === 'debt' ? out.get(m.debtId) : undefined
    if (m.kind !== 'debt' || !at) continue
    if (addsTo(of.get(m.debtId)!, m)) at.total += m.amount; else at.back += m.amount
    at.left = at.total - at.back
    at.entries++
  }
  return out
}
/** What is still open of all loans, each way. Null when nothing is, or when they are in several currencies, which don't add up. */
export function stillOwed(debts: Iterable<Pick<MoneyDebt, 'id' | 'way' | 'currency'>>, owed: ReadonlyMap<string, Pick<DebtStanding, 'left'>>) {
  const open = [...debts].map(d => ({ ...d, left: owed.get(d.id)?.left ?? 0 })).filter(d => d.left > 0)
  if (!open.length || open.some(d => d.currency !== open[0].currency)) return null
  const all = (way: MoneyDebt['way']) => open.reduce((n, d) => n + (d.way === way ? d.left : 0), 0)
  return { currency: open[0].currency, lent: all('lent'), borrowed: all('borrowed') }
}
/** What it adds to its goal: below zero when it is taken out. */
export const savingOf = (m: Extract<Money, { kind: 'save' }>) => (m.way === 'out' ? m.amount : -m.amount)
/** What is set aside for each goal: its entries, and what was written in it before those were there. */
export function savedOf(goals: Iterable<Pick<MoneyGoal, 'id' | 'log'>>, entries: Iterable<Entry>): Map<string, number> {
  const out = new Map([...goals].map(g => [g.id, Object.values(g.log).reduce((n, l) => n + l.amount, 0)]))
  for (const { money: m } of entries) if (m.kind === 'save' && out.has(m.goalId)) out.set(m.goalId, out.get(m.goalId)! + savingOf(m))
  return out
}
