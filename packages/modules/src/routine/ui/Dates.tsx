import React, { useMemo } from 'react'
import type { Task } from '@devflow/core/model/schemas'
import { EVENT_TASK } from '@devflow/core/google/links'
import { plusDays } from '@devflow/core/routine/day'
import { planOf, timeAtPlace } from '@devflow/core/routine/plan'
import { dayView } from '@devflow/core/routine/today'
import { useTasks } from '@devflow/kit/data/hooks'
import { isoDay, toEntry, type Entry } from '@devflow/kit/calendar/time'
import { Month, Week } from '@devflow/kit/calendar/Grid'
import { setParams } from '@devflow/kit/routing/router'
import type { Meeting } from '@devflow/kit/calendar/today'
import type { RoutineData } from './data'
import { dueMeetings, useDue } from './due'
import { usePlanEvents } from './Plan'

/** An entry that knows what it is of, and whether it is there every such day (a routine, a habit). */
export type Dated = Entry & { taskId?: string; habitId?: string; repeats?: boolean; /** On its due date, not planned. */ due?: boolean }
export const MINE = 'routine', ACCENT = 'var(--accent)'
/** What is on a day, as the calendar draws it. Its id is the day it belongs to, also when it is after midnight. */
function entriesOf(data: RoutineData, tasks: ReadonlyMap<string, Task>, date: string) {
  const { routines, habits, days, prefs } = data, view = dayView(routines, habits, days, date, prefs), items = planOf(data, tasks, date, prefs), list: Dated[] = []
  const add = (key: string, title: string, color: string | null, done: boolean, at: number | null, minutes = 0, of: Pick<Dated, 'taskId' | 'habitId' | 'repeats'> = {}) => {
    const time = at === null ? '00:00' : timeAtPlace(at, prefs.dayEnds), on = at !== null && time < prefs.dayEnds ? plusDays(date, 1) : date
    const start = new Date(`${on}T${time}:00`), end = at === null ? new Date(`${plusDays(date, 1)}T00:00:00`) : new Date(start.getTime() + minutes * 60_000)
    list.push({ key: `${date}|${key}`, id: date, calendarId: MINE, color: color ?? ACCENT, title, allDay: at === null, start, end, from: on, to: isoDay(new Date(Math.max(start.getTime(), end.getTime() - 1))), declined: false, done, quiet: of.repeats, task: !!of.taskId, ...of })
  }
  const placed = new Set<string>()
  for (const i of items) { if (i.kind === 'routine' || i.kind === 'habit') placed.add(i.id); add(i.key, i.title, i.color, i.done, i.start, i.minutes, { taskId: i.task?.id, habitId: i.kind === 'habit' ? i.id : undefined, repeats: i.kind === 'routine' || (i.kind === 'habit' && habits.find(h => h.id === i.id)?.schedule?.kind !== 'once') }) }
  for (const { routine: r, items: steps } of view.parts.flatMap(p => p.groups)) {
    const asked = steps.filter(s => !s.spare)
    if (r && !placed.has(r.id)) add(r.id, r.title, r.color, asked.length > 0 && asked.every(s => s.state === 'done'), null, 0, { repeats: true })
    // A habit for one date is why that day is different, so it is named. The others are in the day itself.
    for (const { habit: h, state } of steps) if (h.schedule?.kind === 'once' && !placed.has(h.id)) add(h.id, h.title, r?.color ?? null, state === 'done', null, 0, { habitId: h.id })
  }
  return list
}

/** The routine's days with the tasks due on them and Google's events. An event made for a task that is planned here is not there twice. */
export function calendarOf(data: RoutineData, tasks: ReadonlyMap<string, Task>, events: readonly Meeting[], dates: string[], due: readonly Task[]): Dated[] {
  const plans = dates.flatMap(d => planOf(data, tasks, d, data.prefs).flatMap(i => (i.task ? [{ id: i.task.id, d }] : [])))
  const planned = new Set(plans.map(p => p.id)), onDate = new Set(plans.map(p => `${p.id}|${p.d}`))
  return [
    // The night before may run into the first day.
    ...[plusDays(dates[0], -1), ...dates].flatMap(d => entriesOf(data, tasks, d)),
    ...dueMeetings(due.filter(t => !onDate.has(`${t.id}|${t.dueDate}`)), dates, events, data.prefs.plan.minutes)
      .map(({ done, ...e }) => { const at = toEntry(e, { id: MINE }); return { ...at, id: at.from, event: undefined, done, taskId: e.id, task: true, due: true } }),
    ...events.filter(e => !planned.has(e.extendedProperties?.private?.[EVENT_TASK] ?? '')).map(e => toEntry(e, { id: e.calendarId, backgroundColor: e.color })),
  ]
}

/** A week or a month of the routine, in the calendar's own grid. A click anywhere in a day opens it. */
export function Dates({ data, dates, month, narrow, onOpen }: { data: RoutineData; dates: string[]; /** YYYY-MM; a week without it. */ month?: string; narrow: boolean; onOpen: (date: string) => void }) {
  const { prefs, today } = data, tasks = useTasks(), due = useDue(), events = usePlanEvents(dates[0], dates.length, prefs.dayEnds, prefs.plan.events)
  const list = useMemo(() => calendarOf(data, tasks?.byId ?? new Map(), events.data ?? [], dates, due), [data, tasks, events.data, dates, due])
  const pick = (e: Dated, day: string) => e.due ? setParams({ task: e.taskId! }) : onOpen(e.calendarId === MINE ? e.id : day)
  // An hour before the first thing of these days, so nothing is above the fold.
  const from = useMemo(() => Math.max(0, Math.min(8, ...list.filter(e => !e.allDay && e.calendarId === MINE && e.from === e.id).map(e => e.start.getHours())) - 0.5), [list])
  return <>
    {events.error && <p className="plan-trouble">Google Calendar couldn’t be read. <button type="button" className="link-btn" onClick={events.reload}>Try again</button></p>}
    {month ? <Month days={dates} month={month} list={list} narrow={narrow} today={today} onAdd={onOpen} onOpen={onOpen} onPick={pick} />
      : <Week days={dates} list={list} today={today} from={from} slotLabel="Open" onAdd={onOpen} onOpen={onOpen} onPick={pick} />}
  </>
}
