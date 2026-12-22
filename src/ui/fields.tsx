import React, { cloneElement, forwardRef, isValidElement, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AlertCircle, Check, Eye, EyeOff, Info, Minus, Plus, Search, Upload, X } from 'lucide-react'
import { cx, useMergedRefs, useStableId } from './core'
import { ColorPicker } from './ColorPicker'
import { Popover } from './Popover'
import { Tooltip } from './Tooltip'

/* ───────────────────────── Field: label, hint, error around one control ───────────────────────── */

/**
 * Labels a control and wires it up: the label points at the control (`id`), the hint and the error describe
 * it (aria-describedby), an error marks it invalid (aria-invalid) and is announced politely.
 * Works with every control here and with plain <input>/<textarea>.
 */
export function Field({ label, hint, info, error, required, optional, children, className, id: givenId, hideLabel, aside }: {
  label: ReactNode
  hint?: ReactNode
  /** Extra help that isn't needed every time: an icon beside the label shows it in a tooltip. */
  info?: ReactNode
  error?: ReactNode
  required?: boolean
  /** Mark the field "Optional" instead of marking required ones (when most fields are required). */
  optional?: boolean
  children: ReactNode
  className?: string
  id?: string
  /** Keep the label for screen readers only (a search box with an icon). */
  hideLabel?: boolean
  /** Something at the label's end: a counter, a link ("Forgot?"). */
  aside?: ReactNode
}) {
  const id = useStableId(givenId)
  const hintId = `${id}-hint`
  const infoId = `${id}-info`
  const errorId = `${id}-error`
  const describedBy = cx(hint ? hintId : null, info ? infoId : null, error ? errorId : null) || undefined
  const control = isValidElement(children)
    ? cloneElement(children as React.ReactElement<any>, {
      id: (children.props as any).id ?? id,
      'aria-describedby': cx((children.props as any)['aria-describedby'], describedBy) || undefined,
      'aria-invalid': error ? true : (children.props as any)['aria-invalid'],
      required: (children.props as any).required ?? required,
    })
    : children
  return (
    <div className={cx('field', error && 'has-error', className)}>
      <div className={cx('field-label-row', hideLabel && 'visually-hidden')}>
        <span className="field-label-start">
          <label htmlFor={id} className="field-label">
            {label}
            {required && !optional && <span className="field-req" aria-hidden="true">*</span>}
            {optional && <span className="field-opt">Optional</span>}
          </label>
          {info && <>
            <Tooltip content={info} labelOnly openOnPress delay={150}>
              <button type="button" className="field-info" aria-label="More info" aria-describedby={infoId}><Info size={13} aria-hidden="true" /></button>
            </Tooltip>
            <span id={infoId} className="visually-hidden">{info}</span>
          </>}
        </span>
        {aside && <span className="field-aside">{aside}</span>}
      </div>
      {control}
      <div className="field-msgs" aria-live="polite">
        {error
          ? <p id={errorId} className="field-error"><AlertCircle size={13} aria-hidden="true" />{error}</p>
          : hint ? <p id={hintId} className="field-hint">{hint}</p> : null}
      </div>
    </div>
  )
}

/* ───────────────────────── Text inputs ───────────────────────── */

export interface InputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  size?: 's' | 'm' | 'l'
  /** An icon or text inside the start of the box. */
  leading?: ReactNode
  /** Buttons or text inside the end of the box. */
  trailing?: ReactNode
  invalid?: boolean
  /** No box until hovered or focused (inline editing). */
  ghost?: boolean
  wrapperClassName?: string
}

/** A text input in a box that can hold icons and buttons. Clicking the box focuses the input. */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { size = 'm', leading, trailing, invalid, ghost, className, wrapperClassName, type = 'text', placeholder, ...rest }, ref) {
  const inner = useRef<HTMLInputElement>(null)
  const merged = useMergedRefs(ref, inner)
  return (
    <div className={cx('control', `control-${size}`, ghost && 'ghost', (invalid || rest['aria-invalid'] === true) && 'invalid', rest.disabled && 'disabled', wrapperClassName)}
      onPointerDown={e => { if (e.target === e.currentTarget) { e.preventDefault(); inner.current?.focus() } }}>
      {leading && <span className="control-adorn" aria-hidden="true">{leading}</span>}
      {/* Never without a placeholder: a Field's label rests in the box while :placeholder-shown matches. */}
      <input ref={merged} type={type} placeholder={placeholder || ' '} className={cx('control-input', className)} aria-invalid={invalid || rest['aria-invalid'] || undefined} {...rest} />
      {trailing && <span className="control-adorn end">{trailing}</span>}
    </div>
  )
})
export const TextField = Input

