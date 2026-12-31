import React, { useMemo, useRef, useState } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import type { Task } from '@devflow/core/model/schemas'
import { dayView } from '@devflow/core/routine/today'
import { plural, useNow } from '@devflow/kit/data/format'
import { useTasks } from '@devflow/kit/data/hooks'
import { setParams } from '@devflow/kit/routing/router'
import { Button, Card, Ghost, useGhosted } from '@devflow/ui'
import { daysFrom, noon, onDay, startOfWeek, time } from '@devflow/kit/calendar/time'
import { calendarOf, MINE, type Dated } from './Dates'
import { useDue } from './due'
import { useRoutineData, type RoutineData } from './data'
import { openHistory } from './forms'
import { openEvent, usePlanEvents } from './Plan'
import { dayText, lengthText, Ring } from './shared'

/* The routine's month and week on the phone: days to pick from on top, and what is on them as a list below. */

type Events = ReturnType<typeof usePlanEvents>['data']
/** What belongs to a day. The routine's own keeps its day after midnight too. */
const of = (list: Dated[], day: string) => [...list.filter(e => e.calendarId === MINE && e.id === day), ...onDay(list.filter(e => e.calendarId !== MINE), day) as Dated[]]
  .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime() || a.title.localeCompare(b.title))
const useCalendar = (data: RoutineData | undefined, events: Events, days: string[]) => {
  const tasks = useTasks(), due = useDue()
  return useMemo(() => (data ? calendarOf(data, tasks?.byId ?? new Map<string, Task>(), events ?? [], days, due) : []), [data, tasks, events, days, due])
}

/** `month`: all of it, else the week of `date`. */
export function PhoneDates({ data, date, today, month, onPick, onTurn, onOpen }: {
  data: RoutineData | undefined; date: string; today: string; month: boolean
  onPick: (date: string) => void; /** To the month or week before (-1) or after (1). */ onTurn: (by: 1 | -1) => void; /** The day itself, with its habits. */ onOpen: (date: string) => void
}) {
  const first = data?.prefs.weekStart ?? 1
  // Always six weeks, so the list below never jumps.
  const start = startOfWeek(month ? `${date.slice(0, 8)}01` : date, first), days = useMemo(() => daysFrom(start, month ? 42 : 7), [start, month])
  const events = usePlanEvents(start, days.length, data?.prefs.dayEnds ?? '00:00', !!data?.prefs.plan.events)
  const listed = useMemo(() => (month ? [date] : days.filter(d => d >= date)), [month, date, days])
  return <>
    <Card className="cal-pick"><Days data={data} days={days} date={date} today={today} month={month} events={events.data} onPick={onPick} onTurn={onTurn} /></Card>
    {events.error && <p className="plan-trouble">Google Calendar couldn’t be read. <button type="button" className="link-btn" onClick={events.reload}>Try again</button></p>}
    <Ghost on={!data}><Lists days={listed} events={events.data} onOpen={onOpen} /></Ghost>
    {!month && <Button variant="ghost" className="cal-next" onClick={() => onTurn(1)}>Next week<ChevronRight size={16} aria-hidden="true" /></Button>}
  </>
}

