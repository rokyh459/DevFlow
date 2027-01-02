import React, { useState } from 'react'
import { HandCoins, Pencil } from 'lucide-react'
import type { MoneyDebt, MoneyEntry } from '@devflow/core/model/schemas'
import { moneyText, plainAmount, readAmount } from '@devflow/core/money/currency'
import { addsTo, lendingOf } from '@devflow/core/money/sums'
import { act } from '@devflow/kit/data/hooks'
import { day, todayIso } from '@devflow/kit/data/format'
import { Button, Checkbox, DateField, Dropdown, Field, IconButton, Input, Segmented, TextArea, WindowForm, windowKind } from '@devflow/ui'
import { usualAccount } from './AddLine'
import { useMoney, type MoneyData } from './data'
import { accountOptions, CurrencyField, TrashButton } from './shared'

/* Lent and borrowed: the loan itself, and what is paid of it. */

const icon = <HandCoins size={16} />
type Loan = { debt?: MoneyDebt; way?: MoneyDebt['way'] }
type Payment = { debt: MoneyDebt } | { entry: MoneyEntry }
export const openLoan = windowKind('money-loan', (given: Loan) =>
  ({ content: close => <LoanWindow given={given} onClose={close} />, icon, ...(given.debt ? { id: `money-loan:${given.debt.id}` } : {}) }))
export const openPayment = windowKind('money-payment', (given: Payment) =>
  ({ content: close => <PaymentWindow given={given} onClose={close} />, icon, ...('entry' in given ? { id: `money:${given.entry.id}` } : {}) }))

function LoanWindow({ given, onClose }: { given: Loan; onClose: () => void }) {
  const data = useMoney()
  return data ? <LoanForm data={data} given={given} onClose={onClose} /> : null
}
const NO_ACCOUNT = 'None, it was before'
function LoanForm({ data, given: { debt, way }, onClose }: { data: MoneyData; given: Loan; onClose: () => void }) {
  const own = debt ? data.entries.filter(e => e.money.kind === 'debt' && e.money.debtId === debt.id) : [], first = debt && lendingOf(debt, own), payments = own.filter(e => e !== first)
  const usual = data.account.get(usualAccount(data) ?? ''), was = first?.money.amount ?? debt?.opening
  // Without its amount yet it is filled in like a new one.
  const start = first?.money.accountId ?? (debt?.opening || (debt && usual?.currency !== debt.currency) ? null : usual?.id ?? null)
  const [v, setV] = useState({
    way: debt?.way ?? way ?? 'lent', person: debt?.person ?? '', currency: debt?.currency ?? usual?.currency ?? data.main, amount: was ? plainAmount(was, debt!.currency) : '',
    accountId: start, date: first?.date ?? todayIso(), due: debt?.due ?? null, note: debt?.note ?? '',
  })
  const [wrong, setWrong] = useState(''), set = (p: Partial<typeof v>) => { setV(x => ({ ...x, ...p })); setWrong('') }, account = v.accountId ? data.account.get(v.accountId) : undefined
  const currency = account?.currency ?? v.currency, accounts = accountOptions(data, v.accountId).filter(o => !own.length || data.account.get(o.value)?.currency === currency)
  const back = (debt && data.owed.get(debt.id)?.back) || 0, more = debt && first ? data.owed.get(debt.id)!.total - was! : 0
  const on = v.way === 'lent' ? 'Lent on' : 'Borrowed on'
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const amount = readAmount(v.amount, currency)
    if (!amount || amount < 0) return setWrong('Type an amount')
    if (amount !== was && amount + more < back) return setWrong(`${moneyText(back, currency)} already came back`)
    const kept = { person: v.person, way: v.way, currency, due: v.due, note: v.note, amount, accountId: v.accountId, date: v.date }
    if (await (debt ? act('expenses.loan.update', { id: debt.id, ...kept }) : act('expenses.loan.start', kept))) onClose()
  }
  return (
    <WindowForm name={v.person} title={debt ? 'Edit loan' : 'New loan'} onSubmit={save} footer={<>{debt && <TrashButton type="moneyDebt" id={debt.id} onDone={onClose} />}
      <Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!v.person.trim()}>{debt ? 'Save' : 'Add'}</Button></>}>
      <div className="form-grid money-form">
        {!own.length && <Segmented label="Kind" value={v.way} onChange={x => set({ way: x })} options={[{ value: 'lent', label: 'I lent' }, { value: 'borrowed', label: 'I borrowed' }]} />}
        <Field label={v.way === 'lent' ? 'To' : 'From'} required><Input autoFocus={!debt || !!was} maxLength={80} placeholder="Name" value={v.person}
          onChange={e => set({ person: e.target.value })} /></Field>
        <Field label="Amount" required error={wrong || undefined} className="half">
          <Input autoFocus={!!debt && !was} className="money-type" inputMode="decimal" autoComplete="off" value={v.amount} onChange={e => set({ amount: e.target.value })} /></Field>
        <Field label="Currency" className="half"><CurrencyField value={currency} disabled={own.length > 0 || !!account} onChange={c => set({ currency: c })} /></Field>
        {!debt?.opening && !data.prefs.accounts && <Checkbox checked={!v.accountId} onChange={before => set({ accountId: before ? null : first?.money.accountId ?? usual?.id ?? null })}
          label="It was before" description="Doesn’t change this month" />}
        {!debt?.opening && data.prefs.accounts && <Field label="Account" hint={v.accountId ? undefined : 'Doesn’t change this month'}>
          <Dropdown label="Account" allowEmpty={NO_ACCOUNT} value={v.accountId} options={accounts}
          onChange={accountId => set({ accountId })} /></Field>}
        {account && <Field label={on} className="half"><DateField label={on} required value={v.date} onChange={d => d && set({ date: d })} /></Field>}
        <Field label="Due back" optional className={account ? 'half' : undefined}><DateField label="Due back" value={v.due} onChange={due => set({ due })} /></Field>
        <Field label="Note" optional><TextArea rows={2} autosize maxLength={2000} value={v.note} onChange={e => set({ note: e.target.value })} /></Field>
        {debt && payments.length > 0 && <ul className="money-log" aria-label="Payments">{payments.map(e => <li key={e.id}><span>{day(e.date)} · {paymentWords(debt, e)}</span>
          <b>{moneyText(e.money.amount, currency)}</b>
          <IconButton small label={`Edit the payment of ${day(e.date)}`} onClick={() => openPayment({ entry: e })}><Pencil size={13} /></IconButton></li>)}</ul>}
      </div>
    </WindowForm>
  )
}
const paymentWords = (debt: MoneyDebt, { money: m }: MoneyEntry) =>
  (m.kind === 'debt' && addsTo(debt, m) ? (debt.way === 'lent' ? 'Lent more' : 'Borrowed more') : 'Paid back')

