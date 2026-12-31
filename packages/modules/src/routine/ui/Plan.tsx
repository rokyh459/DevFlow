import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { EVENT_TASK } from '@devflow/core/google/links'
import { plusDays } from '@devflow/core/routine/day'
import { budgetOf, clashes, DAY_MINUTES, nextGap, placeOf, placeOfMoment, planOf, SNAP, timeAtPlace, type PlanItem, type Span } from '@devflow/core/routine/plan'
import { plural, useNow } from '@devflow/kit/data/format'
import { useGoogle, useGoogleData } from '@devflow/kit/google/google'
import { act, useTasks } from '@devflow/kit/data/hooks'
import { setParams } from '@devflow/kit/routing/router'
import { onPhone } from '@devflow/kit/routing/surface'
import { Card, Button, ScrollArea, timeText } from '@devflow/ui'
import { sideBySide } from '@devflow/kit/calendar/time'
import { useDeadlineCalendarId } from '@devflow/kit/calendar/deadlines'
import { eventsBetween, type Meeting } from '@devflow/kit/calendar/today'
import { openBlock } from './BlockForm'
import type { RoutineData } from './data'
import { dueMeetings, useDue, type DueMeeting } from './due'
import { openHabit, openHistory } from './forms'
import { lengthText } from './shared'
import { Tray, type Loose } from './Tray'

const MIME = 'application/x-devflow-plan'
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
/** What is being dragged onto the line: the browser only tells it when it is dropped. */
let dragged: { id?: string; taskId?: string; minutes: number } | null = null

/** Google's events of some days that end when the person's do; nothing without Google, or when they aren't wanted. */
export function usePlanEvents(date: string, count: number, dayEnds: string, wanted: boolean) {
  const google = useGoogle(), deadlines = useDeadlineCalendarId()
  const on = wanted && !!google?.services.includes('calendar') && deadlines !== undefined
  return useGoogleData<Meeting[]>('calendar', on ? `plan:${date}:${count}:${dayEnds}:${deadlines ?? ''}` : null, () => eventsBetween(new Date(`${date}T${dayEnds}:00`), new Date(`${plusDays(date, count)}T${dayEnds}:00`), deadlines ?? null))
}
/** Those of one day. Time held in Google for a task that is in the plan is that block already. */
function eventsOn(events: readonly DueMeeting[], planned: ReadonlySet<string>, date: string, dayEnds: string) {
  const shown = events.filter(e => !planned.has(e.extendedProperties?.private?.[EVENT_TASK] ?? ''))
  const timed = shown.flatMap(e => {
    if (!e.start.dateTime || !e.end.dateTime) return []
    const a = clamp(placeOfMoment(new Date(e.start.dateTime), date, dayEnds), 0, DAY_MINUTES), b = clamp(placeOfMoment(new Date(e.end.dateTime), date, dayEnds), 0, DAY_MINUTES)
    return b > a ? [{ event: e, key: `event:${e.calendarId}|${e.id}`, start: a, minutes: b - a }] : []
  })
  return { timed, allDay: shown.filter(e => e.start.date && e.start.date <= date && (e.end.date ?? '9') > date) }
}

const openItem = (i: PlanItem, date: string, dayEnds: string, habits: RoutineData['habits']) => {
  if (onPhone()) return i.task ? setParams({ task: i.task.id }) : i.kind === 'habit' ? openHistory(i.id) : undefined
  if (i.kind === 'habit') { const h = habits.find(x => x.id === i.id); return h && openHabit(h) }
  openBlock({ date, title: i.title, start: i.start === null ? null : timeAtPlace(i.start, dayEnds), minutes: i.minutes, done: i.done, moved: i.moved, ...(i.kind === 'routine' ? { routineId: i.id } : { id: i.id, ...(i.task ? { taskId: i.task.id } : {}) }) })
}

