import { useMemo, useState } from 'react'
import { ArrowUpRight, Check, CheckSquare, Clock, Download, HelpCircle, MapPin, MapPinned, Pencil, Repeat, Trash2, Users, Video, X } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@devflow/core/database/db'
import { EVENT_TASK } from '@devflow/core/google/links'
import { eventGet, type CalEvent } from '@devflow/core/google/api'
import { EVENT_FORMATS } from '@devflow/kit/downloads/formats'
import { downloadEvents } from '@devflow/kit/downloads/downloads'
import { confirmAction } from '@devflow/kit/forms/FormDialog'
import { googleAct, useGoogleData } from '@devflow/kit/google/google'
import { copyGoogleLocation, placeHref } from '@devflow/kit/data/hooks'
import { href } from '@devflow/kit/routing/router'
import { onPhone } from '@devflow/kit/routing/surface'
import { Button, ButtonLink, Ghost, IconButton, Menu, Pill, WindowPanel, useWindow } from '@devflow/ui'
import { time, toEntry, whenText } from '@devflow/kit/calendar/time'
import { color } from '@devflow/kit/calendar/Grid'
import { Trouble } from '@devflow/kit/google/connect'
import { readingHtml, textHtml } from '../mailHtml'
import { EVENT } from '../samples'
import { InDevflow } from '../links-ui'
import { useCalendars, canWrite, nameOf } from './data'
import { eventForm } from './EventForm'

/* ── One event ── */

