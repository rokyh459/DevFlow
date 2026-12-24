import React, { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { autoUpdate, flip, offset, shift, size, useFloating, type Placement } from '@floating-ui/react-dom'
import { Check, ChevronLeft, ChevronRight } from 'lucide-react'
import { Portal, cx, useOutsidePress, usePlaceAgain, usePresence } from './core'

export type MenuHeading = { heading: string }
export interface MenuItem<T = string> { value: T; label: ReactNode; icon?: ReactNode; checked?: boolean; danger?: boolean; disabled?: boolean; hint?: ReactNode; /** More to choose from: they take the menu's place, with a way back. */ items?: MenuEntry<T>[] }
export type MenuEntry<T = string> = MenuItem<T> | MenuHeading | 'divider'

/**
 * A menu of actions anchored to a trigger (the ARIA menu button pattern).
 * Opens with click, Enter, Space or ↓ (↑ starts at the end); ↓ ↑ Home End move, typing jumps to an item,
 * Escape or Tab closes and focus returns to the trigger. An item with `items` opens them in place (also with →; ← or
 * Escape goes back), which works the same on a phone.
 */
export function Menu<T>({ trigger, items: all, onPick, label, placement = 'bottom-start' }: {
  trigger: (props: {
    onClick: (e: React.MouseEvent) => void
    onKeyDown: (e: React.KeyboardEvent) => void
    ref: (el: HTMLElement | null) => void
    'aria-expanded': boolean
    'aria-haspopup': 'menu'
  }) => ReactNode
  items: MenuEntry<T>[]
  onPick: (value: T) => void
  label: string
  placement?: Placement
}) {
  const own = useId()
  const [open, setOpen] = useState<false | 'first' | 'last'>(false)
  // Opened with the mouse: the focused item is only highlighted, without the keyboard ring, until a key is used.
  const [byPointer, setByPointer] = useState(false)
  /** The item whose own choices are shown now, by its place. */
  const [inside, setInside] = useState<number | null>(null), left = useRef<number | null>(null)
  const parent = inside === null ? null : all[inside] as MenuItem<T>
  const items = parent?.items ?? all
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
  const enter = (n: number | null) => { left.current = n === null ? inside : null; setInside(n) }
  // Its choices stay while it fades out; the next time it starts from the top.
  useEffect(() => { if (!mounted) { setInside(null); left.current = null } }, [mounted])
  const start = (at: 'first' | 'last', pointer: boolean) => { setInside(null); left.current = null; setByPointer(pointer); setOpen(at) }
  const close = (focus = true) => { setOpen(false); if (focus) triggerEl.current?.focus({ preventScroll: true }) }
  useOutsidePress(!!open, [triggerEl, menuRef], () => close(false))
  // Focus can leave without a press (its button is hidden when the window gets narrow): Escape still closes it, and so does another page.
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => {
      const at = document.activeElement
      if (e.key !== 'Escape' || menuRef.current?.contains(at) || triggerEl.current?.contains(at)) return
      e.preventDefault(); e.stopPropagation(); setOpen(false)
    }
    const away = () => setOpen(false)
    document.addEventListener('keydown', key, true); window.addEventListener('hashchange', away)
    return () => { document.removeEventListener('keydown', key, true); window.removeEventListener('hashchange', away) }
  }, [open])

  const buttons = () => [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not([aria-disabled="true"])') ?? [])]
  useEffect(() => {
    if (!open || state !== 'open' || !isPositioned) return
    const list = buttons()
    if (left.current !== null) { const back = menuRef.current?.querySelector<HTMLButtonElement>(`[data-n="${left.current}"]`); left.current = null; back?.focus({ preventScroll: true }); return }
    if (parent) { list[1]?.focus({ preventScroll: true }); return }
    const checked = list.find(b => b.getAttribute('aria-checked') === 'true')
    ;(open === 'last' ? list[list.length - 1] : checked ?? list[0])?.focus({ preventScroll: true })
  }, [open, state, isPositioned, inside])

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
    else if (parent && (e.key === 'Escape' || e.key === 'ArrowLeft')) { e.preventDefault(); e.stopPropagation(); enter(null) }
    else if (e.key === 'ArrowRight' && list[i]?.getAttribute('aria-haspopup')) { e.preventDefault(); list[i].click() }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() }
    else if (e.key === 'Tab') { e.preventDefault(); close() }
    else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
      const t = typed.current
      t.text = Date.now() - t.at < 700 ? t.text + e.key.toLowerCase() : e.key.toLowerCase()
      t.at = Date.now()
      list.find(b => b.textContent?.trim().toLowerCase().startsWith(t.text))?.focus()
    }
  }

  /** The heading it stands under: “Word” can be in a menu twice. */
  const under = (i: number) => { for (; i >= 0; i--) { const x = items[i]; if (x !== 'divider' && 'heading' in x) return `${own}-${i}` } }
  const hasChecks = items.some(i => i !== 'divider' && !('heading' in i) && i.checked !== undefined)
  return (
    <>
      {trigger({
        ref: el => { triggerEl.current = el; refs.setReference(el) },
        onClick: e => { e.stopPropagation(); if (open) return close(false); start('first', e.detail > 0) },
        onKeyDown: e => {
          if (open) return
          if (e.key === 'ArrowDown') { e.preventDefault(); start('first', false) }
          if (e.key === 'ArrowUp') { e.preventDefault(); start('last', false) }
        },
        'aria-expanded': !!open,
        'aria-haspopup': 'menu',
      })}
      {mounted && (
        <Portal>
          <div ref={el => { menuRef.current = el; refs.setFloating(el) }} className="menu popover" role="menu" aria-label={label}
            data-state={open ? 'open' : 'closed'} data-side={final.split('-')[0]} data-align={final.split('-')[1]} data-pointer={byPointer || undefined} data-placed={isPositioned || !open || undefined} style={floatingStyles} onKeyDown={onKey}>
            <div className="menu-scroll" role="presentation">
            {parent && <><button type="button" tabIndex={-1} role="menuitem" className="menu-item menu-back" onClick={() => enter(null)}><span className="menu-icon" aria-hidden="true"><ChevronLeft size={14} /></span><span className="menu-label">{parent.label}</span></button><div role="separator" className="menu-sep" /></>}
            {items.map((item, i) => item === 'divider' ? <div key={i} role="separator" className="menu-sep" /> : 'heading' in item ? <div key={i} id={`${own}-${i}`} role="presentation" className="menu-heading">{item.heading}</div> : (
              <button key={`${inside}:${i}`} type="button" tabIndex={-1} data-n={i} aria-haspopup={item.items ? 'menu' : undefined} aria-describedby={under(i)}
                role={item.checked !== undefined ? 'menuitemradio' : 'menuitem'} aria-checked={item.checked !== undefined ? item.checked : undefined}
                aria-disabled={item.disabled || undefined}
                className={cx('menu-item', item.danger && 'danger')}
                onClick={() => { if (item.disabled) return; if (item.items) return enter(i); close(); onPick(item.value) }}>
                {item.icon && <span className="menu-icon" aria-hidden="true">{item.icon}</span>}
                <span className="menu-label">{item.label}</span>
                {item.hint && <span className="menu-hint">{item.hint}</span>}
                {item.items && <span className="menu-more" aria-hidden="true"><ChevronRight size={14} /></span>}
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
