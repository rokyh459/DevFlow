import React, { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { cx } from './core'
import { Popover } from './Popover'
import { TimeField, timeText } from './TimeField'
import './calendar.css'

/* Dates are "2026-12-20" strings. Math runs at noon UTC, so no time zone or clock change can move a day. */
const at = (iso: string) => new Date(`${iso}T12:00:00Z`)
const iso = (d: Date) => d.toISOString().slice(0, 10)
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const plusDays = (s: string, n: number) => { const d = at(s); d.setUTCDate(d.getUTCDate() + n); return iso(d) }
/** The same day n months on, or that month's last day. */
const plusMonths = (s: string, n: number) => {
  const d = at(s), day = d.getUTCDate()
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n)
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
  d.setUTCDate(Math.min(day, last))
  return iso(d)
}
const text = (s: string, o: Intl.DateTimeFormatOptions) => at(s).toLocaleDateString(undefined, { timeZone: 'UTC', ...o })
/** 0 = Sunday … 6, from the person's locale. */
const weekStart = () => {
  try { const l = new Intl.Locale(navigator.language) as any; return ((l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 7) % 7 } catch { return 0 }
}

/**
 * A month of days. Arrow keys move by day and week, Page Up/Down by month (with Shift by year), Home/End within the
 * week; scrolling turns the months. The title opens the year's months, for dates further away. With `range`, the days between its ends are shaded.
 */
export function Calendar({ value, range, onPick, min, max, label }: {
  value?: string | null; range?: [from: string, to: string]; onPick: (date: string) => void; min?: string; max?: string; label: string
}) {
  const now = today()
  const start = value || range?.[1] || range?.[0] || now
  const [focus, setFocusState] = useState(start)
  const [dir, setDir] = useState(0) // which way the last change went, for the slide
  const [months, setMonths] = useState(false)
  const grid = useRef<HTMLDivElement>(null)
  const byKey = useRef(false)
  const root = useRef<HTMLDivElement>(null)
  const current = useRef(start)
  const setFocus = (to: string) => {
    setDir(Math.sign(to.slice(0, 7).localeCompare(current.current.slice(0, 7))))
    // The days are redrawn for another month: keep the keyboard in them.
    if (grid.current?.contains(document.activeElement)) byKey.current = true
    current.current = to
    setFocusState(to)
  }
  useLayoutEffect(() => {
    if (!byKey.current) return
    byKey.current = false
    grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus()
  }, [focus, months])

  const first = `${focus.slice(0, 8)}01`
  const from = plusDays(first, -((at(first).getUTCDay() - weekStart() + 7) % 7))
  const days = Array.from({ length: 42 }, (_, i) => plusDays(from, i))
  const off = (d: string) => !!((min && d < min) || (max && d > max))
  const move = (to: string) => { byKey.current = true; setFocus(to) }
  const onKeyDown = (e: React.KeyboardEvent) => {
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl' ? -1 : 1
    const row = days.indexOf(focus) % 7
    const to = months
      ? { ArrowLeft: plusMonths(focus, -rtl), ArrowRight: plusMonths(focus, rtl), ArrowUp: plusMonths(focus, -3), ArrowDown: plusMonths(focus, 3), PageUp: plusMonths(focus, -12), PageDown: plusMonths(focus, 12) }[e.key]
      : { ArrowLeft: plusDays(focus, -rtl), ArrowRight: plusDays(focus, rtl), ArrowUp: plusDays(focus, -7), ArrowDown: plusDays(focus, 7), Home: plusDays(focus, -row), End: plusDays(focus, 6 - row),
        PageUp: plusMonths(focus, e.shiftKey ? -12 : -1), PageDown: plusMonths(focus, e.shiftKey ? 12 : 1) }[e.key]
    if (to) { e.preventDefault(); move(to) }
  }
  const step = months ? 12 : 1
  // Scrolling turns the pages: one per notch of a wheel, and a steady pace on a trackpad.
  const turn = useRef(step)
  turn.current = step
  useEffect(() => {
    const el = root.current!
    let moved = 0, last = 0, turned = 0
    const onWheel = (e: WheelEvent) => {
      const panel = el.closest('.popover')
      // In a window too short for the whole calendar, scrolling shows the rest of it.
      if (e.ctrlKey || (panel && panel.scrollHeight > panel.clientHeight + 1)) return
      e.preventDefault() // not the page behind
      const t = performance.now()
      const by = (Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * (e.deltaMode ? 40 : 1)
      if (t - last > 200 || Math.sign(by) !== Math.sign(moved)) moved = 0
      last = t
      moved += by
      if (Math.abs(moved) < 40 || t - turned < 140) return
      setFocus(plusMonths(current.current, Math.sign(moved) * turn.current))
      moved = 0; turned = t
    }
    el.addEventListener('wheel', onWheel, { passive: false }) // React's own is passive
    return () => el.removeEventListener('wheel', onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const unit = months ? 'year' : 'month'

  return (
    <div ref={root} className="cal" data-dir={dir} role="group" aria-label={label}>
      <div className="cal-head">
        <button type="button" className="cal-title" aria-expanded={months} aria-label={`${text(focus, { month: 'long', year: 'numeric' })}. Choose a month`} onClick={() => setMonths(m => !m)}>
          <span aria-live="polite">{text(focus, months ? { year: 'numeric' } : { month: 'long', year: 'numeric' })}</span><ChevronDown size={13} aria-hidden="true" />
        </button>
        <button type="button" className="cal-nav" aria-label={`Previous ${unit}`} onClick={() => setFocus(plusMonths(focus, -step))}><ChevronLeft size={16} /></button>
        <button type="button" className="cal-nav" aria-label={`Next ${unit}`} onClick={() => setFocus(plusMonths(focus, step))}><ChevronRight size={16} /></button>
      </div>
      {months ? (
        <div key={focus.slice(0, 4)} className="cal-months" ref={grid} onKeyDown={onKeyDown}>
          {Array.from({ length: 12 }, (_, i) => `${focus.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`).map(m => (
            <button key={m} type="button" tabIndex={focus.startsWith(m) ? 0 : -1} data-now={now.startsWith(m) || undefined} aria-pressed={!!value?.startsWith(m)}
              onClick={() => { byKey.current = true; setFocus(plusMonths(focus, Number(m.slice(5)) - Number(focus.slice(5, 7)))); setMonths(false) }}>{text(`${m}-01`, { month: 'short' })}</button>
          ))}
        </div>
      ) : (
        <div key={first} className="cal-grid" role="grid" aria-label={text(focus, { month: 'long', year: 'numeric' })} ref={grid} onKeyDown={onKeyDown}>
          <div role="row" className="cal-week">{days.slice(0, 7).map(d => <span key={d} role="columnheader" aria-label={text(d, { weekday: 'long' })}>{text(d, { weekday: 'narrow' })}</span>)}</div>
          {Array.from({ length: 6 }, (_, w) => (
            <div key={w} role="row" className="cal-week">{days.slice(w * 7, w * 7 + 7).map(d => {
              const chosen = d === value || d === range?.[0] || d === range?.[1]
              return (
                <div key={d} role="gridcell" aria-selected={chosen} data-between={(range?.[0] && range[1] && d >= range[0] && d <= range[1]) || undefined} data-end={d === range?.[0] ? 'from' : d === range?.[1] ? 'to' : undefined}>
                  <button type="button" className="cal-day" tabIndex={d === focus ? 0 : -1} data-autofocus={d === focus || undefined} disabled={off(d)} data-date={d}
                    data-outside={d.slice(0, 7) !== focus.slice(0, 7) || undefined} data-chosen={chosen || undefined} aria-current={d === now ? 'date' : undefined}
                    aria-label={text(d, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} onClick={() => { setFocus(d); onPick(d) }}>{Number(d.slice(8))}</button>
                </div>
              )
            })}</div>
          ))}
        </div>
      )}
    </div>
  )
}

const SOON: [string, number][] = [['Today', 0], ['Tomorrow', 1], ['Next week', 7]]

/** A date: a control that opens the calendar, with the days people pick most on top. Looks like a Select next to one.
 *  Given `onTimeChange`, it also takes a time of day: the panel then stays open after a day is picked, so a time can follow. */
export function DateField({ value, onChange, time = null, onTimeChange, label, name, placeholder = 'Pick a date', format, icon, variant = 'field', size = 'm', className, min, max, id, disabled, required, ...aria }: {
  value: string | null; onChange: (date: string | null) => void
  /** HH:MM, with `onTimeChange`. */
  time?: string | null
  /** A time was set or taken away. It comes with its day, today when none was picked yet, so both can be saved at once. */
  onTimeChange?: (time: string | null, date: string) => void
  /** For screen readers, when there is no visible label. */
  label?: string
  /** What an empty one is called ("Due"), in place of the placeholder. */
  name?: string
  placeholder?: string; format?: (date: string, time: string | null) => string; icon?: ReactNode; variant?: 'field' | 'ghost'; size?: 's' | 'm'; className?: string
  min?: string; max?: string; id?: string; disabled?: boolean; required?: boolean; 'aria-describedby'?: string; 'aria-invalid'?: boolean
}) {
  const timed = onTimeChange ? time : null
  const shown = value ? (format ?? ((d, t) => text(d, { month: 'short', day: 'numeric', year: 'numeric' }) + (t ? `, ${timeText(t)}` : '')))(value, timed) : null
  const now = today()
  return (
    <Popover label={label ?? 'Choose a date'} placement="bottom-start" whole className="cal-pop" trigger={t => (
      <button {...t} {...aria} type="button" id={id} disabled={disabled} className={cx('dropdown-trigger', `dropdown-${variant}`, size === 's' && 'small', className)}
        aria-label={label && `${label}: ${shown ?? 'none'}`} data-placeholder={shown || name ? undefined : 'true'} data-empty={shown ? undefined : ''}>
        <span className="dropdown-lead" aria-hidden="true">{icon ?? <CalendarDays size={size === 's' ? 13 : 14} />}</span>
        <span className="dropdown-value">{shown ?? name ?? placeholder}</span>
        <ChevronDown size={14} className="dropdown-chevron" aria-hidden="true" />
      </button>
    )}>
      {close => {
        const pick = (d: string | null) => { onChange(d); if (!onTimeChange || !d) close() }
        return <>
          <div className="cal-soon">
            {SOON.map(([name, n]) => { const d = plusDays(now, n); return <button key={name} type="button" aria-pressed={d === value} disabled={!!((min && d < min) || (max && d > max))} onClick={() => pick(d)}>{name}</button> })}
          </div>
          <Calendar label={label ?? 'Date'} value={value} onPick={pick} min={min} max={max} />
          {onTimeChange && <div className="cal-time"><TimeField value={time} onChange={t => onTimeChange(t, value ?? now)} onPicked={close} /></div>}
          {value && !required && <button type="button" className="cal-clear" onClick={() => pick(null)}>Remove date</button>}
        </>
      }}
    </Popover>
  )
}

/** Two ends of a range on one calendar: the first click starts it, the second ends it. Either end may be left open. */
export function RangeCalendar({ value: [from, to], onChange, label }: { value: [from: string, to: string]; onChange: (range: [string, string]) => void; label: string }) {
  return <Calendar label={label} range={[from, to]} onPick={d => onChange(!from || to ? [d, ''] : d < from ? [d, from] : [from, d])} />
}
