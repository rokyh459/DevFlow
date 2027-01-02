import React, { useState } from 'react'
import { ArrowLeftRight, Wallet } from 'lucide-react'
import type { MoneyEntry } from '@devflow/core/model/schemas'
import { isOn } from '@devflow/core/modules/flags'
import { act } from '@devflow/kit/data/hooks'
import { todayIso } from '@devflow/kit/data/format'
import { Button, Checkbox, DateField, Dropdown, Field, Fold, FoldToggle, Input, Segmented, TextArea, WindowForm, windowKind } from '@devflow/ui'
import { rememberAccount, usualAccount } from './AddLine'
import { useMoney, type MoneyData } from './data'
import { draftOf, guessTaken, moneyOf, type Draft, type Trouble } from '../draft'
import { AmountFields } from './AmountFields'
import { CategoryField } from './CategoryField'
import { accountOptions, CurrencyField, TrashButton } from './shared'
import { askAbout } from './pays'
import { openSaved } from './GoalForms'
import { openPayment } from './LoanForms'
import { PaysField } from './PaysField'
import { ProjectField } from './ProjectField'
import { Receipts } from './Receipts'
import { SplitFields } from './SplitFields'
import { Start } from './Start'

type Given = MoneyEntry | Partial<Draft>
const isEntry = (g: Given): g is MoneyEntry => 'money' in g
const entryWindow = windowKind('money-entry', (given: Given) =>
  ({ content: close => <EntryWindow given={given} onClose={close} />, icon: <Wallet size={16} />, ...(isEntry(given) ? { id: `money:${given.id}` } : {}) }))
/** A new one, started with what is known of it, or one to change. */
export const openEntry = (given: Given = {}) => {
  if (!isEntry(given)) return entryWindow(given)
  return given.money.kind === 'debt' ? openPayment({ entry: given }) : given.money.kind === 'save' ? openSaved({ goalId: given.money.goalId, entry: given }) : entryWindow(given)
}

function EntryWindow({ given, onClose }: { given: Given; onClose: () => void }) {
  const data = useMoney()
  if (data === null) return <WindowForm title="Expenses"><Start /></WindowForm>
  return data ? <EntryForm data={data} given={given} onClose={onClose} /> : null
}

