import React, { useState } from 'react'
import { Pencil, Repeat } from 'lucide-react'
import type { PlanLine } from '@devflow/core/model/schemas'
import { plainAmount, readAmount } from '@devflow/core/money/currency'
import { usualOf } from '@devflow/core/money/plan'
import { act } from '@devflow/kit/data/hooks'
import { day } from '@devflow/kit/data/format'
import { Button, Checkbox, Dropdown, Field, IconButton, Input, Segmented, WindowForm, windowKind } from '@devflow/ui'
import { CategoryField } from './CategoryField'
import { useMoney, type MoneyData } from './data'
import { openEntry } from './EntryForm'
import { accountOptions, amountText, monthName } from './shared'

/** `categoryId`: the one a limit is for. */
interface Given { month: string; kind: PlanLine['kind']; id?: string; line?: PlanLine; categoryId?: string }
export const openLine = windowKind('money-line', (given: Given) =>
  ({ content: close => <LineWindow given={given} onClose={close} />, icon: <Repeat size={16} />, ...(given.id ? { id: `money-line:${given.id}` } : {}) }))

function LineWindow({ given, onClose }: { given: Given; onClose: () => void }) {
  const data = useMoney()
  return data ? <LineForm data={data} given={given} onClose={onClose} /> : null
}

const DAYS = Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))
const TITLES = { income: 'Edit income', bill: 'Edit bill', budget: 'Limit' }

function LineForm({ data, given: { month, id, line, categoryId, ...given }, onClose }: { data: MoneyData; given: Given; onClose: () => void }) {
  const usual = usualOf(data.templates), [kind, setKind] = useState(given.kind), budget = kind === 'budget'
  const [v, setV] = useState({
    title: line?.title ?? '', amount: line ? plainAmount(line.amount, data.main) : '', categoryId: line?.categoryId ?? categoryId ?? null,
    accountId: line?.accountId ?? null, day: line?.day ?? null, every: (!id || !usual || !!usual.lines[id]) as boolean,
  })
  const [wrong, setWrong] = useState(false), set = (p: Partial<typeof v>) => { setV(x => ({ ...x, ...p })); setWrong(false) }
  const paid = id ? data.entries.filter(e => e.pays?.month === month && e.pays.line === id) : []
  const keep = async (next: object | null) => { if (await act('expenses.monthly.line', { month, ...(id ? { id } : {}), line: next, every: v.every }, { quiet: !!next })) onClose() }
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const amount = readAmount(v.amount, data.main), { every: _, ...rest } = v
    if (!amount || amount < 0) return setWrong(true)
    await keep({ ...rest, kind, amount })
  }
  return (
    <WindowForm name={v.title} title={budget || id ? TITLES[kind] : 'New bill or income'} onSubmit={save} footer={<>
      {id && <Button variant="ghost" className="money-trash" onClick={() => void keep(null)}>Remove</Button>}
      <Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={budget ? !v.categoryId : !v.title.trim()}>{id || budget ? 'Save' : 'Add'}</Button></>}>
      <div className="form-grid money-form">
        {!id && !budget && <Segmented label="Kind" value={kind} onChange={k => { setKind(k); set({ categoryId: null }) }}
          options={[{ value: 'bill', label: 'Bill' }, { value: 'income', label: 'Income' }]} />}
        {!budget && <Field label="Name" required><Input autoFocus={!id} maxLength={120} placeholder={kind === 'income' ? 'Salary' : 'Rent'} value={v.title}
          onChange={e => set({ title: e.target.value })} /></Field>}
        {budget && <Field label="Category" required><CategoryField data={data} kind="expense" value={v.categoryId} onChange={c => set({ categoryId: c })} /></Field>}
        <Field label={budget ? `At most, in ${data.main}` : `Amount in ${data.main}`} required error={wrong ? 'Type an amount' : undefined}>
          <Input autoFocus={!!id || !!categoryId} className="money-type" inputMode="decimal" autoComplete="off" value={v.amount} onChange={e => set({ amount: e.target.value })} /></Field>
        {!budget && <>
          <Field label="Day" optional className="half"><Dropdown label="Day" allowEmpty="Any day" value={v.day ? String(v.day) : null} options={DAYS}
            onChange={d => set({ day: d ? Number(d) : null })} /></Field>
          <Field label="Category" optional className="half"><CategoryField data={data} kind={kind === 'income' ? 'income' : 'expense'} allowEmpty="No category" value={v.categoryId}
            onChange={c => set({ categoryId: c })} /></Field>
          {data.prefs.accounts && <Field label="Account" optional><Dropdown label="Account" allowEmpty="Any account" value={v.accountId} options={accountOptions(data, v.accountId)}
            onChange={accountId => set({ accountId })} /></Field>}
        </>}
        <Checkbox checked={v.every} onChange={every => set({ every })} label="Every month" description={v.every ? undefined : `Only in ${monthName(month)}`} />
        {paid.length > 0 && <ul className="money-log" aria-label="Payments">{paid.map(e => <li key={e.id}><span>{day(e.date)}</span><b>{amountText(e)}</b>
          <IconButton small label={`Edit the payment of ${day(e.date)}`} onClick={() => openEntry(e)}><Pencil size={13} /></IconButton></li>)}</ul>}
      </div>
    </WindowForm>
  )
}
