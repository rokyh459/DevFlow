import React, { useEffect, useRef, useState, type ReactNode } from 'react'
import { CircleHelp, SquarePen, TriangleAlert } from 'lucide-react'
import { useUi } from '../data/state'
import { Button, Checkbox, ColorField, DateField, Dropdown, Field, Input, PasswordField, RadioGroup, TextArea, WindowForm, closeWindow, openWindow, useWindows, type DropdownOption } from '@devflow/ui'
import { LogoField } from './LogoField'

/**
 * One look for every small form (new phase, new issue, confirm delete…): each is a window of its own.
 * Never window.prompt/confirm: those block the page for browser agents and don't match the UI.
 */
export interface FormField {
  key: string
  label: string
  /** 'checkbox' gives 'true' or ''; 'multiselect' the values joined by commas; 'choice' shows every option as a card (two or three, each worth a line of explanation). */
  type?: 'text' | 'textarea' | 'select' | 'multiselect' | 'choice' | 'checkbox' | 'date' | 'password' | 'color' | 'logo'
  options?: readonly (string | DropdownOption)[]
  /** For type 'select': the choices for what is filled in now, instead of `options`. */
  optionsFor?: (values: Record<string, string>) => readonly DropdownOption[]
  /** The colours to choose from, for type 'color'. */
  swatches?: string[]
  /** For type 'logo', which stands before the field that follows it: how it looks with what is filled in. */
  preview?: (values: Record<string, string>) => ReactNode
  required?: boolean
  placeholder?: string
  hint?: string
  /** Help that isn't needed every time: behind an icon at the label. */
  info?: string
  initial?: string
  /** Half width: two in a row sit side by side (short pairs like dates, status and category). */
  half?: boolean
  /** A whole number (shows the numeric keypad on phones). */
  numeric?: boolean
  /** For type 'date': also take a time of day (HH:MM), kept under this key. */
  timeKey?: string
  initialTime?: string
  /** Shown, and required, only while this holds for what is filled in. */
  when?: (values: Record<string, string>) => boolean
}

interface FormSpec {
  title: string
  /** In the title bar and the dock. */
  icon?: ReactNode
  description?: string
  fields: FormField[]
  submitLabel: string
  /** What else changes when the field `key` does: a milestone goes when its project does. */
  settle?: (values: Record<string, string>, key: string) => Record<string, string>
  danger?: boolean
  /** `say` shows how far it is, for what takes a while. */
  onSubmit: (values: Record<string, string>, say: (step: string) => void) => Promise<string | void | null> | string | void | null
}

/** The last question asked. A new one takes its place, unless it was minimized to answer later. */
let question = ''

/** Opens the form in a window of its own, so several can be filled in side by side. */
export const openForm = (spec: FormSpec) => {
  if (spec.fields.length) { openWindow(close => <FormWindow spec={spec} close={close} />, { icon: spec.icon ?? <SquarePen size={16} /> }); return }
  const last = useWindows.getState().list.find(w => w.id === question)
  if (last && !last.minimized) closeWindow(question)
  question = openWindow(close => <Question spec={spec} close={close} />, { icon: spec.icon ?? (spec.danger ? <TriangleAlert size={16} /> : <CircleHelp size={16} />) })
}
export const confirmAction = (title: string, description: string, submitLabel: string, onConfirm: () => unknown) =>
  openForm({ title, description, fields: [], submitLabel, danger: true, onSubmit: async () => { await onConfirm() } })

/** Runs the form's action: it closes when that worked, else it says what went wrong. */
function useSubmit(spec: FormSpec, close: () => void) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [step, setStep] = useState('')
  const open = useRef(true)
  useEffect(() => { open.current = true; return () => { open.current = false } }, [])
  // A window closed while it was still working can't show what went wrong.
  const wrong = (text: string) => { if (open.current) setError(text); else useUi.getState().toast({ text, tone: 'error' }) }
  const run = async (values: Record<string, string>) => {
    setBusy(true)
    setError(null)
    try {
      const problem = await spec.onSubmit(values, setStep)
      if (typeof problem === 'string') wrong(problem)
      else close()
    } catch (err) {
      wrong((err as Error).message)
    } finally {
      setBusy(false)
      setStep('')
    }
  }
  return { error, busy, step, run }
}

/** Nothing to fill in, only a yes or no. Focus starts on Cancel when the answer can't be taken back. */
function Question({ spec, close }: { spec: FormSpec; close: () => void }) {
  const { error, busy, step, run } = useSubmit(spec, close)
  return (
    <WindowForm question title={spec.title} description={spec.description} onSubmit={e => { e.preventDefault(); void run({}) }}
      footer={<>
        <Button variant="ghost" data-autofocus={spec.danger || undefined} onClick={close}>Cancel</Button>
        <Button type="submit" data-autofocus={!spec.danger || undefined} variant={spec.danger ? 'danger' : 'primary'} solid={spec.danger} loading={busy}>{spec.submitLabel}</Button>
      </>}>
      {error && <p className="notice red" role="alert">{error}</p>}
      {step && <p className="faint" role="status">{step}</p>}
    </WindowForm>
  )
}