const ANSWERS = [{ value: 'accepted', label: 'Yes', icon: <Check size={13} /> }, { value: 'tentative', label: 'Maybe', icon: <HelpCircle size={13} /> }, { value: 'declined', label: 'No', icon: <X size={13} /> }] as const
const STATUS: Record<string, { label: string; tone?: 'green' | 'amber' | 'red' }> = { accepted: { label: 'Yes', tone: 'green' }, tentative: { label: 'Maybe', tone: 'amber' }, declined: { label: 'No', tone: 'red' }, needsAction: { label: 'No answer' } }
const webUrl = (s: string) => (/^https?:\/\/\S+$/i.test(s.trim()) ? s.trim() : null)
/** A web address as people say it: the site and the start of the path, not the whole tracking string. */
export function shortUrl(u: string, max = 36) {
  try {
    const url = new URL(u)
    const path = url.pathname === '/' ? '' : url.pathname.replace(/\/$/, '')
    const s = `${url.host.replace(/^www\./, '')}${path}`
    return s.length > max ? `${s.slice(0, max - 1)}…` : s
  } catch { return u }
}
const MEETING = /(meet\.google\.com|zoom\.us|teams\.microsoft\.com|teams\.live\.com|webex\.com|whereby\.com|gotomeeting\.com|\/meet\/|\/join\/|\/j\/)/i
/** The link to join it: Meet's own, a video link in the place, or one the description offers. */
function meetingLink(e: CalEvent) {
  if (e.hangoutLink) return e.hangoutLink
  const place = e.location && webUrl(e.location)
  if (place && MEETING.test(place)) return place
  const said = e.description?.match(/https?:\/\/[^\s<>"')\]]+/g)?.find(u => MEETING.test(u))
  return said ?? null
}
/** The description with its bare links shortened; the full address stays on the link and in its tooltip. */
function tidyLinks(html: string) {
  const box = document.createElement('div')
  box.innerHTML = html
  for (const a of box.querySelectorAll('a[href]')) {
    const text = a.textContent?.trim() ?? ''
    if (/^https?:\/\//i.test(text)) { a.setAttribute('title', text); a.textContent = shortUrl(text, 44) }
  }
  return box.innerHTML
}
const minutes = (a: Date, b: Date) => { const m = Math.round((b.getTime() - a.getTime()) / 60_000); return m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h` }

/** An event in the side sheet: when, where, who, and what can be done with it. */
export function EventDetail({ calendarId, id }: { calendarId: string; id: string }) {
  const { close } = useWindow()
  const { data: read, error, reload, patch } = useGoogleData<CalEvent>('calendar', `event:${calendarId}:${id}`, () => eventGet(calendarId, id))
  const cals = useCalendars().data, e = read ?? EVENT
  const [answering, setAnswering] = useState<string | null>(null)
  const marks = e.extendedProperties?.private ?? {}
  const forTask = useLiveQuery(async () => (marks[EVENT_TASK] ? (await db.tasks.get(marks[EVENT_TASK])) ?? null : null), [marks[EVENT_TASK]])
  const about = useMemo(() => (e.description ? tidyLinks(/<[a-z][^>]*>/i.test(e.description) ? readingHtml(e.description).html : textHtml(e.description)) : ''), [e.description])
  if (!read && error) return <WindowPanel label="Event" header={<span className="muted">Event</span>}><Trouble error={error} service="calendar" retry={reload} /></WindowPanel>
  const cal = cals?.find(c => c.id === calendarId || (calendarId === 'primary' && c.primary))
  const entry = toEntry(e, { id: calendarId, backgroundColor: cal?.backgroundColor })
  // On the phone it is to read.
  const phone = onPhone(), mine = !!cal && canWrite(cal) && !phone
  const me = e.attendees?.find(a => a.self)
  const others = e.attendees?.filter(a => !a.self) ?? []
  // Only the organiser (or guests they let) can change it for everyone.
  const canEdit = mine && (!e.organizer || e.organizer.self || e.guestsCanModify || !e.attendees?.length)
  const answer = async (response: string) => {
    setAnswering(response)
    if (await googleAct('calendar.event.respond', { calendarId, eventId: id, response })) patch(d => ({ ...d, attendees: d.attendees?.map(a => (a.self ? { ...a, responseStatus: response } : a)) }))
    setAnswering(null)
  }
  const remove = () => confirmAction(`Delete “${entry.title}”?`, [e.recurringEventId ? 'Only this one is deleted.' : 'Kept in Google’s trash for 30 days.', others.length ? 'The guests get an email.' : ''].join(' '), 'Delete event', async () => { if (await googleAct('calendar.event.delete', { calendarId, eventId: id })) close() })
  const notes = () => {
    const day = entry.start.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
    const who = e.attendees?.map(a => (a.self ? 'me' : a.displayName ?? a.email)) ?? []
    return { title: entry.title, body: `**${day}${entry.allDay ? '' : `, ${time(entry.start)} – ${time(entry.end)}`}**${who.length ? ` · with ${who.join(', ')}` : ''}\n\n## Notes\n\n\n## What we decided\n\n\n## Next steps\n\n` }
  }
  const task = () => ({ title: entry.title, description: `From the event on ${whenText(entry)}.${e.location ? `\nWhere: ${e.location}` : ''}` })
  const join = meetingLink(e)
  const placeUrl = e.location ? webUrl(e.location) : null
  const place = e.location && (placeUrl ?? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.location)}`)
  const showPlace = !!e.location && placeUrl !== join
  return (
    <WindowPanel label={read ? entry.title : 'Event'} header={!read ? <span className="muted">Event</span> : <><span className="g-cal-dot" style={color(entry)} /><span className="muted g-name">{cal ? nameOf(cal) : 'Event'}</span><span className="page-spacer" />
      {canEdit && <IconButton small label="Edit" onClick={() => cals && eventForm({ event: e, calendarId, calendars: cals })}><Pencil size={15} /></IconButton>}
      {mine && <IconButton small label="Delete" onClick={remove}><Trash2 size={15} /></IconButton>}
      {!phone && <Menu label="Download as" placement="bottom-end" items={EVENT_FORMATS} onPick={as => void downloadEvents([e], as)} trigger={p => <IconButton small label="Download" {...p}><Download size={15} /></IconButton>} />}
      {!phone && <IconButton small label="Copy location for AI" onClick={() => void copyGoogleLocation({ kind: 'event', id, calendarId, calendar: cal ? nameOf(cal) : undefined, title: entry.title, start: e.start.dateTime ?? e.start.date ?? '', end: e.end.dateTime ?? e.end.date ?? '', url: e.htmlLink })}><MapPinned size={15} /></IconButton>}
      {e.htmlLink && <ButtonLink size="s" variant="ghost" className="icon" href={e.htmlLink} target="_blank" rel="noreferrer" aria-label="Open in Google Calendar" title="Open in Google Calendar" icon={<ArrowUpRight size={15} />} />}</>}>
      <Ghost on={!read}>
      <h2 className="g-event-title" data-declined={entry.declined || undefined}>{entry.title}</h2>
      <ul className="g-facts">
        <li><Clock size={15} /><span>{whenText(entry)}{!entry.allDay && <span className="faint"> · {minutes(entry.start, entry.end)}</span>}</span></li>
        {e.recurringEventId && <li><Repeat size={15} /><span className="muted">Changes apply to this one only.</span></li>}
        {showPlace && <li><MapPin size={15} /><a href={place!} target="_blank" rel="noreferrer" title={e.location}>{placeUrl ? shortUrl(placeUrl, 44) : e.location}</a></li>}
        {forTask && <li><CheckSquare size={15} /><span>Time for <a href={href(placeHref(forTask.projectId, 'tasks'), { task: forTask.id })}>{forTask.title}</a></span></li>}
      </ul>
      {join && <div className="g-join"><ButtonLink variant="primary" href={join} target="_blank" rel="noreferrer" icon={<Video size={14} />}>{e.hangoutLink ? 'Join with Google Meet' : 'Join the meeting'}</ButtonLink><span className="faint g-name" title={join}>{shortUrl(join)}</span></div>}
      {!phone && <InDevflow from={{ kind: 'event', id, calendarId, title: entry.title }} notes={notes} task={task} />}
      {me && mine && !e.organizer?.self && (
        <section className="g-answer"><h3 className="label">Are you going?</h3>
          <div>{ANSWERS.map(a => <Button key={a.value} size="s" icon={a.icon} variant={me.responseStatus === a.value ? 'primary' : undefined} aria-pressed={me.responseStatus === a.value} loading={answering === a.value} disabled={!!answering} onClick={() => answer(a.value)}>{a.label}</Button>)}</div></section>
      )}
      {others.length > 0 && (
        <section className="g-guests"><h3 className="label"><Users size={12} /> {e.attendees!.length === 1 ? '1 guest' : `${e.attendees!.length} guests`}</h3>
          <ul>{e.attendees!.map(a => { const s = STATUS[a.responseStatus ?? 'needsAction']; return <li key={a.email}><span className="g-name" title={a.email}>{a.self ? 'You' : a.displayName ?? a.email}{a.organizer && <span className="faint"> · organiser</span>}</span><Pill tone={s?.tone} outline={!s?.tone}>{s?.label}</Pill></li> })}</ul></section>
      )}
      {about && <section className="g-about"><h3 className="label">Description</h3><div className="mail-read" dangerouslySetInnerHTML={{ __html: about }} /></section>}
      </Ghost>
    </WindowPanel>
  )
}
