import React, { useState } from 'react'
import { create } from 'zustand'
import { Button, ColorField, DateField, Dropdown, Field, Input, Modal, PasswordField, TextArea, type DropdownOption } from '../ui'

/**
 * One dialog for every small form (new phase, new issue, confirm delete…).
 * Never window.prompt/confirm: those block the page for browser agents and don't match the UI.
 */
export interface FormField {
  key: string
  label: string
  type?: 'text' | 'textarea' | 'select' | 'date' | 'password' | 'color'
  options?: readonly (string | DropdownOption)[]
  /** The colours to choose from, for type 'color'. */
  swatches?: string[]
  required?: boolean
  placeholder?: string
  hint?: string
  initial?: string
  /** Half width: two in a row sit side by side (short pairs like dates, status and category). */
  half?: boolean
  /** A whole number (shows the numeric keypad on phones). */
  numeric?: boolean
}

interface FormSpec {
  title: string
  description?: string
  fields: FormField[]
  submitLabel: string
  danger?: boolean
  onSubmit: (values: Record<string, string>) => Promise<string | void | null> | string | void | null
}

const useForm = create<{ spec: FormSpec | null; set(spec: FormSpec | null): void }>(set => ({ spec: null, set: spec => set({ spec }) }))

export const openForm = (spec: FormSpec) => useForm.getState().set(spec)
export const confirmAction = (title: string, description: string, submitLabel: string, onConfirm: () => unknown) =>
  openForm({ title, description, fields: [], submitLabel, danger: true, onSubmit: async () => { await onConfirm() } })

const formIds = new WeakMap<FormSpec, number>()
let nextFormId = 0

export function FormDialogHost() {
  const spec = useForm(s => s.spec)
  const [shown, setShown] = useState<FormSpec | null>(null)
  // Keep the last spec while the modal animates out.
  if (spec && spec !== shown) { formIds.set(spec, ++nextFormId); setShown(spec) }
  const close = () => useForm.getState().set(null)
  return shown ? <FormBody key={formIds.get(shown)} spec={shown} open={!!spec} close={close} /> : null
}

function FormBody({ spec, open, close }: { spec: FormSpec; open: boolean; close: () => void }) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(spec.fields.map(f => {
      const first = f.options?.[0]
      return [f.key, f.initial ?? (f.type === 'select' && f.required && first ? (typeof first === 'string' ? first : first.value) : '')]
    })))
  const [error, setError] = useState<string | null>(null)
  const [missing, setMissing] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const set = (key: string, value: string) => {
    setValues(v => ({ ...v, [key]: value }))
    if (missing.has(key) && value.trim()) setMissing(m => { const n = new Set(m); n.delete(key); return n })
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const empty = new Set(spec.fields.filter(f => f.required && !values[f.key]?.trim()).map(f => f.key))
    setMissing(empty)
    if (empty.size) {
      (e.currentTarget as HTMLFormElement).querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      return
    }
    setBusy(true)
    setError(null)
    try {
      const problem = await spec.onSubmit(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()])))
      if (typeof problem === 'string') setError(problem)
      else close()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={close} title={spec.title} description={spec.description} size={spec.fields.length ? 'm' : 's'}
      onSubmit={submit}
      footer={<>
        <Button variant="ghost" onClick={close}>Cancel</Button>
        <Button type="submit" variant={spec.danger ? 'danger' : 'primary'} solid={spec.danger} loading={busy}>{spec.submitLabel}</Button>
      </>}>
      {spec.fields.length > 0 || error ? <div className="form-grid">
        {spec.fields.map((f, i) => {
          const value = values[f.key] ?? ''
          const invalid = missing.has(f.key)
          const common = { value, placeholder: f.placeholder, autoFocus: i === 0 }
          return (
            // A select with a default can't be left empty, so it doesn't need the required marker.
            <Field key={f.key} className={f.half ? 'half' : undefined} label={f.label} hint={f.hint} required={f.required && f.type !== 'select'} error={invalid ? `${f.label} is required.` : undefined}>
              {f.type === 'textarea' ? <TextArea rows={3} autosize {...common} onChange={e => set(f.key, e.target.value)} />
                : f.type === 'select' ? (
                  <Dropdown value={value || null} options={f.options ?? []} allowEmpty={f.required ? undefined : 'None'}
                    onChange={v => set(f.key, v ?? '')} />
                )
                  : f.type === 'date' ? <DateField value={value || null} onChange={v => set(f.key, v ?? '')} />
                    : f.type === 'color' ? <ColorField label={f.label} value={value} swatches={f.swatches} onChange={v => set(f.key, v)} />
                    : f.type === 'password' ? <PasswordField {...common} onChange={e => set(f.key, e.target.value)} />
                      : <Input {...common} inputMode={f.numeric ? 'numeric' : undefined} pattern={f.numeric ? '[0-9]*' : undefined} onChange={e => set(f.key, e.target.value)} />}
            </Field>
          )
        })}
        {error && <p className="notice red" role="alert">{error}</p>}
      </div> : null}
    </Modal>
  )
}
