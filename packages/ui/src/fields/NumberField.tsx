import { forwardRef, useEffect, useRef, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { cx } from '../core'
import { type InputProps, Input } from './text'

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
