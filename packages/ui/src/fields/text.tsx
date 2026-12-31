import React, { forwardRef, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Eye, EyeOff, Search, X } from 'lucide-react'
import { cx, useMergedRefs } from '../core'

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
