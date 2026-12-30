import { GoogleError } from '../auth'
import { call, q, patient } from './call'

/* ── Calendar ── */

const CAL = 'https://www.googleapis.com/calendar/v3'
export interface CalEvent { id: string; iCalUID?: string; recurrence?: string[]; originalStartTime?: { date?: string; dateTime?: string; timeZone?: string }; updated?: string; extendedProperties?: { private?: Record<string, string> }; summary?: string; description?: string; location?: string; start: { date?: string; dateTime?: string; timeZone?: string }; end: { date?: string; dateTime?: string; timeZone?: string }; htmlLink?: string; attendees?: { email: string; displayName?: string; self?: boolean; organizer?: boolean; responseStatus?: string }[]; status?: string; hangoutLink?: string; recurringEventId?: string; organizer?: { email?: string; displayName?: string; self?: boolean }; guestsCanModify?: boolean; conferenceData?: { createRequest?: { requestId: string; conferenceSolutionKey: { type: 'hangoutsMeet' } } } | null }
/** Asks Google for a new Meet link on an event. */
export const newMeet = (): Pick<CalEvent, 'conferenceData'> => ({ conferenceData: { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } } })
/** Without this Google leaves an event's video link as it was. */
const withMeet = (body: Partial<CalEvent>) => ('conferenceData' in body ? '&conferenceDataVersion=1' : '')
export interface Cal { id: string; summary: string; description?: string; summaryOverride?: string; primary?: boolean; selected?: boolean; accessRole: string; timeZone?: string; backgroundColor?: string }
export const calendars = () =>
  call<{ items: Cal[] }>('calendar', `${CAL}/users/me/calendarList?minAccessRole=reader`).then(r => r.items)
/** Every event in a span, however many pages that takes. */
export async function allEvents(calendarId: string, from: string, to: string): Promise<CalEvent[]> {
  const out: CalEvent[] = []
  let page: string | undefined
  do {
    const r = await call<{ items?: CalEvent[]; nextPageToken?: string }>('calendar', `${CAL}/calendars/${encodeURIComponent(calendarId)}/events?${q({ timeMin: from, timeMax: to, singleEvents: true, orderBy: 'startTime', maxResults: 250, pageToken: page })}`)
    out.push(...(r.items ?? []))
    page = r.nextPageToken
  } while (page && out.length < 2000)
  return out
}
/** All there is in a calendar: what repeats comes once with its rule, then the days of it that were changed or taken out. */
export async function allCalendarEvents(calendarId: string, signal?: AbortSignal): Promise<CalEvent[]> {
  const out: CalEvent[] = []
  let page: string | undefined
  do {
    signal?.throwIfAborted()
    const r = await patient(() => call<{ items?: CalEvent[]; nextPageToken?: string }>('calendar', `${CAL}/calendars/${encodeURIComponent(calendarId)}/events?${q({ singleEvents: false, maxResults: 2500, pageToken: page })}`))
    out.push(...(r.items ?? []))
    page = r.nextPageToken
  } while (page)
  return out
}
export const events = (calendarId: string, opts: { from: string; to: string; text?: string; limit?: number }) =>
  call<{ items: CalEvent[] }>('calendar', `${CAL}/calendars/${encodeURIComponent(calendarId)}/events?${q({ timeMin: opts.from, timeMax: opts.to, q: opts.text, singleEvents: true, orderBy: 'startTime', maxResults: opts.limit ?? 50 })}`).then(r => r.items)
/** Events DevFlow marked (extendedProperties.private): a project's meetings, a task's planned time, a deadline, a routine. With `value` null one that repeats comes once, not for each of its days. */
export async function eventsMarked(calendarId: string, key: string, value: string | null, opts: { from?: string; to?: string; limit?: number } = {}) {
  const out: CalEvent[] = []
  let page: string | undefined
  do {
    const r = await call<{ items?: CalEvent[]; nextPageToken?: string }>('calendar', `${CAL}/calendars/${encodeURIComponent(calendarId)}/events?${new URLSearchParams([
      // Google takes only name=value here; for "has this mark at all" every event is read and sorted below.
      ...(value === null ? [] : [['privateExtendedProperty', `${key}=${value}`]]), ['singleEvents', String(value !== null)], ['maxResults', String(Math.min(opts.limit ?? 250, 250))],
      ...(value === null ? [['showDeleted', 'false']] : [['orderBy', 'startTime']]), ...(opts.from ? [['timeMin', opts.from]] : []), ...(opts.to ? [['timeMax', opts.to]] : []), ...(page ? [['pageToken', page]] : []),
    ])}`)
    out.push(...(r.items ?? []).filter(e => value !== null || key in (e.extendedProperties?.private ?? {})))
    page = r.nextPageToken
  } while (page && out.length < (opts.limit ?? 2000))
  return out.filter(e => e.status !== 'cancelled')
}
/** A calendar of DevFlow's own (needs calendar.app.created): DevFlow may make and change it, and nothing else. */
export const calendarCreate = (summary: string, description: string) => call<Cal>('calendar', `${CAL}/calendars`, { method: 'POST', json: { summary, description } })
export const calendarRename = (id: string, summary: string) => call<Cal>('calendar', `${CAL}/calendars/${encodeURIComponent(id)}`, { method: 'PATCH', json: { summary } })
export const calendarExists = (id: string) => call<Cal>('calendar', `${CAL}/calendars/${encodeURIComponent(id)}`).then(() => true, e => { if ((e as GoogleError).status === 404) return false; throw e })
/** Quiet: for DevFlow's own calendar, where nobody is invited. */
export const eventPut = (calendarId: string, body: Partial<CalEvent>, id?: string) =>
  call<CalEvent>('calendar', `${CAL}/calendars/${encodeURIComponent(calendarId)}/events${id ? `/${encodeURIComponent(id)}` : ''}?sendUpdates=none`, { method: id ? 'PATCH' : 'POST', json: body })
export const eventRemove = (calendarId: string, id: string) => call('calendar', `${CAL}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(id)}?sendUpdates=none`, { method: 'DELETE' })
export const eventGet = (calendarId: string, id: string) => call<CalEvent>('calendar', `${CAL}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(id)}`)
/** Guests get Google's invitation and update emails, as they would from Google Calendar. */
export const eventCreate = (calendarId: string, body: Partial<CalEvent>) => call<CalEvent>('calendar', `${CAL}/calendars/${encodeURIComponent(calendarId)}/events?sendUpdates=all${withMeet(body)}`, { method: 'POST', json: body })
/** `notify` sends the guests an email about it. */
export const eventUpdate = (calendarId: string, id: string, body: Partial<CalEvent>, notify = false) => call<CalEvent>('calendar', `${CAL}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(id)}?sendUpdates=${notify ? 'all' : 'none'}${withMeet(body)}`, { method: 'PATCH', json: body })
export const eventDelete = (calendarId: string, id: string) => call('calendar', `${CAL}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(id)}?sendUpdates=all`, { method: 'DELETE' })
