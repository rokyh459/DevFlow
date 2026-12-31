import React, { useMemo } from 'react'
import { Download, GripVertical, Plus } from 'lucide-react'
import type { Cal, CalEvent } from '@devflow/core/google/api'
import { EVENT_FORMATS } from '@devflow/kit/downloads/formats'
import { downloadEvents } from '@devflow/kit/downloads/downloads'
import { todayIso } from '@devflow/kit/data/format'
import { googleAct } from '@devflow/kit/google/google'
import { Button, Checkbox, Ghost, EmptyState, TickRow, useTicks } from '@devflow/ui'
import { noon, onDay, plusDays, time, type Entry } from '@devflow/kit/calendar/time'
import { color, DevflowMark, devflowWords, TASK_MIME } from '@devflow/kit/calendar/Grid'
import { usePlannable } from '../links-ui'
import { DeadlineSwitch } from '@devflow/kit/calendar/deadlines'
import { nameOf, DEVFLOW_COLOR, DEVFLOW, canWrite, open } from './data'

export function CalendarList({ list, shown, onToggle, devflow }: { list: Cal[]; shown: string[]; onToggle: (id: string, on: boolean) => void; devflow: boolean }) {
  const group = (title: string, items: Cal[]) => items.length > 0 && (
    <section><h3 className="label">{title}</h3>{items.map(c => <div key={c.id} className="g-cal-tick" style={{ '--cal': c.backgroundColor } as React.CSSProperties}><Checkbox checked={shown.includes(c.id)} onChange={v => onToggle(c.id, v)} label={nameOf(c)} /></div>)}</section>
  )
  return <div className="g-cal-list"><section><h3 className="label">DevFlow</h3><div className="g-cal-tick" style={{ '--cal': DEVFLOW_COLOR } as React.CSSProperties}><Checkbox checked={devflow} onChange={v => onToggle(DEVFLOW, v)} label="Due dates" /></div><div className="g-cal-sub"><DeadlineSwitch /></div></section>{group('My calendars', list.filter(canWrite))}{group('Only to look at', list.filter(c => !canWrite(c)))}</div>
}

export const planTask = (taskId: string, day: string, hour: number) =>
  googleAct('calendar.block', { taskId, start: new Date(`${day}T${String(hour).padStart(2, '0')}:00:00`).toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
/** Tasks to drag onto the week: an hour, or as long as the task's size says, held in the main calendar. */
export function Tray() {
  const tasks = usePlannable()
  if (!tasks?.length) return null
  return (
    <div className="g-tray" role="group" aria-label="Tasks to plan time for">
      <span className="g-tray-label faint">Drag a task onto the week</span>
      <ul>{tasks.map(({ task, key }) => (
        <li key={task.id} draggable onDragStart={e => { e.dataTransfer.setData(TASK_MIME, task.id); e.dataTransfer.setData('text/plain', `${key} ${task.title}`); e.dataTransfer.effectAllowed = 'copy' }}
          title={`${key} ${task.title}`}><GripVertical size={12} aria-hidden="true" /><span className="key">{key}</span><span className="g-name">{task.title}</span></li>
      ))}</ul>
    </div>
  )
}

export const spanFormats = (span: string) => EVENT_FORMATS.map(f => ({ ...f, value: `${span}:${f.value}` }))
/** One of DevFlow's own dates as an event of that day. */
const asEvent = (e: Entry): CalEvent => e.event ?? { id: e.key, summary: e.title, start: { date: e.from }, end: { date: plusDays(e.to, 1) } } as CalEvent

export function Agenda({ days, list, waiting, onAdd }: { days: string[]; list: Entry[]; waiting: boolean; onAdd: () => void }) {
  const today = todayIso()
  const filled = days.map(d => ({ d, here: onDay(list, d) })).filter(x => x.here.length)
  // One that lasts several days is under each of them, and is ticked in all.
  const items = useMemo(() => [...new Map(filled.flatMap(x => x.here).map(e => [e.key, e])).values()], [list, days[0]]) // eslint-disable-line react-hooks/exhaustive-deps
  const ticks = useTicks<Entry>({ items: waiting ? [] : items, loading: waiting, idOf: e => e.key, noun: ['event', 'events'], actions: () => [
    { id: 'download', label: 'Download', icon: <Download size={15} />, formats: EVENT_FORMATS, run: async (some, clear, as) => { if (await downloadEvents(some.map(asEvent), as)) clear() } }] })
  return <Ghost on={waiting}>{!filled.length ? <EmptyState art="clear" title="Nothing in these 30 days" actions={<Button icon={<Plus size={14} />} onClick={onAdd}>New event</Button>}>No events.</EmptyState> : (
    <div className="g-agenda">
      {filled.map(({ d, here }) => (
        <section key={d} data-today={d === today || undefined}>
          <h3><b>{Number(d.slice(8))}</b><span>{d === today ? 'Today' : d === plusDays(today, 1) ? 'Tomorrow' : noon(d).toLocaleDateString(undefined, { weekday: 'long' })}</span><span className="faint">{noon(d).toLocaleDateString(undefined, { month: 'long' })}</span></h3>
          <div>{here.map(e => (
            <TickRow key={e.key} box={ticks.box(e)}><button type="button" className={e.devflow ? 'g-agenda-row g-df' : 'g-agenda-row'} data-late={e.devflow?.late || undefined} data-declined={e.declined || undefined} style={e.devflow ? undefined : color(e)} onClick={() => open(e)} aria-label={e.devflow ? devflowWords(e) : undefined}>
              <span className="g-agenda-time">{e.devflow ? <><DevflowMark e={e} />{e.devflow.kind === 'task' ? `Due${e.devflow.key ? ` · ${e.devflow.key}` : ''}` : 'Milestone'}</> : e.allDay ? 'All day' : e.from === e.to ? `${time(e.start)} – ${time(e.end)}` : e.from === d ? `From ${time(e.start)}` : e.to === d ? `Until ${time(e.end)}` : 'All day'}</span>
              <span className="g-agenda-title">{e.title}</span>{e.place && <span className="g-agenda-place">{e.place}</span>}
            </button></TickRow>))}</div>
        </section>
      ))}
      {ticks.dock}
    </div>
  )}</Ghost>
}
