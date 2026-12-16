import React from 'react'
import { CalendarDays, Mail, Video } from 'lucide-react'
import { allEvents, calendars, mailLabels, mailThreads, type CalEvent, type MailThread } from '../../core/google/api'
import { startOf } from '../../core/google/links'
import type { Task } from '../../core/model/schemas'
import { useGoogle, useGoogleData } from '../../app/google'
import { Section } from '../../app/Shell'
import { href, setParams } from '../../app/router'
import { ButtonLink, Pill } from '../../ui'
import { time } from './calendar-time'

type Meeting = CalEvent & { calendarId: string; color?: string }
export interface Today { events: Meeting[]; tomorrow: boolean; unread: number; mail: MailThread[] }

/** The rest of the person's day as Google has it: what is left of today's events (or tomorrow's first, once today is over), and unread mail. */
export function useToday(deadlineCalendar: string | null | undefined): Today | null {
  const google = useGoogle()
  const calendar = !!google?.services.includes('calendar'), gmail = !!google?.services.includes('gmail')
  const start = new Date(); start.setHours(0, 0, 0, 0)
  const day = start.toDateString()
  const events = useGoogleData<{ list: Meeting[]; tomorrow: boolean }>('calendar', calendar && deadlineCalendar !== undefined ? `today:${day}:${deadlineCalendar ?? ''}` : null, async () => {
    const shown = (await calendars()).filter(c => (c.selected || c.primary) && c.id !== deadlineCalendar)
    const read = async (from: Date, to: Date) => (await Promise.all(shown.map(c => allEvents(c.id, from.toISOString(), to.toISOString()).then(es => es.map(e => ({ ...e, calendarId: c.id, color: c.backgroundColor })), () => []))))
      .flat().filter(e => e.status !== 'cancelled' && !e.attendees?.some(a => a.self && a.responseStatus === 'declined')).sort((a, b) => startOf(a) - startOf(b))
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

/** Today, in one column: meetings, what is due, unread mail. */
export function TodaySection({ today, due }: { today: Today | null; due: { task: Task; label: string; late: boolean; open: string }[] }) {
  const events = today?.events ?? []
  if (!events.length && !due.length && !today?.unread) return null
  return (
    <Section title={today?.tomorrow && !due.length && !today.unread ? 'Tomorrow' : 'Today'}>
      <ul className="g-mini">
        {events.slice(0, 6).map(e => {
          const s = new Date(startOf(e))
          const now = Date.now() >= s.getTime()
          return (
            <li key={`${e.calendarId}${e.id}`}>
              <button type="button" onClick={() => setParams({ event: e.id, cal: e.calendarId })} style={{ '--cal': e.color } as React.CSSProperties}>
                <span className="g-mini-when">{e.start.dateTime ? <>{today?.tomorrow && <b>Tomorrow</b>}{now ? <b className="g-now-label">Now</b> : time(s)}</> : 'All day'}</span>
                <span className="g-mini-what"><span className="g-name">{e.summary || '(no title)'}</span>{e.location && <span className="faint g-name">{e.location}</span>}</span>
                {e.hangoutLink && <a className="g-mini-join" href={e.hangoutLink} target="_blank" rel="noreferrer" onClick={x => x.stopPropagation()} aria-label={`Join ${e.summary ?? 'the call'}`}><Video size={14} /></a>}
              </button>
            </li>
          )
        })}
        {due.map(({ task, label, late, open }) => (
          <li key={task.id}>
            <a href={open}>
              <span className="g-mini-when"><Pill tone={late ? 'red' : 'amber'}>{late ? 'Late' : 'Due'}</Pill></span>
              <span className="g-mini-what"><span className="g-name">{task.title}</span><span className="faint">{label}</span></span>
            </a>
          </li>
        ))}
        {!!today?.unread && <li className="g-mini-mail">
          <a href={href('google/gmail/inbox')}>
            <span className="g-mini-when"><Mail size={13} className="faint" aria-hidden="true" /><b>{today.unread}</b></span>
            <span className="g-mini-what"><span>{today.unread === 1 ? 'Unread email' : 'Unread emails'}</span><span className="faint g-name">{today.mail.map(m => m.subject || '(no subject)').join(' · ')}</span></span>
          </a>
        </li>}
      </ul>
      {events.length > 6 && <ButtonLink size="s" variant="quiet" href={href('google/calendar', { view: 'list' })} icon={<CalendarDays size={13} />}>{events.length - 6} more today</ButtonLink>}
    </Section>
  )
}