function PaymentWindow({ given, onClose }: { given: Payment; onClose: () => void }) {
  const data = useMoney(), entry = 'entry' in given && given.entry.money.kind === 'debt' ? given.entry : null, debt = entry && data?.debt.get((entry.money as { debtId: string }).debtId)
  if (!data) return null
  // What it started with is the loan itself.
  if (debt && lendingOf(debt, data.entries)?.id === entry.id) return <LoanForm data={data} given={{ debt }} onClose={onClose} />
  return <PaymentForm data={data} given={given} onClose={onClose} />
}
function PaymentForm({ data, given, onClose }: { data: MoneyData; given: Payment; onClose: () => void }) {
  const entry = 'entry' in given ? given.entry : null, m = entry?.money.kind === 'debt' ? entry.money : null
  const debt = 'debt' in given ? given.debt : data.debt.get(m?.debtId ?? ''), currency = debt?.currency ?? m?.currency ?? data.main
  // Only from an account in its currency: a loan is counted in one.
  const accounts = accountOptions(data, m?.accountId).filter(o => data.account.get(o.value)?.currency === currency), lent = debt?.way === 'lent'
  const left = debt ? data.owed.get(debt.id)?.left ?? 0 : 0, had = debt && m && !addsTo(debt, m) ? m.amount : 0
  const usual = usualAccount(data), start = accounts.find(a => a.value === usual)?.value ?? accounts[0]?.value ?? null
  const [v, setV] = useState({ way: m?.way ?? (lent ? 'in' as const : 'out' as const), amount: m ? plainAmount(m.amount, currency) : left > 0 ? plainAmount(left, currency) : '',
    accountId: m?.accountId ?? start, date: entry?.date ?? todayIso(), note: entry?.note ?? '' })
  const [wrong, setWrong] = useState(''), set = (p: Partial<typeof v>) => { setV(x => ({ ...x, ...p })); setWrong('') }
  if (!debt) return null
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const amount = readAmount(v.amount, currency)
    if (!amount || amount < 0) return setWrong('Type an amount')
    if (!addsTo(debt, v) && amount > Math.max(left + had, had)) return setWrong(`Only ${moneyText(left + had, currency)} is left`)
    const input = { date: v.date, note: v.note, money: { kind: 'debt', accountId: v.accountId, currency, amount, debtId: debt.id, way: v.way } }
    if (await (entry ? act('moneyEntry.update', { id: entry.id, ...input }) : act('moneyEntry.create', input))) onClose()
  }
  const back = { value: lent ? 'in' as const : 'out' as const, label: lent ? 'Paid back' : 'Pay back' }
  const again = { value: lent ? 'out' as const : 'in' as const, label: lent ? 'Lent more' : 'Borrowed more' }
  return (
    <WindowForm name={debt.person} title={debt.person} onSubmit={save} footer={<>{entry && <TrashButton type="moneyEntry" id={entry.id} onDone={onClose} />}
      <Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!v.accountId}>{entry ? 'Save' : 'Add'}</Button></>}>
      <div className="form-grid money-form">
        <Segmented label="Kind" value={v.way} onChange={way => set({ way })} options={[back, again]} />
        <Field label={`Amount in ${currency}`} required error={wrong || undefined} hint={entry ? undefined : `${moneyText(left, currency)} left`}>
          <Input autoFocus className="money-type" inputMode="decimal" autoComplete="off" value={v.amount} onChange={e => set({ amount: e.target.value })} /></Field>
        {(data.prefs.accounts || !accounts.length) && <Field label="Account" error={accounts.length ? undefined : `Add an account in ${currency} in Settings first`}>
          <Dropdown label="Account" value={v.accountId} options={accounts} onChange={accountId => accountId && set({ accountId })} /></Field>}
        <Field label="Date"><DateField label="Date" required value={v.date} onChange={d => d && set({ date: d })} /></Field>
        <Field label="Note" optional><Input maxLength={2000} value={v.note} onChange={e => set({ note: e.target.value })} /></Field>
      </div>
    </WindowForm>
  )
}