const NAMES = { expense: 'expense', income: 'income', transfer: 'transfer' }
function EntryForm({ data, given, onClose }: { data: MoneyData; given: Given; onClose: () => void }) {
  const entry = isEntry(given) ? given : null
  const [failed, setFailed] = useState('')
  const [v, setV] = useState<Draft>(() => draftOf(entry, { date: todayIso(), accountId: usualAccount(data), ...(entry ? {} : given as Partial<Draft>) }))
  const [trouble, setTrouble] = useState<Trouble>({}), [busy, setBusy] = useState(false)
  // Today needs no saying.
  const [dated] = useState(!!entry || v.date !== todayIso())
  const [more, setMore] = useState(!!v.split || v.refund || !!v.note || !!v.currency || !!v.receipts.length || !!v.projectId || !!v.pays)
  const set = (p: Partial<Draft>) => { setTrouble({}); setFailed(''); setV(x => {
    const next = { ...x, ...p }, account = next.accountId ? data.account.get(next.accountId) : undefined
    // Follows what is typed until it is changed itself.
    const asked = 'amount' in p || 'currency' in p || 'accountId' in p
    if (account && next.currency && asked && (!x.taken || x.taken === guessTaken(x, account, data.prefs))) next.taken = guessTaken(next, account, data.prefs)
    return next
  }) }
  const transfer = v.kind === 'transfer', { accounts } = data.prefs
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const made = moneyOf(v, data.account, data.prefs)
    if ('trouble' in made) { setTrouble(made.trouble); if (made.trouble.split) setMore(true); return }
    setBusy(true)
    try {
      const kept = await act(entry ? 'moneyEntry.update' : 'moneyEntry.create', { ...(entry ? { id: entry.id } : {}), date: v.date, title: v.title, note: v.note, pays: transfer || v.refund
        ? null : v.pays, receipts: v.receipts, projectId: v.projectId, billable: v.kind === 'expense' && !!v.projectId && v.billable, money: made.money }, { throws: true })
      rememberAccount(v.accountId)
      if (kept && !entry) askAbout(kept, data)
      onClose()
    } catch (err) { setFailed((err as Error).message) } finally { setBusy(false) }
  }
  const kind = v.kind === 'income' ? 'income' : 'expense', account = v.accountId ? data.account.get(v.accountId) : undefined, own = account?.currency ?? data.main
  const date = <Field label="Date"><DateField label="Date" required value={v.date} onChange={d => d && set({ date: d })} /></Field>
  return (
    <WindowForm name={v.title} title={entry ? `Edit ${NAMES[v.kind]}` : `New ${NAMES[v.kind]}`} onSubmit={save} footer={<>
      {entry && <TrashButton type="moneyEntry" id={entry.id} onDone={onClose} />}
      <Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>{entry ? 'Save' : 'Add'}</Button></>}>
      <div className="form-grid money-form">
        {failed && <p className="notice error" role="alert">{failed}</p>}
        <Segmented label="Kind" value={v.kind} onChange={k => set({ kind: k, categoryId: null, split: null, refund: false, pays: null, currency: null, taken: '' })}
          options={[{ value: 'expense', label: 'Spent' }, { value: 'income', label: 'Earned' },
            ...(accounts || transfer ? [{ value: 'transfer' as const, label: 'Transfer', icon: <ArrowLeftRight size={13} /> }] : [])]} />
        <AmountFields v={v} set={set} data={data} trouble={trouble} />
        <Field label={v.kind === 'income' ? 'From' : 'What for'} optional><Input maxLength={200} value={v.title} onChange={e => set({ title: e.target.value })} /></Field>
        {!transfer && !v.split && <Field label="Category">
          <CategoryField data={data} kind={kind} allowEmpty="No category" value={v.categoryId} onChange={categoryId => set({ categoryId })} /></Field>}
        {(accounts || transfer || !v.accountId) && <Field label={transfer ? 'From account' : 'Account'} error={trouble.account} className={transfer ? 'half' : undefined}>
          <Dropdown label="Account" value={v.accountId} options={accountOptions(data, v.accountId)} onChange={accountId => set({ accountId })} /></Field>}
        {transfer && <Field label="To account" error={trouble.to} className="half">
          <Dropdown label="To account" value={v.toAccountId} options={accountOptions(data, v.toAccountId)} onChange={toAccountId => set({ toAccountId })} /></Field>}
        {dated && date}
        <div className="routine-more">
          <FoldToggle open={more} onToggle={() => setMore(o => !o)} label={more ? 'Less' : 'More'} controls="money-more"><span>More</span></FoldToggle>
          <Fold open={more} id="money-more"><div className="form-grid">
            {!dated && date}
            {!transfer && <Field label="Currency"><CurrencyField value={v.currency ?? own} onChange={c => set({ currency: c === own ? null : c })} /></Field>}
            {!transfer && !v.refund && <PaysField v={v} set={set} data={data} />}
            {!transfer && account && <SplitFields v={v} set={set} data={data} account={account} error={trouble.split} />}
            {v.kind === 'expense' && <Checkbox checked={v.refund} onChange={refund => set({ refund })} label="This is a refund" />}
            {!transfer && isOn('expenses.projects') && <ProjectField v={v} set={set} />}
            <Field label="Note" optional><TextArea rows={2} autosize maxLength={2000} value={v.note} onChange={e => set({ note: e.target.value })} /></Field>
            <Receipts ids={v.receipts} onChange={receipts => set({ receipts })} />
          </div></Fold>
        </div>
      </div>
    </WindowForm>
  )
}