/** Password with a show/hide toggle. The toggle says what it will do and its state (aria-pressed). */
export const PasswordField = forwardRef<HTMLInputElement, Omit<InputProps, 'type'>>(function PasswordField(props, ref) {
  const [shown, setShown] = useState(false)
  return (
    <Input ref={ref} data-secret type={shown ? 'text' : 'password'} autoComplete={props.autoComplete ?? 'current-password'} spellCheck={false} {...props}
      trailing={<>
        {props.trailing}
        <button type="button" className="control-btn" aria-label={shown ? 'Hide password' : 'Show password'} aria-pressed={shown}
          onClick={() => setShown(s => !s)}>{shown ? <EyeOff size={15} /> : <Eye size={15} />}</button>
      </>} />
  )
})

/** Search with a magnifier, a clear button once there's text, and Escape to clear. */
export const SearchField = forwardRef<HTMLInputElement, Omit<InputProps, 'type' | 'onChange' | 'value'> & {
  value: string; onChange: (value: string) => void; shortcut?: string
}>(function SearchField({ value, onChange, shortcut, ...props }, ref) {
  const inner = useRef<HTMLInputElement>(null)
  const merged = useMergedRefs(ref, inner)
  return (
    <Input ref={merged} type="search" role="searchbox" value={value} {...props}
      leading={<Search size={15} />}
      onChange={e => onChange(e.target.value)}
      onKeyDown={e => { if (e.key === 'Escape' && value) { e.preventDefault(); e.stopPropagation(); onChange('') } props.onKeyDown?.(e) }}
      trailing={value
        ? <button type="button" className="control-btn" aria-label="Clear search" onClick={() => { onChange(''); inner.current?.focus() }}><X size={14} /></button>
        : shortcut ? <kbd className="kbd">{shortcut}</kbd> : undefined} />
  )
})

/**
 * A number with − / + steppers. Typing is free; the value is checked against min/max on blur.
 * Keys: ↑ ↓ step, PageUp/PageDown step ×10, Home/End jump to min/max. Holding a stepper repeats.
 */
export const NumberField = forwardRef<HTMLInputElement, Omit<InputProps, 'type' | 'value' | 'onChange' | 'min' | 'max' | 'step'> & {
  value: number | null; onChange: (value: number | null) => void; min?: number; max?: number; step?: number; unit?: string
}>(function NumberField({ value, onChange, min = -Infinity, max = Infinity, step = 1, unit, ...props }, ref) {
  const [text, setText] = useState(value === null ? '' : String(value))
  useEffect(() => { setText(value === null ? '' : String(value)) }, [value])
  const decimals = (String(step).split('.')[1] ?? '').length
  const clamp = (n: number) => Math.min(max, Math.max(min, Number(n.toFixed(decimals))))
  const set = (n: number | null) => { const v = n === null ? null : clamp(n); onChange(v); setText(v === null ? '' : String(v)) }
  const bump = (by: number) => set((value ?? (min > -Infinity ? min : 0)) + by)
  const repeat = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const hold = (by: number) => {
    bump(by)
    const loop = (delay: number) => { repeat.current = setTimeout(() => { bump(by); loop(Math.max(40, delay * 0.8)) }, delay) }
    loop(400)
  }
  const stop = () => clearTimeout(repeat.current)
  useEffect(() => stop, [])
  return (
    <Input ref={ref} inputMode={decimals ? 'decimal' : 'numeric'} role="spinbutton" {...props}
      aria-valuenow={value ?? undefined} aria-valuemin={Number.isFinite(min) ? min : undefined} aria-valuemax={Number.isFinite(max) ? max : undefined}
      value={text} wrapperClassName={cx('number', props.wrapperClassName)}
      onChange={e => {
        setText(e.target.value)
        // A whole valid number counts straight away (so Enter submits what's typed); blur tidies and clamps the rest.
        const n = Number(e.target.value.replace(',', '.'))
        if (e.target.value.trim() !== '' && !Number.isNaN(n) && n >= min && n <= max) onChange(n)
      }}
      onBlur={e => { const n = text.trim() === '' ? null : Number(text.replace(',', '.')); set(n === null || Number.isNaN(n) ? value : n); props.onBlur?.(e) }}
      onKeyDown={e => {
        const map: Record<string, () => void> = {
          ArrowUp: () => bump(step), ArrowDown: () => bump(-step), PageUp: () => bump(step * 10), PageDown: () => bump(-step * 10),
          Home: () => Number.isFinite(min) && set(min), End: () => Number.isFinite(max) && set(max),
        }
        if (map[e.key]) { e.preventDefault(); map[e.key]() }
        props.onKeyDown?.(e)
      }}
      trailing={<>
        {unit && <span className="control-unit">{unit}</span>}
        <span className="stepper">
          <button type="button" tabIndex={-1} aria-label="Decrease" disabled={props.disabled || (value ?? -Infinity) <= min}
            onPointerDown={e => { e.preventDefault(); hold(-step) }} onPointerUp={stop} onPointerLeave={stop}><Minus size={13} /></button>
          <button type="button" tabIndex={-1} aria-label="Increase" disabled={props.disabled || (value ?? Infinity) >= max}
            onPointerDown={e => { e.preventDefault(); hold(step) }} onPointerUp={stop} onPointerLeave={stop}><Plus size={13} /></button>
        </span>
      </>} />
  )
})

