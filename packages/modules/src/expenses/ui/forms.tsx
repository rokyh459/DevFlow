import React, { useState } from 'react'
import type { MoneyAccount, MoneyCategory } from '@devflow/core/model/schemas'
import { plainAmount, readAmount } from '@devflow/core/money/currency'
import { act } from '@devflow/kit/data/hooks'
import { STATUS_COLORS } from '@devflow/kit/layout/status'
import { Button, Checkbox, closeWindow, ColorField, Dropdown, Field, Input, openWindow, Segmented, WindowForm } from '@devflow/ui'
import type { MoneyData } from './data'
import { ACCOUNT_KINDS, CurrencyField, TrashButton } from './shared'

const KINDS = Object.entries(ACCOUNT_KINDS).map(([value, { label, icon: Icon }]) => ({ value: value as MoneyAccount['kind'], label, icon: <Icon size={14} /> }))
const used = (data: MoneyData, id: string) => data.entries.some(({ money: m }) => m.accountId === id || (m.kind === 'transfer' && m.toAccountId === id))

export const openAccount = (data: MoneyData, account?: MoneyAccount) => {
  const id = `money-account:${account?.id ?? 'new'}`
  openWindow(<AccountForm data={data} account={account} onClose={() => closeWindow(id)} />, { id })
}
function AccountForm({ data, account, onClose }: { data: MoneyData; account?: MoneyAccount; onClose: () => void }) {
  const [v, setV] = useState({ name: account?.name ?? '', kind: account?.kind ?? 'bank', currency: account?.currency ?? data.main,
    opening: account ? plainAmount(account.opening, account.currency) : '', archived: account?.archived ?? false })
  const [wrong, setWrong] = useState(false), set = (p: Partial<typeof v>) => { setV(x => ({ ...x, ...p })); setWrong(false) }, has = !!account && used(data, account.id)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const opening = v.opening.trim() ? readAmount(v.opening, v.currency) : 0
    if (opening === null) return setWrong(true)
    if (await act(account ? 'moneyAccount.update' : 'moneyAccount.create', { ...(account ? { id: account.id } : {}), ...v, opening })) onClose()
  }
  return (
    <WindowForm name={v.name} title={account ? 'Edit account' : 'New account'} onSubmit={save} footer={<>{account && !has && <TrashButton type="moneyAccount" id={account.id} onDone={onClose} />}
      <Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!v.name.trim()}>{account ? 'Save' : 'Add account'}</Button></>}>
      <div className="form-grid">
        <Field label="Name" required><Input autoFocus maxLength={80} value={v.name} onChange={e => set({ name: e.target.value })} /></Field>
        <Field label="Kind" className="half"><Dropdown label="Kind" value={v.kind} options={KINDS} onChange={kind => kind && set({ kind })} /></Field>
        <Field label="Currency" className="half"><CurrencyField value={v.currency} disabled={has} onChange={currency => set({ currency })} /></Field>
        <Field label="Balance at the start" error={wrong ? 'Not an amount' : undefined}>
          <Input className="money-type" inputMode="decimal" autoComplete="off" value={v.opening} onChange={e => set({ opening: e.target.value })} /></Field>
        {account && <Checkbox checked={v.archived} onChange={archived => set({ archived })} label="Archived" description="Not offered any more. Its transactions stay." />}
      </div>
    </WindowForm>
  )
}

export const openCategory = (category?: MoneyCategory, kind: MoneyCategory['kind'] = 'expense') => {
  const id = `money-category:${category?.id ?? 'new'}`
  openWindow(<CategoryForm category={category} kind={kind} onClose={() => closeWindow(id)} />, { id })
}
/** For where one is chosen: of that kind, and handed back once it is there. */
export const addCategory = (kind: MoneyCategory['kind'], name: string, onMade: (id: string) => void) =>
  void openWindow(close => <CategoryForm kind={kind} name={name} onMade={onMade} onClose={close} />)
interface CategoryProps { category?: MoneyCategory; kind: MoneyCategory['kind']; name?: string; onMade?: (id: string) => void; onClose: () => void }
function CategoryForm({ category, kind: first, name = '', onMade, onClose }: CategoryProps) {
  const [v, setV] = useState({ name: category?.name ?? name.slice(0, 60), icon: category?.icon ?? '', color: category?.color ?? STATUS_COLORS[0], kind: category?.kind ?? first })
  const set = (p: Partial<typeof v>) => setV(x => ({ ...x, ...p }))
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const kept = await act(category ? 'moneyCategory.update' : 'moneyCategory.create', { ...(category ? { id: category.id } : {}), ...v })
    if (!kept) return
    onMade?.(kept.id)
    onClose()
  }
  return (
    <WindowForm name={v.name} title={category ? 'Edit category' : 'New category'} onSubmit={save} footer={<>{category && <TrashButton type="moneyCategory" id={category.id} onDone={onClose} />}
      <Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!v.name.trim()}>{category ? 'Save' : 'Add category'}</Button></>}>
      <div className="form-grid">
        {!category && !onMade && <Segmented label="For" value={v.kind} onChange={kind => set({ kind })} options={[{ value: 'expense', label: 'Expenses' }, { value: 'income', label: 'Income' }]} />}
        <div className="routine-name"><Field label="Name" required><Input autoFocus maxLength={60} value={v.name} onChange={e => set({ name: e.target.value })} /></Field>
          <Field label="Emoji" optional className="routine-emoji"><Input value={v.icon} maxLength={16} onChange={e => set({ icon: e.target.value.trim() })} /></Field></div>
        <Field label="Colour"><ColorField value={v.color} swatches={STATUS_COLORS} onChange={color => set({ color })} /></Field>
      </div>
    </WindowForm>
  )
}