/** A day's plan: how full it is, what has no time yet, and the hours with everything on them. */
export function DayPlan({ data, date, shown: open }: { data: RoutineData; date: string; /** Where only one of habits and plan fits: this one is there. */ shown: boolean }) {
  const { prefs, today, habits } = data, { dayEnds } = prefs, past = date < today, look = onPhone()
  const tasks = useTasks(), events = usePlanEvents(date, 1, dayEnds, prefs.plan.events)
  const items = useMemo(() => planOf(data, tasks?.byId ?? new Map(), date, prefs), [data, tasks, date, prefs])
  const planned = useMemo(() => new Set(items.flatMap(i => (i.task ? [i.task.id] : []))), [items])
  const dated = useDue(), due = useMemo(() => {
    // One without a time is under "To plan", where tasks can be planned.
    const here = dated.filter(t => (t.dueTime ? !planned.has(t.id) : (past || look) && t.dueDate === date && !planned.has(t.id)))
    return dueMeetings(here, [date, plusDays(date, 1)], events.data ?? [], prefs.plan.minutes)
  }, [dated, planned, past, look, date, events.data, prefs.plan.minutes])
  const { timed, allDay } = useMemo(() => eventsOn([...(events.data ?? []), ...due], planned, date, dayEnds), [events.data, due, planned, date, dayEnds])
  const loose = items.filter(i => i.start === null)
  const spans: Span[] = [...items.flatMap(i => (i.start === null ? [] : [{ key: i.key, start: i.start, minutes: i.minutes }])), ...timed]
  // Of today only what is still to come can be filled.
  const now = placeOfMoment(new Date(useNow()), date, dayEnds), since = date === today ? now : 0, from = placeOf(prefs.plan.from, dayEnds), to = placeOf(prefs.plan.to, dayEnds) || DAY_MINUTES
  const { planned: minutes, left } = budgetOf(spans, loose.reduce((n, i) => n + (i.done ? 0 : i.minutes), 0), prefs, since)
  const over = date === today && now >= to, place = (n: number) => `${clamp(((n - from) / (to - from)) * 100, 0, 100)}%`
  const there = useMemo(() => new Set([...planned, ...timed.flatMap(e => (e.event.calendarId === 'due' ? [e.event.id] : []))]), [planned, timed])
  const put = (what: { id?: string; taskId?: string }, start: number) => act('day.plan', { date, ...what, start: timeAtPlace(start, dayEnds) }, { quiet: true })
  /** Without a drag: at the next time it fits. When it doesn't, the person chooses. */
  const fit = ({ id, taskId, title, minutes: long }: Loose) => {
    const from = Math.max(placeOf(prefs.plan.from, dayEnds), date === today ? placeOfMoment(new Date(), date, dayEnds) : 0)
    const gap = nextGap(spans, long, from, placeOf(prefs.plan.to, dayEnds) || DAY_MINUTES, Number(dayEnds.slice(3)) % SNAP)
    if (gap !== null) return void put({ id, taskId }, gap)
    const task = id ? items.find(i => i.id === id)?.task?.id : taskId
    openBlock({ date, title, minutes: long, ...(id ? { id } : {}), ...(task ? { taskId: task } : {}) })
  }
  const drag = ({ id, taskId, title, minutes: long }: Loose): React.HTMLAttributes<HTMLElement> => ({
    draggable: true,
    onDragStart: e => { dragged = { id, taskId, minutes: long }; e.dataTransfer.setData(MIME, '1'); e.dataTransfer.setData('text/plain', title); e.dataTransfer.effectAllowed = 'move' },
    onDragEnd: () => { dragged = null },
  })

  return (
    <Card className="plan" aria-label="Plan">
      <header className="plan-head">
        <h2>Plan</h2><p data-over={left < 0 || undefined}>{left < 0 ? <><b>{lengthText(-left)} too much</b> for the hours {date === today ? 'left' : 'you have'}</> : <><b>{minutes ? `${lengthText(minutes)} planned` : 'Nothing planned'}</b> · {past || over ? past ? 'the day is over' : 'the hours you plan are over' : `${lengthText(left)} ${date === today ? 'left today' : 'free'}`}</>}</p>
        {!past && !look && <Button small icon={<Plus size={14} />} onClick={() => openBlock({ date })}>Plan time</Button>}
      </header>
      <div className="plan-strip" aria-hidden="true">
        <div>{since > from && <i data-over style={{ left: 0, width: place(since) }} />}{spans.filter(s => s.start < to && s.start + s.minutes > from).map(s => <i key={s.key} style={{ ...tone(items.find(i => i.key === s.key)?.color), left: place(s.start), width: `calc(${place(s.start + s.minutes)} - ${place(s.start)})` }} />)}{since > from && since < to && <i data-now style={{ left: place(since) }} />}</div>
        <p><span>{timeText(prefs.plan.from)}</span><span>{timeText(prefs.plan.to)}</span></p>
      </div>
      <Tray date={date} items={items} there={there} usual={prefs.plan.minutes} locked={past || look} onOpen={i => openItem(i, date, dayEnds, habits)} onFit={fit} drag={drag} />
      {events.error && <p className="plan-trouble">Google Calendar couldn’t be read. <button type="button" className="link-btn" onClick={events.reload}>Try again</button></p>}
      {allDay.length > 0 && <ul className="plan-allday" aria-label="All day">{allDay.map(e => <li key={`${e.calendarId}|${e.id}`}><button type="button" style={tone(e.color)} onClick={() => openEvent(e)}>{e.summary || '(no title)'}</button></li>)}</ul>}
      <div className="plan-hours"><h3>{date === today ? 'Your hours' : 'Hours'}</h3><span>{past || look ? `${plural(items.length, 'thing')} planned` : 'Click an hour to plan it'}</span></div>
      <Line key={date} date={date} data={data} items={items} events={timed} spans={spans} locked={past || look} shown={open} onPut={put} />
    </Card>
  )
}

