import React, { useState } from 'react'
import { Tag } from 'lucide-react'
import { entryOf } from '@devflow/core/secrets/entry'
import { act } from '@devflow/kit/data/hooks'
import { STATUS_COLORS } from '@devflow/kit/layout/status'
import { Button, ColorField, Dropdown, Field, Input, WindowForm } from '@devflow/ui'
import { offered } from '../store/categories'
import { saveEntry } from '../store/entries'
import { saving, type Item } from './data'
import { openPrivate } from './Private'
import { NOT_OURS } from './SecretField'

/** `onMade`: chosen where it was asked for. */
export const openCategory = (item?: Item, name = '', onMade?: (id: string) => void) =>
  openPrivate(close => <CategoryForm item={item} name={name} onMade={onMade} close={close} />, { icon: <Tag size={16} />, ...(item ? { id: `password-category:${item.id}` } : {}) })

function CategoryForm({ item, name, onMade, close }: { item?: Item; name: string; onMade?: (id: string) => void; close: () => void }) {
  const [v, setV] = useState({ title: item?.entry.title ?? name, icon: item?.entry.icon ?? '', color: item?.entry.color || STATUS_COLORS[0] }),
    set = (p: Partial<typeof v>) => setV(x => ({ ...x, ...p }))
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const id = await saving(() => saveEntry(item?.id ?? null, null, now => ({ ...(now ?? entryOf({ type: 'category' })), ...v, title: v.title.trim() })))
    if (id) { onMade?.(id); close() }
  }
  const trash = async () => { if (item && await act('secret.delete', { id: item.id })) close() }
  return (
    <WindowForm title={item ? 'Edit category' : 'New category'} name={v.title} onSubmit={e => void save(e)} footer={<>
      {item && <Button variant="ghost" className="pw-first" onClick={() => void trash()}>Move to Trash</Button>}
      <Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" disabled={!v.title.trim()}>Save</Button></>}>
      <div className="form-grid">
        <Field label="Name" className="half"><Input {...NOT_OURS} autoFocus maxLength={60} value={v.title} onChange={e => set({ title: e.target.value })} /></Field>
        <Field label="Emoji" optional className="half"><Input value={v.icon} maxLength={16} onChange={e => set({ icon: e.target.value.trim() })} /></Field>
        <Field label="Colour"><ColorField value={v.color} swatches={STATUS_COLORS} onChange={color => set({ color })} /></Field>
      </div>
    </WindowForm>
  )
}

/** What it gives goes through `savedCategory` before it is saved. */
export function CategoryField({ value, categories, onChange }: { value: string | null; categories: Item[]; onChange: (id: string | null) => void }) {
  const all = [...categories, ...offered(categories)]
  return <Field label="Category" className="half"><Dropdown label="Category" allowEmpty="None" value={all.some(c => c.id === value) ? value : null}
    options={all.map(c => ({ value: c.id, label: c.entry.title, icon: <span>{c.entry.icon}</span> }))} onChange={onChange}
    onAdd={{ label: 'New category…', run: typed => openCategory(undefined, typed, onChange) }} /></Field>
}
