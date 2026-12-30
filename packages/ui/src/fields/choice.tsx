import React, { forwardRef, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cx, useMergedRefs, useStableId } from '../core'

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
 * One of 2–5 options side by side in one outlined box; a fill slides to the chosen one, which is always in view.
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
  useEffect(() => {
    const box = track.current
    if (!box || !pill || box.scrollWidth <= box.clientWidth) return
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    box.scrollTo({ left: pill.x - (box.clientWidth - pill.w) / 2, behavior: still ? 'instant' : 'smooth' })
  }, [pill])
  const onKey = (e: React.KeyboardEvent) => {
    const i = options.findIndex(o => o.value === value)
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null
    if (next === null) return
    e.preventDefault()
    const o = options[(next + options.length) % options.length]
    onChange(o.value)
    requestAnimationFrame(() => track.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true }))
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