/** Multi-line text. `autosize` grows with the content up to `maxRows`; `maxLength` shows a counter. */
export const TextArea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
  autosize?: boolean; maxRows?: number; invalid?: boolean; showCount?: boolean
}>(function TextArea({ autosize, maxRows = 16, invalid, showCount, className, placeholder, ...rest }, ref) {
  const inner = useRef<HTMLTextAreaElement>(null)
  const merged = useMergedRefs(ref, inner)
  useLayoutEffect(() => {
    const el = inner.current
    if (!autosize || !el) return
    el.style.height = 'auto'
    const line = parseFloat(getComputedStyle(el).lineHeight) || 20
    el.style.height = `${Math.min(el.scrollHeight + 2, line * maxRows + 24)}px`
  }, [autosize, rest.value, maxRows])
  const length = typeof rest.value === 'string' ? rest.value.length : 0
  return (
    <div className={cx('textarea-wrap', (invalid || rest['aria-invalid'] === true) && 'invalid')}>
      <textarea ref={merged} placeholder={placeholder || ' '} className={cx('textarea', className)} aria-invalid={invalid || rest['aria-invalid'] || undefined} {...rest} />
      {showCount && rest.maxLength && (
        <span className={cx('textarea-count', length > rest.maxLength * 0.9 && 'near')} aria-hidden="true">{length}/{rest.maxLength}</span>
      )}
    </div>
  )
})

/* ───────────────────────── Choice controls ───────────────────────── */

/** A checkbox with its label (and an optional description). `indeterminate` for "some of these". */
export const Checkbox = forwardRef<HTMLInputElement, Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'type'> & {
  checked: boolean; onChange: (checked: boolean) => void; label?: ReactNode; description?: ReactNode; indeterminate?: boolean
}>(function Checkbox({ checked, onChange, label, description, indeterminate, className, id: givenId, ...rest }, ref) {
  const inner = useRef<HTMLInputElement>(null)
  const merged = useMergedRefs(ref, inner)
  const id = useStableId(givenId)
  useEffect(() => { if (inner.current) inner.current.indeterminate = !!indeterminate }, [indeterminate])
  return (
    <div className={cx('check-row', rest.disabled && 'disabled', className)}>
      <span className="checkbox">
        <input ref={merged} id={id} type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)}
          aria-describedby={description ? `${id}-d` : undefined} {...rest} />
        <svg viewBox="0 0 16 16" aria-hidden="true">
          {indeterminate ? <path d="M4 8h8" /> : <path d="M3.5 8.5l3 3 6-7" pathLength={1} />}
        </svg>
      </span>
      {(label || description) && (
        <span className="check-text">
          {label && <label htmlFor={id}>{label}</label>}
          {description && <span id={`${id}-d`} className="check-desc">{description}</span>}
        </span>
      )}
    </div>
  )
})

export interface ChoiceOption<T extends string> { value: T; label: ReactNode; description?: ReactNode; icon?: ReactNode; disabled?: boolean }

