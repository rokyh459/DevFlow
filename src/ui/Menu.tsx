import React, { useEffect, useRef, useState, type ReactNode } from 'react'
import { autoUpdate, flip, offset, shift, size, useFloating, type Placement } from '@floating-ui/react-dom'
import { Check } from 'lucide-react'
import { Portal, cx, useOutsidePress, usePlaceAgain, usePresence } from './core'

export type MenuHeading = { heading: string }
export interface MenuItem<T = string> { value: T; label: ReactNode; icon?: ReactNode; checked?: boolean; danger?: boolean; disabled?: boolean; hint?: ReactNode }

/**
 * A menu of actions anchored to a trigger (the ARIA menu button pattern).
 * Opens with click, Enter, Space or ↓ (↑ starts at the end); ↓ ↑ Home End move, typing jumps to an item,
 * Escape or Tab closes and focus returns to the trigger.
 */
export function Menu<T>({ trigger, items, onPick, label, placement = 'bottom-start' }: {
  trigger: (props: {
    onClick: (e: React.MouseEvent) => void
    onKeyDown: (e: React.KeyboardEvent) => void
    ref: (el: HTMLElement | null) => void
    'aria-expanded': boolean
    'aria-haspopup': 'menu'
  }) => ReactNode
  items: (MenuItem<T> | MenuHeading | 'divider')[]
  onPick: (value: T) => void
  label: string
  placement?: Placement
}) {
  const [open, setOpen] = useState<false | 'first' | 'last'>(false)
  // Opened with the mouse: the focused item is only highlighted, without the keyboard ring, until a key is used.
  const [byPointer, setByPointer] = useState(false)
  const triggerEl = useRef<HTMLElement | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const { refs, floatingStyles, placement: final, isPositioned, update } = useFloating({
    placement, open: !!open, strategy: 'fixed', transform: false,  // left/top, so the open animation's scale can't move it
    middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 }),
      // Never taller than the room on its side: the list inside scrolls instead of running off the window.
      size({ padding: 8, apply: ({ availableHeight, elements }) => { elements.floating.style.setProperty('--menu-room', `${Math.max(120, Math.floor(availableHeight))}px`) } })],
    whileElementsMounted: autoUpdate,
  })
  const { mounted, state } = usePresence(!!open, 140)
  usePlaceAgain(!!open, isPositioned, update)
  const close = (focus = true) => { setOpen(false); if (focus) triggerEl.current?.focus({ preventScroll: true }) }
  useOutsidePress(!!open, [triggerEl, menuRef], () => close(false))

  const buttons = () => [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not([aria-disabled="true"])') ?? [])]
  useEffect(() => {
    if (!open || state !== 'open' || !isPositioned) return
    const list = buttons()
    const checked = list.find(b => b.getAttribute('aria-checked') === 'true')
    ;(open === 'last' ? list[list.length - 1] : checked ?? list[0])?.focus({ preventScroll: true })
  }, [open, state, isPositioned])

  const typed = useRef({ text: '', at: 0 })
  const onKey = (e: React.KeyboardEvent) => {
    // Only a key that moves or picks turns the keyboard ring on: not a lone modifier or a screenshot shortcut.
    if (!['Shift', 'Control', 'Alt', 'Meta', 'OS', 'Super', 'PrintScreen', 'CapsLock'].includes(e.key) && !e.metaKey) setByPointer(false)
    const list = buttons()
    const i = list.indexOf(document.activeElement as HTMLButtonElement)
    const go = (n: number) => { e.preventDefault(); list[(n + list.length) % list.length]?.focus() }
    if (e.key === 'ArrowDown') go(i + 1)
    else if (e.key === 'ArrowUp') go(i - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(list.length - 1)
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() }
    else if (e.key === 'Tab') { e.preventDefault(); close() }
    else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
      const t = typed.current
      t.text = Date.now() - t.at < 700 ? t.text + e.key.toLowerCase() : e.key.toLowerCase()
      t.at = Date.now()
      list.find(b => b.textContent?.trim().toLowerCase().startsWith(t.text))?.focus()
    }
  }

  const hasChecks = items.some(i => i !== 'divider' && !('heading' in i) && i.checked !== undefined)
  return (
    <>
      {trigger({
        ref: el => { triggerEl.current = el; refs.setReference(el) },
        onClick: e => { e.stopPropagation(); if (open) return close(false); setByPointer(e.detail > 0); setOpen('first') },
        onKeyDown: e => {
          if (open) return
          if (e.key === 'ArrowDown') { e.preventDefault(); setByPointer(false); setOpen('first') }
          if (e.key === 'ArrowUp') { e.preventDefault(); setByPointer(false); setOpen('last') }
        },
        'aria-expanded': !!open,
        'aria-haspopup': 'menu',
      })}
      {mounted && (
        <Portal>
          <div ref={el => { menuRef.current = el; refs.setFloating(el) }} className="menu popover" role="menu" aria-label={label}
            data-state={open ? 'open' : 'closed'} data-side={final.split('-')[0]} data-align={final.split('-')[1]} data-pointer={byPointer || undefined} data-placed={isPositioned || !open || undefined} style={floatingStyles} onKeyDown={onKey}>
            <div className="menu-scroll" role="presentation">
            {items.map((item, i) => item === 'divider' ? <div key={i} role="separator" className="menu-sep" /> : 'heading' in item ? <div key={i} role="presentation" className="menu-heading">{item.heading}</div> : (
              <button key={i} type="button" tabIndex={-1}
                role={item.checked !== undefined ? 'menuitemradio' : 'menuitem'} aria-checked={item.checked !== undefined ? item.checked : undefined}
                aria-disabled={item.disabled || undefined}
                className={cx('menu-item', item.danger && 'danger')}
                onClick={() => { if (item.disabled) return; close(); onPick(item.value) }}>
                {item.icon && <span className="menu-icon" aria-hidden="true">{item.icon}</span>}
                <span className="menu-label">{item.label}</span>
                {item.hint && <span className="menu-hint">{item.hint}</span>}
                {hasChecks && <span className="menu-tick" aria-hidden="true">{item.checked && <Check size={14} />}</span>}
              </button>
            ))}
            </div>
          </div>
        </Portal>
      )}
    </>
  )
}
