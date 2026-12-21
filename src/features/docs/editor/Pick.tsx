import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { useOnScreen } from '../../../ui/onScreen'

export interface PickOption<T extends string> { value: T; label: string; icon?: ReactNode; hint?: string }

/**
 * A choice on a block (a callout's kind, which tasks a table shows), drawn like the editor's other menus instead of the
 * browser's own list. Opens under its button, keeps to the screen, and works from the keyboard: arrows, Enter, Escape.
 */
export function Pick<T extends string>({ value, options, onChange, label, className = '', children }: {
  value: T; options: PickOption<T>[]; onChange: (v: T) => void; label: string; className?: string
  /** What the button shows; the chosen option's icon and label when left out. */
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [at, setAt] = useState<{ top: number; left: number } | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const chosen = options.find(o => o.value === value) ?? options[0]
  useOnScreen(menu)

  useLayoutEffect(() => {
    if (!open || !button.current) return
    const b = button.current.getBoundingClientRect(), m = menu.current?.getBoundingClientRect()
    const h = m?.height ?? 0, w = m?.width ?? 200
    setAt({ top: b.bottom + 4 + h > window.innerHeight - 8 ? Math.max(8, b.top - 4 - h) : b.bottom + 4, left: Math.min(b.left, window.innerWidth - w - 8) })
  }, [open])

  useEffect(() => {
    if (!open) return
    setActive(Math.max(0, options.findIndex(o => o.value === value)))
    menu.current?.focus()
    // Inside the editor's shadow root a click reaches the document retargeted: its path says where it really was.
    const away = (e: Event) => { const path = e.composedPath(); if (!path.includes(menu.current!) && !path.includes(button.current!)) setOpen(false) }
    const close = () => setOpen(false)
    // Only when the button has moved from under it: a scroll that ended just before, or one elsewhere, changes nothing here.
    const from = button.current!.getBoundingClientRect()
    const scrolled = () => { const now = button.current?.getBoundingClientRect(); if (!now || Math.abs(now.top - from.top) + Math.abs(now.left - from.left) > 2) setOpen(false) }
    document.addEventListener('pointerdown', away, true)
    window.addEventListener('scroll', scrolled, true)
    window.addEventListener('resize', close)
    return () => { document.removeEventListener('pointerdown', away, true); window.removeEventListener('scroll', scrolled, true); window.removeEventListener('resize', close) }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (v: T) => { setOpen(false); if (v !== value) onChange(v); button.current?.focus() }
  const onKey = (e: React.KeyboardEvent) => {
    e.stopPropagation()
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); button.current?.focus() }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setActive(i => (i + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length) }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); setActive(e.key === 'Home' ? 0 : options.length - 1) }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(options[active].value) }
    else if (e.key === 'Tab') setOpen(false)
  }

  return (
    <span className={`ed-pick ${className}`} contentEditable={false} onMouseDown={e => e.stopPropagation()}>
      <button ref={button} type="button" className="ed-pick-btn" aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${chosen?.label ?? ''}`}
        onMouseDown={e => e.preventDefault()} onClick={() => setOpen(o => !o)}
        onKeyDown={e => { if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); setOpen(true) } }}>
        {children ?? <>{chosen?.icon}<span>{chosen?.label}</span></>}
        <ChevronDown size={13} className="ed-pick-chevron" aria-hidden />
      </button>
      {open && (
        <div ref={menu} className="ed-pop ed-pick-menu" role="listbox" aria-label={label} tabIndex={-1} onKeyDown={onKey}
          aria-activedescendant={`ed-pick-${options[active]?.value}`}
          style={{ position: 'fixed', top: at?.top ?? -9999, left: at?.left ?? -9999 }}>
          {options.map((o, i) => (
            <div key={o.value} id={`ed-pick-${o.value}`} role="option" aria-selected={o.value === value} data-active={i === active || undefined}
              className="ed-pick-item" onMouseEnter={() => setActive(i)} onMouseDown={e => e.preventDefault()} onClick={() => choose(o.value)}>
              {o.icon && <span className="ed-pick-icon">{o.icon}</span>}
              <span className="ed-pick-text"><span>{o.label}</span>{o.hint && <small>{o.hint}</small>}</span>
              {o.value === value && <Check size={14} className="ed-pick-check" aria-hidden />}
            </div>
          ))}
        </div>
      )}
    </span>
  )
}