/** Several checkboxes under one legend. */
export function CheckboxGroup<T extends string>({ legend, options, value, onChange, hint, error, columns = 1 }: {
  legend: ReactNode; options: ChoiceOption<T>[]; value: T[]; onChange: (v: T[]) => void; hint?: ReactNode; error?: ReactNode; columns?: 1 | 2 | 3
}) {
  const id = useStableId()
  return (
    <fieldset className={cx('choice-group', error && 'has-error')} aria-describedby={hint || error ? `${id}-m` : undefined}>
      <legend className="field-label">{legend}</legend>
      <div className="choice-list" style={{ '--cols': columns } as React.CSSProperties}>
        {options.map(o => (
          <Checkbox key={o.value} checked={value.includes(o.value)} label={o.label} description={o.description} disabled={o.disabled}
            onChange={on => onChange(on ? [...value, o.value] : value.filter(v => v !== o.value))} />
        ))}
      </div>
      {(error || hint) && <p id={`${id}-m`} className={error ? 'field-error' : 'field-hint'}>{error ?? hint}</p>}
    </fieldset>
  )
}

/**
 * Pick one of a few options that should all be visible. Native radios, so ← → ↑ ↓ move between them.
 * `cards`: each option is a card with an icon and a description, the chosen one raised with a filled check.
 */
export function RadioGroup<T extends string>({ legend, options, value, onChange, name, variant = 'list', hint, error, columns, hideLegend }: {
  legend: ReactNode; options: ChoiceOption<T>[]; value: T | null; onChange: (v: T) => void; name?: string
  variant?: 'list' | 'cards'; hint?: ReactNode; error?: ReactNode; columns?: number; hideLegend?: boolean
}) {
  const id = useStableId()
  const group = name ?? id
  return (
    <fieldset className={cx('choice-group', `radio-${variant}`, error && 'has-error')} aria-describedby={hint || error ? `${id}-m` : undefined}>
      <legend className={cx('field-label', hideLegend && 'visually-hidden')}>{legend}</legend>
      <div className="choice-list" style={columns ? { '--cols': columns } as React.CSSProperties : undefined}>
        {options.map(o => {
          const oid = `${id}-${o.value}`
          return (
            <label key={o.value} htmlFor={oid} className={cx('radio-option', value === o.value && 'checked', o.disabled && 'disabled')}>
              <input id={oid} type="radio" name={group} value={o.value} checked={value === o.value} disabled={o.disabled}
                onChange={() => onChange(o.value)} aria-describedby={o.description ? `${oid}-d` : undefined} />
              <span className="radio-dot" aria-hidden="true" />
              {o.icon && <span className="radio-icon" aria-hidden="true">{o.icon}</span>}
              <span className="check-text">
                <span className="radio-label">{o.label}</span>
                {o.description && <span id={`${oid}-d`} className="check-desc">{o.description}</span>}
              </span>
            </label>
          )
        })}
      </div>
      {(error || hint) && <p id={`${id}-m`} className={error ? 'field-error' : 'field-hint'}>{error ?? hint}</p>}
    </fieldset>
  )
}

/** On / off that takes effect at once. With `children` it gets a visible label beside it. */
export function Switch({ checked, onChange, label, children, description, disabled, id: givenId }: {
  checked: boolean; onChange: (v: boolean) => void; label: string; children?: ReactNode; description?: ReactNode; disabled?: boolean; id?: string
}) {
  const id = useStableId(givenId)
  const control = (
    <span className="switch">
      <input id={id} type="checkbox" role="switch" aria-label={children ? undefined : label} checked={checked} disabled={disabled}
        aria-describedby={description ? `${id}-d` : undefined} onChange={e => onChange(e.target.checked)} />
      <span className="switch-track" aria-hidden="true"><span className="switch-thumb" /></span>
    </span>
  )
  if (!children) return control
  return (
    <div className={cx('switch-row', disabled && 'disabled')}>
      <span className="check-text">
        <label htmlFor={id}>{children}</label>
        {description && <span id={`${id}-d`} className="check-desc">{description}</span>}
      </span>
      {control}
    </div>
  )
}

/**
 * A value on a range. The filled part of the track shows the value; while dragging, a bubble shows the number.
 * Label both ends when the range is a trade-off ("Faster … Thorough").
 */
