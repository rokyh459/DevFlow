import type { Money, MoneyAccount, MoneyEntry } from '@devflow/core/model/schemas'
import { convert, plainAmount, readAmount } from '@devflow/core/money/currency'
import type { MoneyPrefs } from '@devflow/core/money/prefs'

/* A transaction as it is typed, and what is kept of it. No React, so it can be tested. */

/** Loans and savings have forms of their own (LoanForms.tsx, GoalForms.tsx). */
export type Kind = Exclude<Money['kind'], 'debt' | 'save'>
export interface DraftPart { categoryId: string | null; amount: string }
export interface Draft {
  kind: Kind
  amount: string
  /** What the amount was asked in; null for the account's own currency. */
  currency: string | null
  /** With another currency: what was taken from the account. */
  taken: string
  accountId: string | null
  toAccountId: string | null
  toAmount: string
  rate: string
  categoryId: string | null
  /** Null while it is all for one category. */
  split: DraftPart[] | null
  refund: boolean
  date: string
  title: string
  note: string
  /** The bill it pays, or the income it is. */
  pays: MoneyEntry['pays']
  receipts: string[]
  projectId: string | null
  billable: boolean
}
export type Trouble = Partial<Record<'amount' | 'taken' | 'account' | 'to' | 'toAmount' | 'rate' | 'split', string>>
type Accounts = ReadonlyMap<string, MoneyAccount>

export function draftOf(entry: MoneyEntry | null, start: Partial<Draft> & { date: string }): Draft {
  const empty: Draft = {
    kind: 'expense', amount: '', currency: null, taken: '', accountId: null, toAccountId: null, toAmount: '', rate: '', categoryId: null, split: null, refund: false, title: '', note: '',
      pays: null, receipts: [], projectId: null, billable: false, ...start,
  }
  if (!entry || entry.money.kind === 'debt' || entry.money.kind === 'save') return empty
  const m = entry.money, base = { ...empty, kind: m.kind, accountId: m.accountId, amount: plainAmount(m.amount, m.currency), date: entry.date, title: entry.title, note: entry.note,
    pays: entry.pays, receipts: entry.receipts, projectId: entry.projectId, billable: entry.billable }
  if (m.kind === 'transfer') return { ...base, toAccountId: m.toAccountId, toAmount: plainAmount(m.toAmount, m.toCurrency) }
  return {
    ...base, rate: m.rate ?? '', refund: m.kind === 'expense' && m.refund,
    ...(m.original ? { amount: plainAmount(m.original.amount, m.original.currency), currency: m.original.currency, taken: base.amount } : {}),
    categoryId: m.parts[0].categoryId, split: m.parts.length > 1 ? m.parts.map(p => ({ categoryId: p.categoryId, amount: plainAmount(p.amount, m.currency) })) : null,
  }
}

const positive = (text: string, currency: string) => { const n = readAmount(text, currency); return n !== null && n > 0 ? n : null }
const RATE = /^\d{1,12}(\.\d{1,12})?$/
/** A rate as people type it: 122,5 too. */
export const readRate = (text: string) => { const t = text.trim().replace(',', '.'); return RATE.test(t) && Number(t) > 0 ? t : null }

/** What is taken from the account, in its currency; null while it can't be told. */
export const takenOf = (d: Draft, account: MoneyAccount) => positive(d.currency && d.currency !== account.currency ? d.taken : d.amount, account.currency)
/** What of it isn't in a part yet. */
export const leftOf = (d: Draft, account: MoneyAccount) =>
  (takenOf(d, account) ?? 0) - (d.split ?? []).reduce((n, p) => n + (positive(p.amount, account.currency) ?? 0), 0)
/** What the other currency is in the account's, by the rates the person keeps: a start, to be changed to what was really taken. */
export function guessTaken(d: Draft, account: MoneyAccount, { rates, currency: main }: MoneyPrefs): string {
  if (!d.currency || account.currency !== main || !rates[d.currency]) return ''
  const n = positive(d.amount, d.currency)
  return n ? plainAmount(convert(n, d.currency, main, rates[d.currency]), main) : ''
}

export function moneyOf(d: Draft, accounts: Accounts, prefs: Pick<MoneyPrefs, 'currency' | 'rates'>): { money: Money } | { trouble: Trouble } {
  const from = d.accountId ? accounts.get(d.accountId) : undefined, to = d.toAccountId ? accounts.get(d.toAccountId) : undefined
  if (!from) return { trouble: { account: 'Choose an account' } }
  const other = d.kind !== 'transfer' && d.currency && d.currency !== from.currency ? d.currency : null
  const typed = positive(d.amount, other ?? from.currency), base = { accountId: from.id, currency: from.currency }
  if (!typed) return { trouble: { amount: d.amount.trim() ? 'Not an amount' : 'Type an amount' } }
  if (d.kind === 'transfer') {
    if (!to) return { trouble: { to: 'Choose an account' } }
    if (to.id === from.id) return { trouble: { to: 'Choose another account' } }
    const toAmount = to.currency === from.currency ? typed : positive(d.toAmount, to.currency)
    if (!toAmount) return { trouble: { toAmount: 'Type what arrived' } }
    return { money: { kind: 'transfer', ...base, amount: typed, toAccountId: to.id, toCurrency: to.currency, toAmount } }
  }
  const amount = takenOf(d, from)
  if (!amount) return { trouble: { taken: 'Type what was taken' } }
  const rate = from.currency === prefs.currency ? null : readRate(d.rate || prefs.rates[from.currency] || '')
  if (from.currency !== prefs.currency && !rate) return { trouble: { rate: 'Type a rate' } }
  const parts = d.split ? d.split.map(p => ({ categoryId: p.categoryId, amount: positive(p.amount, from.currency) ?? 0 })) : [{ categoryId: d.categoryId, amount }]
  if (parts.some(p => !p.amount) || parts.reduce((n, p) => n + p.amount, 0) !== amount) return { trouble: { split: 'The parts have to add up' } }
  const all = { ...base, amount, rate, parts, original: other ? { currency: other, amount: typed } : null }
  return { money: d.kind === 'income' ? { kind: 'income', ...all } : { kind: 'expense', ...all, refund: d.refund } }
}
