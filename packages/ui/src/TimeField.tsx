import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { autoUpdate, flip, offset, shift, useFloating } from '@floating-ui/react-dom'
import { Clock, X } from 'lucide-react'
import { Portal, cx, useInnerFloating, usePlaceAgain, usePresence, useStableId } from './core'
import { Input } from './fields'
import { Wheel } from './Wheel'
import './calendar.css'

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

const clock = (minutes: number) => `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`
const minutesNow = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes() }
/** The first quarter hour from now: where the wheels stand when nothing is chosen yet. */
const nextQuarter = () => clock(Math.ceil(minutesNow() / 15) * 15)

const MINUTES = Array.from({ length: 60 }, (_, i) => pad(i))
const HOURS = Array.from({ length: 24 }, (_, i) => pad(i))
const HOURS_12 = Array.from({ length: 12 }, (_, i) => pad(i || 12))
/** What this computer calls the two halves of the day ("AM", "PM"); null where it counts to 24. */
function dayHalves(): string[] | null {
  const f = new Intl.DateTimeFormat(undefined, { hour: 'numeric' })
  if (!f.resolvedOptions().hour12) return null
  return [9, 21].map((h, i) => f.formatToParts(new Date(2000, 0, 1, h)).find(p => p.type === 'dayPeriod')?.value ?? ['AM', 'PM'][i])
}

/**
 * A time of day: type it ("2:30 pm", "14:30"), or turn the hour and the minute on the two wheels under the box
 * (with AM and PM beside them where the computer counts to 12). The box shows the time as the wheels turn; it is
 * kept on Enter or on leaving, and Escape puts back what was there. ↓ in the box goes to the wheels.
 * The wheels may sit inside a Popover.
 */
