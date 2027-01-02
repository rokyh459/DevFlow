import { Calendar, EyeOff, Link2, Plus, Type, X } from 'lucide-react'
import { newId } from '@devflow/core/model/ids'
import type { OwnField } from '@devflow/core/secrets/entry'
import { Button, Field, IconButton, Input, Menu } from '@devflow/ui'
import { FieldInput } from './FieldInput'
import { NOT_OURS } from './SecretField'

const TYPES = [
  { value: 'text', label: 'Text', icon: <Type size={14} /> }, { value: 'hidden', label: 'Hidden', icon: <EyeOff size={14} /> },
  { value: 'date', label: 'Date', icon: <Calendar size={14} /> }, { value: 'link', label: 'Link', icon: <Link2 size={14} /> },
] satisfies { value: OwnField['type']; label: string; icon: React.ReactNode }[]

const inOrder = (all: Record<string, OwnField>) => Object.entries(all).sort((a, b) => a[1].order - b[1].order)

/** Fields of the person's own: security questions, a customer number. */
export function OwnFields({ value, onChange }: { value: Record<string, OwnField>; onChange: (v: Record<string, OwnField>) => void }) {
  const list = inOrder(value)
  const set = (id: string, p: Partial<OwnField>) => onChange({ ...value, [id]: { ...value[id], ...p } })
  return <>
    {list.map(([id, f]) => (
      <div key={id} className="pw-own">
        <Field label="Name of the field"><Input {...NOT_OURS} autoFocus={!f.label && !f.value} maxLength={100} value={f.label}
          onChange={e => set(id, { label: e.target.value })} /></Field>
        <FieldInput def={{ id, label: f.label || 'Value', type: f.type }} value={f.value} onChange={v => set(id, { value: v })} />
        <IconButton small label={`Remove ${f.label || 'the field'}`} onClick={() => onChange(Object.fromEntries(list.filter(([x]) => x !== id)))}><X size={14} /></IconButton>
      </div>
    ))}
  </>
}
export function AddField({ value, onChange }: { value: Record<string, OwnField>; onChange: (v: Record<string, OwnField>) => void }) {
  const add = (type: OwnField['type']) => onChange({ ...value, [newId()]: { type, label: '', value: '', order: (inOrder(value).at(-1)?.[1].order ?? 0) + 1 } })
  return <Menu label="Kind of field" items={TYPES} onPick={add} trigger={p => <Button size="s" icon={<Plus size={13} />} {...p}>Add a field</Button>} />
}