const tone = (color?: string | null) => (color ? { '--tone': color } as React.CSSProperties : undefined)
export const openEvent = (e: Meeting) => { const task = e.extendedProperties?.private?.[EVENT_TASK]; setParams(task ? { task, event: null, cal: null } : { event: e.id, cal: e.calendarId, task: null }) }

type Draft = { key: string; start: number; minutes: number }
/** The hours of the day. Blocks and routines are dragged to another time and pulled longer; arrow keys do the same. */
function Line({ date, data, items, events, spans, locked, shown, onPut }: {
  date: string; data: RoutineData; items: PlanItem[]; events: (Span & { event: DueMeeting })[]; spans: Span[]; locked: boolean; shown: boolean
  onPut: (what: { id?: string; taskId?: string }, start: number) => unknown
}) {
  const { prefs, today, habits } = data, { dayEnds } = prefs
  const grid = useRef<HTMLDivElement>(null), scroller = useRef<HTMLElement>(null), moved = useRef(false)
  const [draft, setDraft] = useState<Draft | null>(null), [drop, setDrop] = useState<{ start: number; minutes: number } | null>(null)
  const hold = useRef<{ y: number; kind: 'move' | 'size'; from: Draft } | null>(null)
  /** A change made with the keys that waits for them to rest. */
  const saving = useRef<{ key: string; timer: ReturnType<typeof setTimeout>; run: () => void } | null>(null)
  const flush = () => { const s = saving.current; saving.current = null; if (s) { clearTimeout(s.timer); s.run() } }
  const now = date === today ? placeOfMoment(new Date(useNow()), date, dayEnds) : null
  // Opens on what matters: now, or the first hour there is to plan.
  useEffect(() => { const el = scroller.current; if (el) el.scrollTop = el.scrollHeight * (Math.max(0, (now ?? placeOf(prefs.plan.from, dayEnds)) - 60) / DAY_MINUTES) }, [shown])
  // What was drawn while it was saved gives way to what is there.
  useEffect(() => { if (!hold.current && !saving.current) setDraft(null) }, [items])
  useEffect(() => () => flush(), [])

  const clash = clashes(spans), at = (y: number) => { const r = grid.current!.getBoundingClientRect(); return ((y - r.top) / r.height) * DAY_MINUTES }
  const snap = (n: number) => Math.round(n / SNAP) * SNAP
  // Starts are on the clock's quarters, whatever minute the day ends at.
  const off = Number(dayEnds.slice(3)) % SNAP
  const placed = (start: number, minutes: number) => clamp(snap(start + off) - off, 0, Math.max(0, DAY_MINUTES - minutes))
  const save = async (i: PlanItem, d: Draft) => {
    const ok = await act('day.plan', { date, ...(i.kind === 'routine' ? { routineId: i.id } : { id: i.id }), start: timeAtPlace(d.start, dayEnds), minutes: d.minutes }, { quiet: true })
    if (!ok) setDraft(null)
  }
  const down = (e: React.PointerEvent<HTMLElement>, i: PlanItem, kind: 'move' | 'size') => {
    moved.current = false
    // A finger scrolls; it changes a block in its window.
    if (locked || i.kind === 'habit' || e.button !== 0 || e.pointerType === 'touch') return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    hold.current = { y: e.clientY, kind, from: { key: i.key, start: i.start!, minutes: i.minutes } }
  }
  const move = (e: React.PointerEvent<HTMLElement>) => {
    const h = hold.current
    if (!h || (!moved.current && Math.abs(e.clientY - h.y) < 4)) return
    moved.current = true
    const by = ((e.clientY - h.y) / grid.current!.getBoundingClientRect().height) * DAY_MINUTES
    setDraft(h.kind === 'move' ? { ...h.from, start: placed(h.from.start + by, h.from.minutes) } : { ...h.from, minutes: clamp(snap(h.from.minutes + by), SNAP, DAY_MINUTES - h.from.start) })
  }
  const up = (i: PlanItem) => {
    const h = hold.current
    hold.current = null
    if (!h || !moved.current || !draft) return
    if (draft.start === h.from.start && draft.minutes === h.from.minutes) return setDraft(null)
    void save(i, draft)
  }
  const cancel = () => { hold.current = null; setDraft(null) }
  /** ↑ ↓ move it, with Shift they change its length. Saved when the keys rest, so it is one change. */
  const keys = (e: React.KeyboardEvent, i: PlanItem) => {
    if (locked || i.kind === 'habit' || e.altKey || e.ctrlKey || e.metaKey) return
    if (e.key === 'Delete' && i.kind === 'block') { e.preventDefault(); return void act('day.plan', { date, id: i.id, remove: true }) }
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    const by = e.key === 'ArrowUp' ? -SNAP : SNAP, d = draft?.key === i.key ? draft : { key: i.key, start: i.start!, minutes: i.minutes }
    const next = e.shiftKey ? { ...d, minutes: clamp(d.minutes + by, SNAP, DAY_MINUTES - d.start) } : { ...d, start: placed(d.start + by, d.minutes) }
    if (saving.current?.key === i.key) clearTimeout(saving.current.timer)
    else flush()
    setDraft(next)
    saving.current = { key: i.key, run: () => void save(i, next), timer: setTimeout(flush, 600) }
  }
  const over = (e: React.DragEvent) => {
    if (locked || !dragged || !e.dataTransfer.types.includes(MIME)) return
    e.preventDefault(); e.dataTransfer.dropEffect = 'move'
    const start = placed(at(e.clientY), dragged.minutes)
    if (drop?.start !== start) setDrop({ start, minutes: dragged.minutes })
  }

  const laid = sideBySide([
    ...items.filter(i => i.start !== null).map(i => { const d = draft?.key === i.key ? draft : { start: i.start!, minutes: i.minutes }; return { key: i.key, item: i as PlanItem | null, event: null as DueMeeting | null, start: d.start, minutes: d.minutes, a: d.start, b: d.start + Math.max(d.minutes, 20) } }),
    ...events.map(e => ({ key: e.key, item: null, event: e.event as DueMeeting | null, start: e.start, minutes: e.minutes, a: e.start, b: e.start + Math.max(e.minutes, 20) })),
  ])
  const text = (start: number, minutes: number) => `${timeText(timeAtPlace(start, dayEnds))} – ${timeText(timeAtPlace(start + minutes, dayEnds))}`
  const first = Number(dayEnds.slice(3)) ? 60 - Number(dayEnds.slice(3)) : 0, pct = (n: number) => `${(n / DAY_MINUTES) * 100}%`
  const from = placeOf(prefs.plan.from, dayEnds), to = placeOf(prefs.plan.to, dayEnds) || DAY_MINUTES
  return (
    <ScrollArea className="plan-scroll" scrollerRef={scroller} focusable={false}>
      <div className="plan-line">
        {Array.from({ length: first ? 23 : 24 }, (_, n) => first + n * 60).map(p => <div key={p} className="plan-hour" style={{ top: pct(p) }} aria-hidden="true"><span>{timeText(timeAtPlace(p, dayEnds))}</span></div>)}
        <div ref={grid} className="plan-grid" onDragOver={over} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop(null) }}
          onDrop={e => { if (!dragged || !drop) return; e.preventDefault(); const { minutes: _, ...what } = dragged; void onPut(what, drop.start); setDrop(null); dragged = null }}
          onClick={e => { if (!locked && e.target === e.currentTarget) openBlock({ date, start: timeAtPlace(clamp(Math.floor((at(e.clientY) + off) / 30) * 30 - off, 0, DAY_MINUTES - 30), dayEnds) }) }}>
          <i className="plan-off" style={{ top: 0, height: pct(from) }} /><i className="plan-off" style={{ top: pct(to), bottom: 0 }} />
          {laid.map(({ key, item: i, event: e, start, minutes, lane, of }) => {
            const title = i ? i.title : e!.summary || '(no title)', busy = clash.has(key)
            return (
              <button key={key} type="button" className="plan-block" data-kind={i?.kind ?? 'event'} data-done={(i ?? e)?.done || undefined} data-clash={busy || undefined} data-short={minutes < 40 || undefined} data-held={draft?.key === key || undefined} data-fixed={locked || !i || i.kind === 'habit' || undefined}
                style={{ ...tone(i ? i.color : e!.color), top: pct(start), height: `calc(${pct(Math.max(minutes, 20))} - 2px)`, left: `${(lane / of) * 100}%`, width: `calc(${100 / of}% - 3px)` }}
                aria-label={`${title}, ${text(start, minutes)}${(i ?? e)?.done ? ', done' : ''}${busy ? ', at the same time as something else' : ''}`} aria-keyshortcuts={i && !locked && i.kind !== 'habit' ? 'ArrowUp ArrowDown Shift+ArrowUp Shift+ArrowDown' : undefined}
                onPointerDown={i ? ev => down(ev, i, (ev.target as HTMLElement).closest('.plan-size') ? 'size' : 'move') : undefined} onPointerMove={move} onPointerUp={i ? () => up(i) : undefined} onPointerCancel={cancel}
                onKeyDown={i ? ev => keys(ev, i) : undefined}
                onClick={() => { if (moved.current) { moved.current = false; return } if (i) openItem(i, date, dayEnds, habits); else openEvent(e!) }}>
                <strong>{i?.icon ? `${i.icon} ` : ''}{title}</strong><span>{text(start, minutes)}</span>
                {i && !locked && i.kind !== 'habit' && <i className="plan-size" aria-hidden="true" />}
              </button>
            )
          })}
          {drop && <i className="plan-drop" style={{ top: pct(drop.start), height: pct(drop.minutes) }}>{timeText(timeAtPlace(drop.start, dayEnds))}</i>}
          {now !== null && <i className="plan-now" style={{ top: pct(now) }}><b>{timeText(timeAtPlace(now, dayEnds))}</b></i>}
        </div>
      </div>
    </ScrollArea>
  )
}
