import React, { useState } from 'react'
import { Pencil, PiggyBank, X } from 'lucide-react'
import type { MoneyEntry, MoneyGoal } from '@devflow/core/model/schemas'
import { moneyText, plainAmount, readAmount } from '@devflow/core/money/currency'
import { VAULT_ID } from '@devflow/core/money/start'
import { savingOf } from '@devflow/core/money/sums'
import { act } from '@devflow/kit/data/hooks'
import { day, todayIso } from '@devflow/kit/data/format'
import { Button, Checkbox, DateField, Dropdown, Field, IconButton, Input, Segmented, WindowForm, windowKind } from '@devflow/ui'
import { rememberAccount, usualAccount } from './AddLine'
import { useMoney, type MoneyData } from './data'
import { accountOptions, TrashButton } from './shared'

const icon = <PiggyBank size={16} />
interface Given { goalId?: string; /** What was set aside or taken out, to change it. */ entry?: MoneyEntry }
export const openGoal = windowKind('money-goal', ({ goalId }: Given) =>
  ({ content: close => <GoalWindow goalId={goalId} form={GoalForm} onClose={close} />, icon, ...(goalId ? { id: `money-goal:${goalId}` } : {}) }))
export const openSaved = windowKind('money-saved', (given: Given) =>
  ({ content: close => <GoalWindow {...given} form={SavedForm} onClose={close} />, icon, ...(given.entry ? { id: `money:${given.entry.id}` } : {}) }))

interface FormProps { data: MoneyData; goal?: MoneyGoal; entry?: MoneyEntry; onClose: () => void }
function GoalWindow({ goalId, entry, form: Form, onClose }: Given & { form: React.ComponentType<FormProps>; onClose: () => void }) {
  const data = useMoney(), goal = data?.goals.find(g => g.id === goalId)
  return data && (!goalId || goal) ? <Form data={data} goal={goal} entry={entry} onClose={onClose} /> : null
}

function GoalForm({ data, goal, onClose }: FormProps) {
  const [v, setV] = useState({ name: goal?.name ?? '', icon: goal?.icon ?? '', target: goal?.target ? plainAmount(goal.target, data.main) : '', date: goal?.date ?? null })
  const [wrong, setWrong] = useState(false), set = (p: Partial<typeof v>) => { setV(x => ({ ...x, ...p })); setWrong(false) }
  const old = Object.entries(goal?.log ?? {}).map(([id, l]) => ({ id, date: l.date, amount: l.amount, entry: undefined }))
  const own = data.entries.flatMap(e => {
    const m = e.money
    return goal && m.kind === 'save' && m.goalId === goal.id ? [{ id: e.id, date: e.date, amount: savingOf(m), entry: e }] : []
  })
  const log = [...own, ...old].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const target = readAmount(v.target, data.main)
    if (!target || target < 0) return setWrong(true)
    if (await act(goal ? 'moneyGoal.update' : 'moneyGoal.create', { ...(goal ? { id: goal.id } : {}), ...v, target })) onClose()
  }
  const list = goal && log.length > 0 && <ul className="money-log" aria-label="Set aside">{log.map(({ id, date, amount, entry }) => {
    const words = moneyText(amount, data.main)
    return <li key={id}><span>{day(date)}</span><b>{words}</b>{entry
      ? <IconButton small label={`Change ${words}`} onClick={() => openSaved({ goalId: goal.id, entry })}><Pencil size={13} /></IconButton>
      : <IconButton small label={`Remove ${words}`} onClick={() => void act('expenses.goal.forget', { id: goal.id, entry: id })}><X size={13} /></IconButton>}</li>
  })}</ul>
  // It is only filled and emptied.
  if (goal?.id === VAULT_ID) return <WindowForm title={goal.name} footer={<Button onClick={onClose}>Close</Button>}><div className="form-grid">{list || <p>Nothing in it yet</p>}</div></WindowForm>
  return (
    <WindowForm name={v.name} title={goal ? 'Edit goal' : 'New goal'} onSubmit={save} footer={<>{goal && <TrashButton type="moneyGoal" id={goal.id} onDone={onClose} />}
      <Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!v.name.trim()}>{goal ? 'Save' : 'Add'}</Button></>}>
      <div className="form-grid">
        <div className="routine-name"><Field label="Name" required><Input autoFocus maxLength={80} placeholder="New laptop" value={v.name} onChange={e => set({ name: e.target.value })} /></Field>
          <Field label="Emoji" optional className="routine-emoji"><Input value={v.icon} maxLength={16} onChange={e => set({ icon: e.target.value.trim() })} /></Field></div>
        <Field label={`Amount in ${data.main}`} required error={wrong ? 'Type an amount' : undefined} className="half">
          <Input className="money-type" inputMode="decimal" autoComplete="off" value={v.target} onChange={e => set({ target: e.target.value })} /></Field>
        <Field label="By" optional className="half"><DateField label="By" value={v.date} onChange={date => set({ date })} /></Field>
        {list}
      </div>
    </WindowForm>
  )
}

