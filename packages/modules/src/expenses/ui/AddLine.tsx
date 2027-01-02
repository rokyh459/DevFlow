import React, { useRef, useState } from 'react'
import { MoreHorizontal, Plus } from 'lucide-react'
import { mainAccount } from '@devflow/core/money/sums'
import { act } from '@devflow/kit/data/hooks'
import { Button, DateField, Dropdown, IconButton, Input, Segmented } from '@devflow/ui'
import { CategoryField } from './CategoryField'
import type { MoneyData } from './data'
import { draftOf, moneyOf } from '../draft'
import { openEntry } from './EntryForm'
import { askAbout } from './pays'
import { accountOptions } from './shared'

const LAST = 'devflow-money-account'
/** The one used last, so that it needs no choosing; the main one where accounts aren't kept apart. */
export const usualAccount = (data: MoneyData) => {
  const last = data.prefs.accounts ? data.account.get(localStorage.getItem(LAST) ?? '') : undefined
  return (last && !last.archived ? last : mainAccount(data.accounts, data.main))?.id ?? null
}
export const rememberAccount = (id: string | null) => { if (id) localStorage.setItem(LAST, id) }

/** It empties and stays, so a whole day goes in one after another. `dated`: another month is open, so the day is asked. */
export function AddLine({ data, start, dated }: { data: MoneyData; start: string; dated: boolean }) {
  const [chosen, setChosen] = useState<string | null>(null), date = chosen ?? start
  const [v, setV] = useState(() => draftOf(null, { date, accountId: usualAccount(data) })), [wrong, setWrong] = useState(false), [busy, setBusy] = useState(false)
  const amount = useRef<HTMLInputElement>(null), set = (p: Partial<typeof v>) => { setV(x => ({ ...x, ...p })); setWrong(false) }
  const draft = { ...v, date }, accounts = accountOptions(data)
  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    const made = moneyOf(draft, data.account, data.prefs)
    if ('trouble' in made) {
      if (made.trouble.amount) { setWrong(true); amount.current?.focus() } else openEntry(draft)
      return
    }
    setBusy(true)
    const ok = await act('moneyEntry.create', { date, title: v.title, money: made.money }, { quiet: true })
    setBusy(false)
    if (!ok) return
    rememberAccount(v.accountId)
    askAbout(ok, data)
    set({ amount: '', title: '', categoryId: null })
    amount.current?.focus()
  }
  const kind = v.kind === 'income' ? 'income' : 'expense'
  return (
    <form className="money-add" aria-label="Add a transaction" onSubmit={e => void add(e)}>
      <Segmented label="Kind" value={kind} onChange={k => set({ kind: k, categoryId: null })}
        options={[{ value: 'expense', label: 'Spent' }, { value: 'income', label: 'Earned' }]} />
      <Input ref={amount} aria-label="Amount" className="money-type" inputMode="decimal" autoComplete="off" placeholder="0" invalid={wrong} value={v.amount}
        leading={v.accountId ? data.account.get(v.accountId)?.currency : data.main} onChange={e => set({ amount: e.target.value })} />
      <Input aria-label={kind === 'income' ? 'From' : 'What for'} placeholder={kind === 'income' ? 'From' : 'What for'} maxLength={200} value={v.title}
        onChange={e => set({ title: e.target.value })} />
      <CategoryField data={data} kind={kind} placeholder="Category" allowEmpty="No category" value={v.categoryId} onChange={categoryId => set({ categoryId })} />
      {data.prefs.accounts && <Dropdown label="Account" value={v.accountId} options={accounts} onChange={accountId => set({ accountId })} />}
      {dated && <DateField label="Date" required value={date} onChange={d => d && setChosen(d)} />}
      <span className="money-add-end">
        <IconButton label="More options" onClick={() => { openEntry(draft); set({ amount: '', title: '', categoryId: null }) }}><MoreHorizontal size={16} /></IconButton>
        <Button type="submit" variant="primary" icon={<Plus size={15} />} loading={busy}>Add</Button>
      </span>
    </form>
  )
}
