import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { autoUpdate, flip, offset, shift, size, useFloating } from '@floating-ui/react-dom'
import { Clock, X } from 'lucide-react'
import { Portal, cx, useInnerFloating, usePlaceAgain, usePresence, useStableId } from './core'
import { Input } from './fields'
import { ScrollArea } from './ScrollArea'

/* Times are "14:30" strings, 24 hours. People see them the way their computer shows times. */
const pad = (n: number) => String(n).padStart(2, '0')
/** "14:30" or "2:30 PM", the way this computer shows times. */
export const timeText = (time: string) => new Date(`2000-01-01T${time}:00`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
const fold = (s: string) => s.toLowerCase().replace(/[\s.\u202f]/g, '')

/** What people type for a time: "14:30", "1430", "2:30 pm", "2pm", "9". Null when it isn't one. */
export function parseTime(text: string): string | null {
  const m = fold(text).match(/^(\d{1,2})(?::?(\d{2}))?(a|p|am|pm)?$/)
  if (!m) return null
  let h = Number(m[1])
  const min = Number(m[2] ?? 0)
  if (min > 59) return null
  if (m[3]) {
    if (h < 1 || h > 12) return null
    h = (h % 12) + (m[3][0] === 'p' ? 12 : 0)
  } else if (h > 23) return null
  return `${pad(h)}:${pad(min)}`
}

const EVERY = 15
const TIMES = Array.from({ length: (24 * 60) / EVERY }, (_, i) => `${pad(Math.floor((i * EVERY) / 60))}:${pad((i * EVERY) % 60)}`)
/** The first quarter hour from now: where the list opens when nothing is chosen yet. */
const nextQuarter = () => { const d = new Date(); const m = Math.ceil((d.getHours() * 60 + d.getMinutes()) / EVERY) * EVERY % (24 * 60); return `${pad(Math.floor(m / 60))}:${pad(m % 60)}` }

/**
 * A time of day: type it ("2:30 pm", "14:30") or pick it from a list of quarter hours under the box, which
 * narrows as you type. A time is kept on picking it, on Enter, or on leaving the box; an empty box takes it away.
 * The list may sit inside a Popover.
 */
export function TimeField({ value, onChange, onPicked, label = 'Time', placeholder = 'Add a time', size: boxSize = 's', className, id, ...aria }: {
  value: string | null; onChange: (time: string | null) => void
  /** A time was chosen from the list or with Enter: the place it sits in may close. */
  onPicked?: () => void
  label?: string; placeholder?: string; size?: 's' | 'm'; className?: string; id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean
}) {
  const shown = value ? timeText(value) : ''
  const [draft, setDraft] = useState(shown)
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState(false)
  const [active, setActive] = useState(-1)
  const input = useRef<HTMLInputElement>(null)
  const listId = useStableId()
  useEffect(() => { if (!open) setDraft(shown) }, [shown, open])

  // Untouched, the list shows every time; typed into, the ones that start the same way, with what was typed first when it's a time of its own.
  const options = useMemo(() => {
    const q = typed ? fold(draft) : ''
    if (!q) return TIMES
    const exact = parseTime(draft)
    // "2" means 2 o'clock, not 20:00: the 24-hour reading needs two digits.
    const starts = TIMES.filter(t => fold(timeText(t)).startsWith(q) || (q.length > 1 && (t.startsWith(q) || t.replace(':', '').startsWith(q))))
    return exact && !starts.includes(exact) ? [exact, ...starts] : starts
  }, [draft, typed])
  useEffect(() => {
    if (!open) return
    const want = typed ? parseTime(draft) : value ?? nextQuarter()
    const i = want ? options.indexOf(want) : -1
    setActive(i >= 0 ? i : options.length ? 0 : -1)
  }, [open, options])
  useEffect(() => {
    if (active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: typed ? 'nearest' : 'center' })
  }, [active])

  const { refs, floatingStyles, isPositioned, update } = useFloating({
    placement: 'bottom-start', open, strategy: 'fixed', transform: false,
    middleware: [offset(4), flip({ padding: 8 }), shift({ padding: 8 }),
      size({ padding: 8, apply: ({ availableHeight, rects, elements }) => { Object.assign(elements.floating.style, { width: `${Math.max(rects.reference.width, 140)}px`, maxHeight: `${Math.min(240, Math.max(120, Math.floor(availableHeight)))}px` }) } })],
    whileElementsMounted: autoUpdate,
  })
  // The box itself is the list's anchor, with no wrapper of its own: inside a Field it is then drawn like every other box.
  useLayoutEffect(() => { refs.setReference(input.current?.closest('.control') ?? null) }, [refs])
  const { mounted } = usePresence(open, 140)
  usePlaceAgain(open, isPositioned, update)
  const [pop, setPop] = useState<HTMLDivElement | null>(null)
  useInnerFloating(pop)

  const keep = (time: string | null, picked = false) => {
    setOpen(false); setTyped(false)
    setDraft(time ? timeText(time) : '')
    if (time !== value) onChange(time)
    if (picked) onPicked?.()
  }
  /** What the box says now, kept, or put back as it was when it isn't a time. */
  const settle = (picked = false) => {
    if (!draft.trim()) return keep(null, picked)
    const t = parseTime(draft)
    if (t) keep(t, picked)
    else { setOpen(false); setTyped(false); setDraft(shown) }
  }

  const onKey = (e: React.KeyboardEvent) => {
    const move = (to: number) => { e.preventDefault(); if (!open) setOpen(true); else if (options.length) setActive(Math.max(0, Math.min(options.length - 1, to))) }
    switch (e.key) {
      case 'ArrowDown': return move(active + 1)
      case 'ArrowUp': return move(active - 1)
      case 'PageDown': return move(active + 8)
      case 'PageUp': return move(active - 8)
      case 'Enter':
        e.preventDefault()
        // Typed a time of its own: that one. Otherwise the one the list points at.
        if (open && options[active] && !(typed && parseTime(draft) && options[active] !== parseTime(draft))) keep(options[active], true)
        else settle(true)
        return
      case 'Escape':
        if (!open) return
        e.preventDefault(); e.stopPropagation()
        setOpen(false); setTyped(false); setDraft(shown)
        return
    }
  }

  return (
    <>
      <Input ref={input} {...aria} id={id} size={boxSize} wrapperClassName={cx('time-field', className)} role="combobox" aria-label={label} aria-expanded={open} aria-controls={open ? listId : undefined}
        aria-autocomplete="list" aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off" spellCheck={false} placeholder={placeholder} value={draft}
        leading={<Clock size={14} />}
        trailing={value && <button type="button" className="control-btn" aria-label={`Remove ${label.toLowerCase()}`} onPointerDown={e => e.preventDefault()} onClick={() => keep(null)}><X size={14} /></button>}
        onFocus={e => e.currentTarget.select()}
        onClick={() => setOpen(true)}
        onChange={e => { setDraft(e.target.value); setTyped(true); setOpen(true) }}
        onBlur={() => settle()}
        onKeyDown={onKey} />
      {mounted && (
        <Portal>
          <div ref={el => { setPop(el); refs.setFloating(el) }} className="dropdown-pop popover time-pop" data-state={open ? 'open' : 'closed'} data-side="bottom"
            data-placed={isPositioned || !open || undefined} style={floatingStyles}
            // The box keeps focus while the list is used with the mouse.
            onPointerDown={e => e.preventDefault()}>
            <ScrollArea className="dropdown-scroll" focusable={false}>
              <div id={listId} role="listbox" className="dropdown-list" aria-label={label}>
                {options.map((t, i) => (
                  <div key={t} id={`${listId}-${i}`} role="option" aria-selected={t === value} className={cx('dropdown-option', i === active && 'active')}
                    onPointerMove={() => { if (i !== active) setActive(i) }} onClick={() => keep(t, true)}>
                    <span className="dropdown-text"><span className="dropdown-label">{timeText(t)}</span></span>
                  </div>
                ))}
                {!options.length && <div className="dropdown-none">Not a time. Try 2:30 pm or 14:30</div>}
              </div>
            </ScrollArea>
          </div>
        </Portal>
      )}
    </>
  )
}