/** The days themselves: a ring for how much was done, dots for what isn’t there every time. A swipe turns the page. */
function Days({ data, days, date, today, month, events, onPick, onTurn }: { data: RoutineData | undefined; days: string[]; date: string; today: string; month: boolean; events: Events; onPick: (d: string) => void; onTurn: (by: 1 | -1) => void }) {
  const list = useCalendar(data, events, days), key = days[0]
  const shares = useMemo(() => new Map(data ? days.filter(d => d <= data.today).map(d => { const v = dayView(data.routines, data.habits, data.days, d, data.prefs); return [d, v.total ? v.done / v.total : null] }) : []), [data, days])
  // Which way the page came in.
  const [seen, setSeen] = useState<{ key: string; way?: 'next' | 'back' }>({ key })
  if (seen.key !== key) setSeen({ key, way: key > seen.key ? 'next' : 'back' })
  const grid = useRef<HTMLDivElement>(null), from = useRef<{ x: number; y: number; side: boolean } | null>(null)
  const pull = (x: number) => { if (grid.current) grid.current.style.translate = x ? `${x}px` : '' }
  const end = (e: React.TouchEvent) => {
    const f = from.current, by = f?.side ? e.changedTouches[0].clientX - f.x : 0
    from.current = null; pull(0)
    if (Math.abs(by) > 48) onTurn(by < 0 ? 1 : -1)
  }
  return (
    <div className="cal-days" onTouchStart={e => { from.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, side: false } : null }}
      onTouchMove={e => {
        const f = from.current; if (!f) return
        const x = e.touches[0].clientX - f.x, y = e.touches[0].clientY - f.y
        if (!f.side) { if (Math.abs(y) > 10) { from.current = null; return } if (Math.abs(x) < 10) return; f.side = true }
        pull(x * 0.4)
      }} onTouchEnd={end} onTouchCancel={() => { from.current = null; pull(0) }}>
      <div className="cal-names" aria-hidden="true">{days.slice(0, 7).map(d => <span key={d}>{noon(d).toLocaleDateString(undefined, { weekday: month ? 'narrow' : 'short' })}</span>)}</div>
      <div ref={grid} key={key} className="cal-grid" data-way={seen.key === key ? seen.way : undefined} role="group" aria-label="Days">{days.map(d => {
        const here = of(list, d), share = shares.get(d) ?? null, dots = [...new Set(here.filter(e => !e.repeats).map(e => e.color))].slice(0, 3)
        return (
          <button key={d} type="button" aria-current={d === date ? 'date' : undefined} data-today={d === today || undefined} data-out={(month && d.slice(0, 7) !== date.slice(0, 7)) || undefined}
            aria-label={[dayText(d), here.length ? `${here.length} planned` : '', share === null ? '' : `${Math.round(share * 100)}% done`].filter(Boolean).join(', ')} onClick={() => onPick(d)}>
            <Ring share={share}>{Number(d.slice(8))}</Ring>
            <span className="cal-dots" aria-hidden="true">{dots.map(c => <i key={c} style={{ '--cal': c } as React.CSSProperties} />)}</span>
          </button>
        )
      })}</div>
    </div>
  )
}

function Lists({ days: given, events, onOpen }: { days: string[]; events: Events; onOpen: (d: string) => void }) {
  const data = useRoutineData(), ghosted = useGhosted(), today = data?.today, days = useMemo(() => (ghosted && today ? [today] : given), [ghosted, today, given]), list = useCalendar(data, events, days), now = useNow()
  if (!data) return null
  return <div className="cal-lists">{days.map(d => {
    const here = of(list, d), view = d <= data.today ? dayView(data.routines, data.habits, data.days, d, data.prefs) : null
    // Of today: what is still to come starts under this line.
    const next = d === data.today ? here.findIndex(e => !e.allDay && e.start.getTime() > now) : -1
    const line = <li key="now" className="cal-now" aria-label={`Now, ${time(new Date(now))}`}><span>{time(new Date(now))}</span></li>
    return (
      <Card key={d} className="cal-list" aria-label={dayText(d)}>
        <button type="button" className="cal-head" aria-label={`Open ${dayText(d)}`} onClick={() => onOpen(d)}>
          <span><b>{d === data.today ? 'Today' : noon(d).toLocaleDateString(undefined, { weekday: 'long' })}</b><span>{noon(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}{view?.total ? ` · ${view.done} of ${view.total} done` : here.length ? ` · ${plural(here.length, 'thing')} planned` : ''}</span></span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
        {here.length ? <ul>{here.map((e, i) => <React.Fragment key={e.key}>{i === next && line}<Row e={e} day={d} onOpen={onOpen} /></React.Fragment>)}{d === data.today && next < 0 && line}</ul>
          : <p className="cal-none">Nothing planned</p>}
      </Card>
    )
  })}</div>
}

function Row({ e, day, onOpen }: { e: Dated; day: string; onOpen: (d: string) => void }) {
  const open = () => (e.event ? openEvent({ ...e.event, calendarId: e.calendarId }) : e.taskId ? setParams({ task: e.taskId }) : e.habitId ? openHistory(e.habitId) : onOpen(day))
  const minutes = Math.round((e.end.getTime() - e.start.getTime()) / 60_000), more = [!e.allDay && minutes > 0 && lengthText(minutes), e.place].filter(Boolean).join(' · ')
  return (
    <li><button type="button" className="cal-row" data-done={e.done || undefined} data-declined={e.declined || undefined} style={{ '--cal': e.color } as React.CSSProperties} onClick={open}>
      <span className="cal-when">{e.allDay ? (e.calendarId === MINE ? 'Any time' : 'All day') : time(e.start)}</span><i aria-hidden="true" />
      <span className="cal-what"><b>{e.title}</b>{more && <span>{more}</span>}</span>
      {e.done && <Check size={16} strokeWidth={2.5} role="img" aria-label="Done" />}
    </button></li>
  )
}