export function TimeField({ value, onChange, onPicked, label = 'Time', placeholder = 'Add a time', size: boxSize = 's', required, className, id, ...aria }: {
  value: string | null; onChange: (time: string | null) => void
  /** A time was chosen with Enter or Now: the place it sits in may close. */
  onPicked?: () => void
  label?: string; placeholder?: string; size?: 's' | 'm'
  /** There is always a time: it can't be cleared. */
  required?: boolean
  className?: string; id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<string | null>(null) // what is being typed
  const [turned, setTurned] = useState<string | null>(null) // what the wheels were turned to
  const [start, setStart] = useState(nextQuarter)
  const input = useRef<HTMLInputElement>(null)
  const columns = useRef<(HTMLDivElement | null)[]>([])
  const panelId = useStableId()
  const halves = useMemo(dayHalves, [])

  const typedTime = draft === null ? null : parseTime(draft)
  const chosen = draft === null ? turned ?? value : typedTime
  const time = chosen ?? value ?? start // what the wheels show
  const hour = Number(time.slice(0, 2)), minute = Number(time.slice(3))

  const { refs, floatingStyles, placement, isPositioned, update } = useFloating({
    placement: 'bottom-start', open, strategy: 'fixed', transform: false,
    // The wheels can't get shorter: without room on either side they move over the box.
    middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8, crossAxis: true })],
    whileElementsMounted: autoUpdate,
  })
  // The box itself is the panel's anchor, with no wrapper of its own: inside a Field it is then drawn like every other box.
  useLayoutEffect(() => { refs.setReference(input.current?.closest('.control') ?? null) }, [refs])
  const { mounted, state } = usePresence(open, 140)
  usePlaceAgain(open, isPositioned, update)
  const [pop, setPop] = useState<HTMLDivElement | null>(null)
  useInnerFloating(pop)

  const show = () => { if (!open) { setStart(nextQuarter()); setOpen(true) } }
  const drop = () => { setOpen(false); setDraft(null); setTurned(null) }
  const keep = (next: string | null, picked = false) => {
    drop()
    if (next !== value && (next || !required)) onChange(next)
    if (picked) onPicked?.()
  }
  /** What was typed or turned to, kept. What isn't a time leaves things as they were. */
  const settle = (picked = false) => {
    if (draft !== null) return !draft.trim() ? keep(null, picked) : typedTime ? keep(typedTime, picked) : drop()
    keep(turned ?? value, picked)
  }
  const turn = (h: number, m: number) => { setDraft(null); setTurned(clock(h * 60 + m)) }
  const leave = (e: React.FocusEvent) => {
    const to = e.relatedTarget as Node | null
    if (to && (to === input.current || pop?.contains(to))) return
    if (open || draft !== null) settle()
  }
  const toColumn = (i: number) => columns.current[i]?.focus({ preventScroll: true })
  const back = () => input.current?.focus({ preventScroll: true })

  const onBoxKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (open) toColumn(0)
      else show()
    } else if (e.key === 'Enter') { e.preventDefault(); settle(true) }
    else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); drop() }
  }
  const onPanelKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); back(); drop() }
    else if (e.key === 'Enter' && (e.target as HTMLElement).role === 'spinbutton') { e.preventDefault(); back(); keep(time, true) }
  }
  const column = (i: number) => ({ ref: (el: HTMLDivElement | null) => { columns.current[i] = el }, onSide: (by: -1 | 1) => toColumn(i + by) })

  return (
    <>
      <Input ref={input} {...aria} id={id} size={boxSize} wrapperClassName={cx('time-field', className)} role="combobox" aria-label={label} aria-expanded={open} aria-haspopup="dialog" aria-controls={open ? panelId : undefined}
        autoComplete="off" spellCheck={false} placeholder={placeholder} value={draft ?? (chosen ? timeText(chosen) : '')}
        leading={<Clock size={14} />}
        trailing={value && !required && <button type="button" className="control-btn" aria-label={`Remove ${label.toLowerCase()}`} onPointerDown={e => e.preventDefault()} onClick={() => keep(null)}><X size={14} /></button>}
        onFocus={e => e.currentTarget.select()}
        onClick={show}
        onChange={e => { setDraft(e.target.value); setTurned(null); show() }}
        onBlur={leave}
        onKeyDown={onBoxKey} />
      {mounted && (
        <Portal>
          <div ref={el => { setPop(el); refs.setFloating(el) }} id={panelId} role="dialog" aria-label={`Choose: ${label}`} className="popover time-pop" data-state={open ? 'open' : 'closed'}
            data-side={placement.split('-')[0]} data-align="start" data-placed={isPositioned || !open || undefined} data-unset={chosen ? undefined : ''} style={floatingStyles}
            // The box keeps focus while the wheels are used with the mouse.
            onMouseDown={e => e.preventDefault()} onBlur={leave} onKeyDown={onPanelKey}>
            <div className="time-wheels">
              <div><span className="time-head" aria-hidden="true">Hour</span>
                {halves
                  ? <Wheel {...column(0)} label="Hour" values={HOURS_12} index={hour % 12} onChange={h => turn(h + (hour < 12 ? 0 : 12), minute)} />
                  : <Wheel {...column(0)} label="Hour" values={HOURS} index={hour} onChange={h => turn(h, minute)} />}
              </div>
              <div><span className="time-head" aria-hidden="true">Minute</span>
                <Wheel {...column(1)} label="Minute" values={MINUTES} index={minute} onChange={m => turn(hour, m)} />
              </div>
              {halves && <div><span className="time-head" aria-hidden="true" />
                <Wheel {...column(2)} label={halves.join(' or ')} values={halves} loop={false} index={hour < 12 ? 0 : 1} onChange={half => turn((hour % 12) + half * 12, minute)} />
              </div>}
            </div>
            <div className="time-foot">
              <button type="button" onClick={() => { back(); keep(clock(minutesNow()), true) }}>Now</button>
              {!required && <button type="button" className="time-clear" onClick={() => { back(); keep(null) }}>Clear</button>}
            </div>
          </div>
        </Portal>
      )}
    </>
  )
}