function SavedForm({ data, goal, entry, onClose }: FormProps) {
  const m = entry?.money.kind === 'save' ? entry.money : null, accounts = accountOptions(data, m?.accountId).filter(o => data.account.get(o.value)?.currency === data.main), usual = usualAccount(data)
  const [v, setV] = useState({ way: m?.way ?? 'out' as const, amount: m ? plainAmount(m.amount, m.currency) : '', date: entry?.date ?? todayIso(),
    accountId: m?.accountId ?? accounts.find(a => a.value === usual)?.value ?? accounts[0]?.value ?? null, vault: false })
  const [wrong, setWrong] = useState(''), set = (p: Partial<typeof v>) => { setV(x => ({ ...x, ...p })); setWrong('') }
  if (!goal) return null
  const inVault = goal.id === VAULT_ID || entry ? 0 : data.saved.get(VAULT_ID) ?? 0, fromVault = v.vault && v.way === 'out'
  // Without the one that is changed here.
  const there = (data.saved.get(goal.id) ?? 0) - (m ? savingOf(m) : 0)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const amount = readAmount(v.amount, data.main)
    if (!amount || amount < 0) return setWrong('Type an amount')
    if (v.way === 'in' && amount > Math.max(there, m?.way === 'in' ? m.amount : 0)) return setWrong(`Only ${moneyText(Math.max(0, there), data.main)} is set aside`)
    if (fromVault) {
      if (amount > inVault) return setWrong(`Only ${moneyText(inVault, data.main)} is in the Vault`)
      if (await act('expenses.goal.fromVault', { id: goal.id, amount, date: v.date })) onClose()
      return
    }
    const input = { date: v.date, money: { kind: 'save', accountId: v.accountId, currency: data.main, amount, goalId: goal.id, way: v.way } }
    if (!await (entry ? act('moneyEntry.update', { id: entry.id, ...input }) : act('moneyEntry.create', input))) return
    rememberAccount(v.accountId)
    onClose()
  }
  return (
    <WindowForm name={goal.name} title={goal.name} onSubmit={save} footer={<>{entry && <TrashButton type="moneyEntry" id={entry.id} onDone={onClose} />}
      <Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!v.accountId}>Save</Button></>}>
      <div className="form-grid money-form">
        <Segmented label="Kind" value={v.way} onChange={way => set({ way })} options={[{ value: 'out', label: 'Add' }, { value: 'in', label: 'Take out' }]} />
        <Field label={`Amount in ${data.main}`} required error={wrong || undefined} hint={v.way === 'in' ? `${moneyText(there, data.main)} set aside` : undefined}>
          <Input autoFocus className="money-type" inputMode="decimal" autoComplete="off" value={v.amount} onChange={e => set({ amount: e.target.value })} /></Field>
        {inVault > 0 && v.way === 'out' && <Checkbox checked={v.vault} onChange={vault => set({ vault })} label="From the Vault" description={`${moneyText(inVault, data.main)} is in it`} />}
        {(data.prefs.accounts || !accounts.length) && !fromVault && <Field label={v.way === 'out' ? 'From' : 'To'}
          error={accounts.length ? undefined : `Add an account in ${data.main} in Settings first`}>
          <Dropdown label="Account" value={v.accountId} options={accounts} onChange={accountId => accountId && set({ accountId })} /></Field>}
        <Field label="Date"><DateField label="Date" required value={v.date} onChange={d => d && set({ date: d })} /></Field>
      </div>
    </WindowForm>
  )
}