export function Slider({ value, onChange, min = 0, max = 100, step = 1, label, format = String, minLabel, maxLabel, disabled, id: givenId, ...aria }: {
  value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; label?: string
  format?: (v: number) => string; minLabel?: ReactNode; maxLabel?: ReactNode; disabled?: boolean; id?: string
  'aria-describedby'?: string
}) {
  const id = useStableId(givenId)
  const pct = ((value - min) / (max - min)) * 100
  return (
    <div className={cx('slider', disabled && 'disabled')} style={{ '--pct': `${pct}%`, '--p': pct / 100 } as React.CSSProperties}>
      <div className="slider-track-wrap">
        <input id={id} type="range" min={min} max={max} step={step} value={value} disabled={disabled} aria-label={label}
          aria-valuetext={format(value)} aria-describedby={aria['aria-describedby']} onChange={e => onChange(Number(e.target.value))} />
        <span className="slider-bubble" aria-hidden="true">{format(value)}</span>
      </div>
      {(minLabel || maxLabel) && <div className="slider-ends" aria-hidden="true"><span>{minLabel}</span><span>{maxLabel}</span></div>}
    </div>
  )
}

/** Pick files by clicking or dropping. The picked files are listed with a remove button each. */
export function FileField({ files, onChange, accept, multiple, disabled, hint = 'or drop files here', id: givenId, ...aria }: {
  files: File[]; onChange: (files: File[]) => void; accept?: string; multiple?: boolean; disabled?: boolean; hint?: string; id?: string
  'aria-describedby'?: string
}) {
  const id = useStableId(givenId)
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const add = (list: FileList | null) => {
    if (!list?.length) return
    const picked = [...list].filter(f => !accept || accept.split(',').some(a => {
      const t = a.trim()
      return t.startsWith('.') ? f.name.toLowerCase().endsWith(t.toLowerCase()) : t.endsWith('/*') ? f.type.startsWith(t.slice(0, -1)) : f.type === t
    }))
    onChange(multiple ? [...files, ...picked] : picked.slice(0, 1))
  }
  const kb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
  return (
    <div className="file-field">
      <div className={cx('dropzone', over && 'over', disabled && 'disabled')}
        onDragOver={e => { e.preventDefault(); if (!disabled) setOver(true) }} onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); if (!disabled) add(e.dataTransfer.files) }}>
        <Upload size={18} aria-hidden="true" />
        <span>
          <button type="button" className="link-btn" disabled={disabled} id={id} aria-describedby={aria['aria-describedby']}
            onClick={() => input.current?.click()}>Choose {multiple ? 'files' : 'a file'}</button>
          <span className="muted"> {hint}</span>
        </span>
        <input ref={input} type="file" accept={accept} multiple={multiple} hidden tabIndex={-1}
          onChange={e => { add(e.target.files); e.target.value = '' }} />
      </div>
      {files.length > 0 && (
        <ul className="file-list">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`}>
              <span className="file-name">{f.name}</span><span className="muted">{kb(f.size)}</span>
              <button type="button" className="control-btn" aria-label={`Remove ${f.name}`} onClick={() => onChange(files.filter((_, j) => j !== i))}><X size={14} /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** A list of short words (tags, labels). Enter or comma adds, Backspace on empty removes the last. */
export function TagInput({ value, onChange, placeholder = 'Add…', suggestions = [], id: givenId, max, ...aria }: {
  value: string[]; onChange: (v: string[]) => void; placeholder?: string; suggestions?: string[]; id?: string; max?: number
  'aria-describedby'?: string
}) {
  const id = useStableId(givenId)
  const [text, setText] = useState('')
  const add = (raw: string) => {
    const tag = raw.trim().replace(/,$/, '')
    if (!tag || value.includes(tag) || (max && value.length >= max)) return setText('')
    onChange([...value, tag])
    setText('')
  }
  return (
    <div className="control tags" onPointerDown={e => { if (e.target === e.currentTarget) { e.preventDefault(); document.getElementById(id)?.focus() } }}>
      <ul className="tag-list" aria-label="Added">
        {value.map(t => (
          <li key={t} className="tag">
            {t}
            <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter(x => x !== t))}><X size={11} /></button>
          </li>
        ))}
      </ul>
      <input id={id} className="control-input" value={text} placeholder={value.length ? '' : placeholder} list={suggestions.length ? `${id}-s` : undefined}
        aria-describedby={aria['aria-describedby']}
        onChange={e => (e.target.value.endsWith(',') ? add(e.target.value) : setText(e.target.value))}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); add(text) }
          else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1))
        }}
        onBlur={() => add(text)} />
      {suggestions.length > 0 && <datalist id={`${id}-s`}>{suggestions.filter(s => !value.includes(s)).map(s => <option key={s} value={s} />)}</datalist>}
    </div>
  )
}

/** A colour from a few swatches (radios), or any colour with the picker. */
export function ColorField({ value, onChange, swatches = [], id: givenId, label = 'Colour', compact }: {
  value: string; onChange: (v: string) => void; swatches?: string[]; id?: string; label?: string
  /** One control showing the colour; the swatches and the picker open from it. For tight rows. */
  compact?: boolean
}) {
  if (compact) return (
    <Popover label={label} placement="bottom-start" whole className="color-pop" trigger={t => (
      <button {...t} type="button" id={givenId} className="dropdown-trigger small color-trigger" aria-label={`${label}: ${value}`}>
        <span className="color-dot" style={{ background: value }} /><span className="dropdown-value mono">{value.toUpperCase()}</span>
      </button>
    )}>
      <div className="color-pick">
        <div className="color-field" role="radiogroup" aria-label={label}>
          {swatches.map(s => (
            <button key={s} type="button" role="radio" aria-checked={value.toLowerCase() === s.toLowerCase()} aria-label={s}
              className="swatch" style={{ '--swatch': s } as React.CSSProperties} onClick={() => onChange(s)}>
              {value.toLowerCase() === s.toLowerCase() && <Check size={12} strokeWidth={3} />}
            </button>
          ))}
        </div>
        <ColorPicker key={value} value={value} onChange={onChange} />
      </div>
    </Popover>
  )
  const id = useStableId(givenId)
  const own = !swatches.some(s => s.toLowerCase() === value.toLowerCase())
  return (
    <div className="color-field" role="radiogroup" aria-label={label}>
      {swatches.map(s => (
        <button key={s} type="button" role="radio" aria-checked={value.toLowerCase() === s.toLowerCase()} aria-label={s}
          className="swatch" style={{ '--swatch': s } as React.CSSProperties} onClick={() => onChange(s)}>
          {value.toLowerCase() === s.toLowerCase() && <Check size={12} strokeWidth={3} />}
        </button>
      ))}
      <Popover label={`Custom ${label.toLowerCase()}`} placement="bottom-end" whole className="color-pop" trigger={t => (
        <button {...t} type="button" id={id} className="swatch custom" data-chosen={own || undefined} style={{ '--swatch': value } as React.CSSProperties}
          aria-label={`Custom ${label.toLowerCase()}${own ? `, ${value}` : ''}`} title="Another colour">{own ? <Check size={12} strokeWidth={3} /> : <Plus size={12} strokeWidth={3} />}</button>
      )}><ColorPicker value={value} onChange={onChange} /></Popover>
    </div>
  )
}

/**
 * One of 2–5 options shown side by side, in a sunk track; the chosen option is a raised pill that slides to it.
 * Buttons with aria-pressed (a toggle group); ← → move between options.
 */
export function Segmented<T extends string>({ value, options, onChange, label, size = 'm' }:
  { value: T; options: { value: T; label: ReactNode; icon?: ReactNode }[]; onChange: (v: T) => void; label: string; size?: 's' | 'm' }) {
  const track = useRef<HTMLDivElement>(null)
  const [pill, setPill] = useState<{ x: number; w: number } | null>(null)
  useLayoutEffect(() => {
    const el = track.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
    if (!el) return setPill(null)
    const measure = () => { const x = el.offsetLeft, w = el.offsetWidth; setPill(p => (p && p.x === x && p.w === w ? p : { x, w })) }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(track.current!)
    return () => ro.disconnect()
  }, [value, options.length])
  const onKey = (e: React.KeyboardEvent) => {
    const i = options.findIndex(o => o.value === value)
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null
    if (next === null) return
    e.preventDefault()
    const o = options[(next + options.length) % options.length]
    onChange(o.value)
    requestAnimationFrame(() => track.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus())
  }
  return (
    <div ref={track} className={cx('segmented', size === 's' && 'small')} role="group" aria-label={label} onKeyDown={onKey}>
      {pill && <span className="segmented-pill" aria-hidden="true" style={{ transform: `translateX(${pill.x}px)`, width: pill.w }} />}
      {options.map(o => (
        <button type="button" key={o.value} aria-pressed={o.value === value} tabIndex={o.value === value ? 0 : -1} onClick={() => onChange(o.value)}>
          {o.icon}{o.label}
        </button>
      ))}
    </div>
  )
}
