import React, { useEffect, useRef, useState } from 'react'
import { Check, Circle, Milestone as MilestoneIcon } from 'lucide-react'
import { todayIso, useNow } from '../data/format'
import { Ghost, ScrollArea } from '@devflow/ui'
import { lanes, noon, onDay, time, whenText, type Entry } from './time'
import '../google/google.css'

/* The month and the week as the calendar draws them, for Google Calendar and for the daily routine. */

export const TASK_MIME = 'application/x-devflow-task'
/** "9:30am", "2pm": a day in the month has little room. */
const shortTime = (d: Date) => time(d).replace(/^(\d+):00(?=\s?[ap])/i, '$1').replace(/\s?([AP])M$/i, (_, x) => `${x.toLowerCase()}m`)
export const color = (e: Entry) => ({ '--cal': e.color }) as React.CSSProperties
/** What a DevFlow item is, in words: for hover and screen readers. */
export const devflowWords = (e: Entry) => e.devflow && `${e.devflow.kind === 'task' ? 'Task' : 'Milestone'}${e.devflow.key ? ` ${e.devflow.key}` : ''} “${e.title}”${e.devflow.project ? ` in ${e.devflow.project}` : ''}, ${e.devflow.kind === 'task' ? 'due' : 'target'}${e.devflow.late ? ', late' : ''}`
/** The sign of a DevFlow item: a task's circle, a milestone's post. */
export const DevflowMark = ({ e }: { e: Entry }) => <span className="g-df-mark" aria-hidden="true">{e.devflow!.kind === 'task' ? <Circle size={11} strokeWidth={2.4} /> : <MilestoneIcon size={12} />}</span>
/** What a thing is, before its name: done, or a task still to do. */
const Sign = ({ e }: { e: Entry }) => e.done ? <Check size={12} strokeWidth={3} aria-hidden="true" /> : e.task ? <Circle className="g-task" size={11} strokeWidth={2.4} aria-hidden="true" /> : null
/** How far from the left what is on top starts, so the name of the routine behind it still shows. */
const OVER = 0.38
/** A day's blocks with their place across: what is there every day lies behind at its full width, the rest is on top of it. */
function placed(list: Entry[], day: string) {
  const behind = lanes(list.filter(e => e.quiet), day), top = lanes(list.filter(e => !e.quiet), day)
  return [...behind.map(b => ({ ...b, inset: 0 })), ...top.map(b => ({ ...b, inset: behind.some(q => q.top < b.top + b.height && b.top < q.top + q.height) ? OVER : 0 }))]
}
type Pick = (e: Entry, day: string) => void
function Chip({ e, day, onPick }: { e: Entry; day: string; onPick: Pick }) {
  const long = e.allDay || e.from !== e.to
  if (e.devflow) return (
    <button type="button" className="g-chip g-df" data-late={e.devflow.late || undefined} data-kind={e.devflow.kind} onClick={() => onPick(e, day)} title={devflowWords(e)} aria-label={devflowWords(e)}>
      <DevflowMark e={e} /><span className="g-chip-title">{e.title}</span>
    </button>
  )
  return (
    <button type="button" className="g-chip" data-long={long || undefined} data-quiet={e.quiet || undefined} data-task={e.task || undefined} data-declined={e.declined || undefined} data-done={e.done || undefined} style={color(e)} onClick={() => onPick(e, day)} aria-label={`${e.title}, ${whenText(e)}${e.done ? ', done' : ''}`}>
      <Sign e={e} />{(!long || (!e.allDay && e.from === day)) && <span className="g-chip-time">{shortTime(e.start)}</span>}<span className="g-chip-title">{e.title}</span>
    </button>
  )
}

const ROOM = 4
/** The weeks of a month. `onAdd`: a click on a day's free room; `onPick`: on what is on it. */
export function Month({ waiting = false, days, month, list, narrow, today = todayIso(), onAdd, onOpen, onPick }: { waiting?: boolean; days: string[]; month: string; list: Entry[]; narrow: boolean; today?: string; onAdd: (day: string) => void; onOpen: (day: string) => void; onPick: Pick }) {
  return (
    <div className="g-month" style={{ '--weeks': days.length / 7 } as React.CSSProperties}>
      {days.slice(0, 7).map(d => <div key={d} className="g-weekday" aria-hidden="true">{noon(d).toLocaleDateString(undefined, { weekday: narrow ? 'narrow' : 'short' })}</div>)}
      {days.map(d => {
        const here = onDay(list, d)
        const some = here.length > ROOM ? here.slice(0, ROOM - 1) : here
        const full = noon(d).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
        return (
          <section key={d} className="g-day" data-out={!d.startsWith(month) || undefined} data-today={d === today || undefined} aria-label={full}
            onClick={e => { if (e.target === e.currentTarget) (narrow ? onOpen : onAdd)(d) }}>
            <button type="button" className="g-day-num" aria-label={`Open ${full}`} onClick={() => onOpen(d)}>{Number(d.slice(8))}</button>
            <Ghost on={waiting} quiet>{narrow ? <span className="g-dots" aria-label={here.length ? `${here.length} events` : undefined}>{here.slice(0, 4).map(e => <i key={e.key} style={color(e)} />)}</span>
              : <>{some.map(e => <Chip key={e.key} e={e} day={d} onPick={onPick} />)}
                {here.length > some.length && <button type="button" className="g-day-more" onClick={() => onOpen(d)}>{here.length - some.length} more</button>}</>}</Ghost>
          </section>
        )
      })}
    </div>
  )
}

