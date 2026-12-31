import React, { useRef, useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { calendars, type Cal, type CalEvent } from '@devflow/core/google/api'
import { todayIso } from '@devflow/kit/data/format'
import { googleAct } from '@devflow/kit/google/google'
import { googleIds } from '@devflow/core/google/ids'
import { routeNow } from '@devflow/kit/routing/router'
import { Button, Checkbox, DateField, TimeField, Field, Input, Select, TextArea, WindowForm, windowKind } from '@devflow/ui'
import { clock, isoDay, noon, plusDays, toEntry } from '@devflow/kit/calendar/time'
import { PeopleInput } from '../PeopleInput'
import { type Draft, canWrite, nameOf } from './data'

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/
interface EventStart { draft?: Draft; event?: CalEvent; calendarId?: string; calendars: Cal[] }
/** New event, or a change to one, in a window. */
const eventWindow = windowKind('event-form', (start: EventStart) => ({ content: close => <EventForm {...start} onClose={close} />, icon: <CalendarDays size={16} />, ...(start.event ? { id: `edit-event:${start.event.id}` } : {}) }))
export const eventForm = (start: EventStart) => { eventWindow(start) }
/** A new event from any page, today unless the calendar shows another day. */
export async function newEvent() {
  const [all, { calendar: own }] = await Promise.all([calendars(), googleIds()]), { path, params } = routeNow(), on = params.get('on')
  eventForm({ draft: { day: path[1] === 'calendar' && on && /^\d{4}-\d{2}-\d{2}$/.test(on) ? on : todayIso() }, calendars: all.filter(c => c.id !== own) })
}

function EventForm({ draft, event, calendarId, calendars: all, onClose }: EventStart & { onClose: () => void }) {
  const was = event && toEntry(event, { id: calendarId! })
  const writable = all.filter(canWrite)
  const hour = draft?.hour ?? (draft?.day === todayIso() ? Math.min(22, new Date().getHours() + 1) : 10)
  const [v, setV] = useState(() => ({
    title: event?.summary ?? '', allDay: was?.allDay ?? false,
    from: was?.from ?? draft!.day, to: was?.to ?? draft!.day,
    start: was && !was.allDay ? clock(was.start) : `${String(hour).padStart(2, '0')}:00`, end: was && !was.allDay ? clock(was.end) : `${String(Math.min(23, hour + 1)).padStart(2, '0')}:${hour >= 23 ? '30' : '00'}`,
    calendar: calendarId ?? (writable.find(c => c.primary) ?? writable[0])?.id ?? 'primary',
    place: event?.location ?? '', guests: event?.attendees?.filter(a => !a.self).map(a => a.email).join(', ') ?? '', about: event?.description ?? '', meet: !!event?.hangoutLink,
  }))
  const first = useRef(v)
  const set = (p: Partial<typeof v>) => setV(x => ({ ...x, ...p }))
  const [problem, setProblem] = useState<{ field: 'title' | 'when' | 'guests' | 'all'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  // An event until midnight ends on the next day: shown as "to" its own day at 00:00.
  const ends = !was?.allDay && was && isoDay(was.end) !== was.to ? isoDay(was.end) : null
  const error = (f: string) => (problem?.field === f ? problem.text : undefined)

  const save = async (ev: React.FormEvent) => {
    ev.preventDefault()
    const guests = v.guests.split(/[\s,;]+/).filter(Boolean)
    const bad = guests.find(g => !EMAIL.test(g))
    if (!v.title.trim()) return setProblem({ field: 'title', text: 'Give it a title.' })
    if (bad) return setProblem({ field: 'guests', text: `“${bad}” isn’t an email address.` })
    const lastDay = ends && v.to === first.current.to && v.end === first.current.end ? ends : v.to
    const start = v.allDay ? v.from : new Date(`${v.from}T${v.start}`), end = v.allDay ? plusDays(v.to, 1) : new Date(`${lastDay}T${v.end}`)
    if (v.allDay ? v.to < v.from : !(end > start)) return setProblem({ field: 'when', text: 'It ends before it starts.' })
    setProblem(null); setBusy(true)
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const when = { start: typeof start === 'string' ? start : start.toISOString(), end: typeof end === 'string' ? end : end.toISOString(), ...(v.allDay ? {} : { timeZone: zone }) }
    const f = first.current
    const timeChanged = (['allDay', 'from', 'to', 'start', 'end'] as const).some(k => v[k] !== f[k])
    const meToo = event?.attendees?.filter(a => a.self).map(a => a.email) ?? []
    const ok = event
      ? await googleAct('calendar.event.update', {
        calendarId, eventId: event.id, ...(v.title.trim() !== f.title ? { title: v.title.trim() } : {}), ...(timeChanged ? when : {}),
        ...(v.place !== f.place ? { location: v.place } : {}), ...(v.about !== f.about ? { description: v.about } : {}), ...(v.guests !== f.guests ? { attendees: [...meToo, ...guests] } : {}), ...(v.meet !== f.meet ? { meet: v.meet } : {}),
        notifyGuests: !!event.attendees?.some(a => !a.self),
      })
      : await googleAct('calendar.event.create', { calendarId: v.calendar, title: v.title.trim(), ...when, attendees: guests, ...(v.place ? { location: v.place } : {}), ...(v.about ? { description: v.about } : {}), ...(v.meet ? { meet: true } : {}) })
    setBusy(false)
    if (ok) onClose()
    else setProblem({ field: 'all', text: 'Google didn’t save it. Try again.' })
  }
  const html = !!event?.description && /<[a-z][^>]*>/i.test(event.description)
  return (
    <WindowForm name={v.title} title={event ? 'Change event' : 'New event'} description={event?.recurringEventId ? 'It repeats. Only this one changes.' : undefined} onSubmit={save}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>{event ? 'Save event' : v.guests.trim() ? 'Save and invite' : 'Save event'}</Button></>}>
      <div className="form-grid">
        <Field label="Title" required error={error('title')}><Input value={v.title} onChange={e => set({ title: e.target.value })} data-autofocus /></Field>
        <Field label="Starts" error={error('when')}><div className="g-when"><DateField label="Start day" value={v.from} onChange={d => d && set({ from: d, to: plusDays(d, Math.max(0, Math.round((noon(v.to).getTime() - noon(v.from).getTime()) / 86_400_000))) })} />{!v.allDay && <TimeField required size="m" label="Start time" value={v.start} onChange={start => {
          if (!start) return  // an event that isn't all day always has a start
          // Moving the start keeps the length, when it stays on the same day.
          const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
          const end = mins(v.end) + mins(start) - mins(v.start)
          set({ start, ...(v.from === v.to && end > 0 && end < 1440 ? { end: `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}` } : {}) })
        }} />}</div></Field>
        <Field label="Ends"><div className="g-when"><DateField label="End day" value={v.to} min={v.from} onChange={d => d && set({ to: d })} />{!v.allDay && <TimeField required size="m" label="End time" value={v.end} onChange={end => end && set({ end })} />}</div></Field>
        <div className="g-allday"><Checkbox checked={v.allDay} onChange={allDay => set({ allDay })} label="All day" /></div>
        {!event && writable.length > 1 && <Field label="Calendar"><Select value={v.calendar} options={writable.map(c => ({ value: c.id, label: nameOf(c), icon: <span className="g-cal-dot" style={{ '--cal': c.backgroundColor } as React.CSSProperties} /> }))} onChange={c => c && set({ calendar: c })} label="Calendar" /></Field>}
        <Field label="Where"><Input value={v.place} onChange={e => set({ place: e.target.value })} placeholder="A place or a link" /></Field>
        <div className="g-allday"><Checkbox checked={v.meet} onChange={meet => set({ meet })} label="Google Meet link" /></div>
        <Field label="Guests" error={error('guests')} hint="Guests get an email."><PeopleInput bare value={v.guests} onValue={guests => set({ guests })} placeholder="ana@example.com, bo@example.com" /></Field>
        {html ? <p className="hint-line"><span>Formatted description: edit it in Google Calendar.</span></p>
          : <Field label="Description"><TextArea rows={3} autosize value={v.about} onChange={e => set({ about: e.target.value })} /></Field>}
        {error('all') && <p className="notice red" role="alert">{error('all')}</p>}
      </div>
    </WindowForm>
  )
}
