import { allEvents, calendars, mailLabels, mailThreads, type CalEvent, type MailThread } from '@devflow/core/google/api'
import { startOf } from '@devflow/core/google/links'
import { useGoogle, useGoogleData } from '../google/google'

export type Meeting = CalEvent & { calendarId: string; color?: string }
export interface Today { events: Meeting[]; tomorrow: boolean; unread: number; mail: MailThread[] }

/** The events between two moments in the calendars the person shows in Google, without DevFlow's own calendar and what they declined. */
export async function eventsBetween(from: Date, to: Date, deadlineCalendar: string | null): Promise<Meeting[]> {
  const shown = (await calendars()).filter(c => (c.selected || c.primary) && c.id !== deadlineCalendar)
  return (await Promise.all(shown.map(c => allEvents(c.id, from.toISOString(), to.toISOString()).then(es => es.map(e => ({ ...e, calendarId: c.id, color: c.backgroundColor })), () => []))))
    .flat().filter(e => e.status !== 'cancelled' && !e.attendees?.some(a => a.self && a.responseStatus === 'declined')).sort((a, b) => startOf(a) - startOf(b))
}

/** The rest of the person's day as Google has it: what is left of today's events (or tomorrow's first, once today is over), and unread mail. */
export function useToday(deadlineCalendar: string | null | undefined): Today | null {
  const google = useGoogle()
  const calendar = !!google?.services.includes('calendar'), gmail = !!google?.services.includes('gmail')
  const start = new Date(); start.setHours(0, 0, 0, 0)
  const day = start.toDateString()
  const events = useGoogleData<{ list: Meeting[]; tomorrow: boolean }>('calendar', calendar && deadlineCalendar !== undefined ? `today:${day}:${deadlineCalendar ?? ''}` : null, async () => {
    const read = (from: Date, to: Date) => eventsBetween(from, to, deadlineCalendar ?? null)
    const end = new Date(start.getTime() + 86_400_000)
    const left = (await read(start, end)).filter(e => Date.parse(e.end.dateTime ?? `${e.end.date}T00:00:00`) > Date.now())
    if (left.length) return { list: left, tomorrow: false }
    const next = (await read(end, new Date(end.getTime() + 86_400_000))).filter(e => e.start.dateTime)
    return { list: next.slice(0, 1), tomorrow: true }
  })
  const mail = useGoogleData<{ unread: number; list: MailThread[] }>('gmail', gmail ? 'today:mail' : null, async () => {
    const [labels, list] = await Promise.all([mailLabels(), mailThreads({ label: 'INBOX', text: 'is:unread', limit: 3 })])
    return { unread: labels.find(l => l.id === 'INBOX')?.threadsUnread ?? list.threads.length, list: list.threads }
  })
  if (!calendar && !gmail) return null
  return { events: events.data?.list ?? [], tomorrow: !!events.data?.tomorrow, unread: mail.data?.unread ?? 0, mail: mail.data?.list ?? [] }
}
