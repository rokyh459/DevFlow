import './expenses.css'
import React from 'react'
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Banknote, CreditCard, HandCoins, Landmark, PiggyBank, Tag, Trash2, Vault, Wallet, type LucideIcon } from 'lucide-react'
import type { MoneyAccount, MoneyCategory, MoneyDebt, MoneyEntry } from '@devflow/core/model/schemas'
import { currencies, moneyText } from '@devflow/core/money/currency'
import { VAULT_ID } from '@devflow/core/money/start'
import { cameIn } from '@devflow/core/money/sums'
import { act } from '@devflow/kit/data/hooks'
import { Button, Dropdown, type DropdownOption } from '@devflow/ui'
import type { MoneyData } from './data'

export const ACCOUNT_KINDS: Record<MoneyAccount['kind'], { label: string; icon: LucideIcon }> = {
  cash: { label: 'Cash', icon: Banknote }, bank: { label: 'Bank', icon: Landmark }, card: { label: 'Card', icon: CreditCard }, wallet: { label: 'Mobile wallet', icon: Wallet },
}

export function MoneyMark({ emoji, icon: Icon = Tag, color }: { emoji?: string; icon?: LucideIcon; color?: string | null }) {
  return <span className="routine-mark" data-small style={color ? { '--tone': color } as React.CSSProperties : undefined} aria-hidden="true">{emoji || <Icon size={14} />}</span>
}

/** A category's, or else which way the money went. */
export const markOf = (kind: 'expense' | 'income' | 'bill' | 'budget', c?: MoneyCategory) =>
  (c ? { emoji: c.icon, color: c.color } : { icon: kind === 'income' ? ArrowDownLeft : ArrowUpRight })

export const accountName = (data: MoneyData, id: string) => data.account.get(id)?.name ?? 'Deleted account'
export const NONE = 'No category'
export const categoryName = (data: MoneyData, id: string | null) => (id ? data.category.get(id)?.name ?? NONE : NONE)

/** What a payment of a loan was. */
export function loanWords(debt: Pick<MoneyDebt, 'person' | 'way'> | undefined, way: 'in' | 'out') {
  if (!debt) return 'Loan'
  if (debt.way === 'lent') return way === 'out' ? `Lent to ${debt.person}` : `${debt.person} paid back`
  return way === 'in' ? `Borrowed from ${debt.person}` : `Paid back to ${debt.person}`
}

/** An entry in words: what leads its row, and what is under it. */
export function wordsOf(e: MoneyEntry, data: MoneyData) {
  const m = e.money
  if (m.kind === 'transfer') {
    const account = `${accountName(data, m.accountId)} → ${accountName(data, m.toAccountId)}`
    return { title: e.title || 'Transfer', category: 'Transfer', account, mark: { icon: ArrowLeftRight } }
  }
  if (m.kind === 'debt') {
    const mark = { icon: HandCoins }, account = accountName(data, m.accountId), debt = data.debt.get(m.debtId)
    return { title: e.title || loanWords(debt, m.way), category: 'Loan', account, mark }
  }
  if (m.kind === 'save') {
    const goal = data.goal.get(m.goalId), title = !goal ? 'Savings'
      : goal.id === VAULT_ID ? (m.way === 'out' ? 'Moved to Vault' : 'Taken from Vault')
      : m.way === 'out' ? `Set aside for ${goal.name}` : `Taken out of ${goal.name}`
    return { title: e.title || title, category: 'Savings', account: accountName(data, m.accountId), mark: { emoji: goal?.icon, icon: goal?.id === VAULT_ID ? Vault : PiggyBank } }
  }
  const first = m.parts[0].categoryId ? data.category.get(m.parts[0].categoryId) : undefined
  const category = m.parts.map(p => categoryName(data, p.categoryId)).filter((n, i, all) => all.indexOf(n) === i).join(', ')
  return { title: e.title || category, category, account: accountName(data, m.accountId), mark: markOf(m.kind, first) }
}
/** With its sign: what came in has a plus. */
export function amountText({ money: m }: MoneyEntry, part?: number | null) {
  const amount = part ?? m.amount
  if (m.kind === 'transfer') return moneyText(amount, m.currency)
  return cameIn({ money: m }) ? `+${moneyText(amount, m.currency)}` : `−${moneyText(amount, m.currency)}`
}

export const accountOptions = (data: MoneyData, now?: string | null): DropdownOption[] => data.accounts.filter(a => !a.archived || a.id === now).map(a => {
  const { icon: Icon } = ACCOUNT_KINDS[a.kind]
  return { value: a.id, label: a.name, description: moneyText(data.balances.get(a.id) ?? 0, a.currency), icon: <Icon size={14} /> }
})
export const categoryOptions = (list: readonly MoneyCategory[], kind: MoneyCategory['kind']): DropdownOption[] =>
  list.filter(c => c.kind === kind).map(c => ({ value: c.id, label: c.name, icon: <MoneyMark emoji={c.icon} color={c.color} /> }))

let known: DropdownOption[] | undefined
export const currencyOptions = () => (known ??= currencies().map(c => ({ value: c.code, label: c.code, description: c.name })))
interface CurrencyProps { value: string | null; onChange: (code: string) => void; label?: string; id?: string; size?: 's' | 'm'; disabled?: boolean; placeholder?: string; className?: string }
export const CurrencyField = ({ value, onChange, label = 'Currency', ...rest }: CurrencyProps) =>
  <Dropdown {...rest} label={label} value={value} options={currencyOptions()} onChange={v => v && onChange(v)} />

/** For the forms that change something there already is. */
export const TrashButton = ({ type, id, onDone }: { type: 'moneyEntry' | 'moneyAccount' | 'moneyCategory' | 'moneyDebt' | 'moneyGoal'; id: string; onDone: () => void }) =>
  <Button variant="ghost" className="money-trash" icon={<Trash2 size={14} />} onClick={async () => { if (await act(`${type}.delete`, { id })) onDone() }}>Move to Trash</Button>

/** A month in the address. */
export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const month = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })
export const monthText = (m: string) => month.format(new Date(`${m}-01T00:00:00Z`))
/** Without its year, where that is clear. */
export const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'long', timeZone: 'UTC' })