/** Days beside each other by the hour. `onPlan`: a task was dropped on an hour; `onOpen`: a day's name was clicked, where days can be opened. */
export function Week({ waiting = false, days, list, today = todayIso(), from = 7.5, slotLabel = 'New event', onAdd, onPick, onPlan, onOpen }: { waiting?: boolean; days: string[]; list: Entry[]; today?: string; /** The hour it opens at. */ from?: number; slotLabel?: string; onAdd: (day: string, hour: number) => void; onPick: Pick; onPlan?: (taskId: string, day: string, hour: number) => void; onOpen?: (day: string) => void }) {
  const [dropAt, setDropAt] = useState<string | null>(null)
  const now = new Date(useNow())
  const scroller = useRef<HTMLElement>(null)
  // Opens on the working day, not at midnight.
  useEffect(() => { const el = scroller.current; if (el) el.scrollTop = el.scrollHeight * (from / 24) }, [from])
  const long = (e: Entry) => e.allDay || e.end.getTime() - e.start.getTime() >= 86_400_000
  const top = days.map(d => onDay(list.filter(long), d))
  const cols = { gridTemplateColumns: `3.5rem repeat(${days.length}, minmax(0, 1fr))` }
  return (
    <div className="g-week">
      <div className="g-week-head" style={cols}><span />{days.map((d, i) => (
        <div key={d} data-today={d === today || undefined}>
          {(name => (onOpen ? <button type="button" className="g-week-day" aria-label={`Open ${noon(d).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}`} onClick={() => onOpen(d)}>{name}</button> : <span className="g-week-day">{name}</span>))(<>{noon(d).toLocaleDateString(undefined, { weekday: 'short' })} <b>{Number(d.slice(8))}</b></>)}
          {top[i].map(e => <Chip key={e.key} e={e} day={d} onPick={onPick} />)}
        </div>))}</div>
      <ScrollArea className="g-week-scroll" scrollerRef={scroller} focusable={false}>
        <div className="g-week-grid" style={cols}>
          <div className="g-hours" aria-hidden="true">{Array.from({ length: 24 }, (_, h) => <span key={h}>{h ? new Date(2026, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric' }) : ''}</span>)}</div>
          {days.map(d => (
            <div key={d} className="g-week-col" data-today={d === today || undefined}>
              {Array.from({ length: 24 }, (_, h) => <button key={h} type="button" className="g-slot" tabIndex={-1} aria-label={`${slotLabel}, ${noon(d).toLocaleDateString(undefined, { weekday: 'long' })} at ${h}:00`} onClick={() => onAdd(d, h)}
                data-drop={dropAt === `${d}|${h}` || undefined}
                onDragOver={e => { if (onPlan && e.dataTransfer.types.includes(TASK_MIME)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setDropAt(`${d}|${h}`) } }}
                onDragLeave={() => setDropAt(x => (x === `${d}|${h}` ? null : x))}
                onDrop={e => { const id = e.dataTransfer.getData(TASK_MIME); if (id && onPlan) { e.preventDefault(); setDropAt(null); onPlan(id, d, h) } }} />)}
              <Ghost on={waiting} quiet>{placed(onDay(list.filter(e => !long(e)), d), d).map(({ entry: e, top, height, lane, of, inset }) => (
                <button key={e.key} type="button" className="g-block" data-short={height < 1 / 32 || undefined} data-low={height < 1 / 18 || undefined} data-quiet={e.quiet || undefined} data-declined={e.declined || undefined} data-done={e.done || undefined} onClick={() => onPick(e, d)} aria-label={`${e.title}, ${whenText(e)}${e.done ? ', done' : ''}`}
                  style={{ ...color(e), top: `${top * 100}%`, height: `calc(${height * 100}% - 2px)`, left: `${(inset + (lane / of) * (1 - inset)) * 100}%`, width: `calc(${(100 * (1 - inset)) / of}% - 4px)` }}>
                  <strong><Sign e={e} />{e.title}</strong><span>{time(e.start)}{e.place ? ` · ${e.place}` : ''}</span>
                </button>
              ))}</Ghost>
              {d === today && <span className="g-now" aria-hidden="true" style={{ top: `${((now.getHours() * 60 + now.getMinutes()) / 1440) * 100}%` }} />}
            </div>
          ))}
        </div>
      </ScrollArea>
    </div>
  )
}