/** What stands together: a logo with the field after it, and checkboxes that follow each other. */
function rowsOf(fields: FormField[]) {
  const rows: FormField[][] = []
  for (const f of fields) {
    const last = rows.at(-1)
    if (last && ((f.type === 'checkbox' && last[0].type === 'checkbox') || (last[0].type === 'logo' && last.length === 1))) last.push(f)
    else rows.push([f])
  }
  return rows
}

function FormWindow({ spec, close }: { spec: FormSpec; close: () => void }) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(spec.fields.flatMap(f => {
      const first = f.options?.[0]
      const own = [f.key, f.initial ?? (f.type === 'select' && f.required && first ? (typeof first === 'string' ? first : first.value) : '')]
      return f.timeKey && f.initialTime ? [own, [f.timeKey, f.initialTime]] : [own]
    })))
  const { error, busy, step, run } = useSubmit(spec, close)
  const [missing, setMissing] = useState<Set<string>>(new Set())
  const set = (key: string, value: string) => {
    setValues(v => {
      const next = { ...v, [key]: value }
      return spec.settle ? spec.settle(next, key) : next
    })
    if (missing.has(key) && value.trim()) setMissing(m => { const n = new Set(m); n.delete(key); return n })
  }

  const shown = spec.fields.filter(f => !f.when || f.when(values))
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const empty = new Set(shown.filter(f => f.required && !values[f.key]?.trim()).map(f => f.key))
    setMissing(empty)
    if (empty.size) return
    void run(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()])))
  }
  // Named in the dock by the first thing typed in it.
  const first = spec.fields.find(f => !f.type || f.type === 'text')

  const control = (f: FormField) => {
    const value = values[f.key] ?? ''
    const invalid = missing.has(f.key)
    const common = { value, placeholder: f.placeholder, autoFocus: f === shown.find(x => x.type !== 'logo') }
    return (
      // A select with a default can't be left empty, so it doesn't need the required marker.
      f.type === 'choice' ? <RadioGroup key={f.key} legend={f.label} hint={f.hint} variant="cards" columns={1} value={value} onChange={v => set(f.key, v)}
        options={(f.options ?? []).map(o => typeof o === 'string' ? { value: o, label: o } : { value: o.value, label: o.label, description: o.description, icon: o.icon })} /> :
      <Field key={f.key} className={f.half ? 'half' : undefined} label={f.label} hint={f.hint} info={f.info} required={f.required && f.type !== 'select'} error={invalid ? `${f.label} is required.` : undefined}>
        {f.type === 'multiselect' ? <Dropdown multiple value={value ? value.split(',') : []} options={f.options ?? []} placeholder={f.placeholder ?? 'None'} onChange={v => set(f.key, v.join(','))} />
          : f.type === 'textarea' ? <TextArea rows={3} autosize {...common} onChange={e => set(f.key, e.target.value)} />
          : f.type === 'select' ? (
            <Dropdown value={value || null} options={f.optionsFor?.(values) ?? f.options ?? []} allowEmpty={f.required ? undefined : 'None'}
              onChange={v => set(f.key, v ?? '')} />
          )
            : f.type === 'date' ? <DateField value={value || null} onChange={v => { set(f.key, v ?? ''); if (!v && f.timeKey) set(f.timeKey, '') }}
                {...f.timeKey ? { time: values[f.timeKey] || null, onTimeChange: (t: string | null, d: string) => { set(f.key, d); set(f.timeKey!, t ?? '') } } : {}} />
              : f.type === 'color' ? <ColorField label={f.label} value={value} swatches={f.swatches} onChange={v => set(f.key, v)} />
              : f.type === 'password' ? <PasswordField {...common} onChange={e => set(f.key, e.target.value)} />
                : <Input {...common} inputMode={f.numeric ? 'numeric' : undefined} pattern={f.numeric ? '[0-9]*' : undefined} onChange={e => set(f.key, e.target.value)} />}
      </Field>
    )
  }
  const check = (f: FormField) => (
    <div key={f.key} className={f.half ? 'half' : undefined}><Checkbox checked={values[f.key] === 'true'} onChange={v => set(f.key, v ? 'true' : '')} label={f.label} description={f.hint} /></div>
  )

  return (
    <WindowForm title={spec.title} name={first && values[first.key]} description={spec.description} onSubmit={submit}
      footer={<>
        <Button variant="ghost" onClick={close}>Cancel</Button>
        <Button type="submit" variant={spec.danger ? 'danger' : 'primary'} loading={busy}>{spec.submitLabel}</Button>
      </>}>
      <div className="form-grid">
        {rowsOf(shown).map(row => row[0].type === 'checkbox' ? <div key={row[0].key} className="form-checks">{row.map(check)}</div>
          : row[0].type === 'logo' ? (
            <div key={row[0].key} className="form-lead">
              <LogoField value={values[row[0].key] ?? ''} onChange={v => set(row[0].key, v)} preview={row[0].preview?.(values)} />
              {row.slice(1).map(control)}
            </div>
          ) : control(row[0]))}
        {error && <p className="notice red" role="alert">{error}</p>}
        {step && <p className="faint" role="status">{step}</p>}
      </div>
    </WindowForm>
  )
}
