import React from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarDays, CheckSquare, Mail, StickyNote, X, Download } from 'lucide-react'
import { downloadEvents, downloadMail } from '@devflow/kit/downloads/downloads'
import { EVENT_FORMATS, mailFormats } from '@devflow/kit/downloads/formats'
import { db } from '@devflow/core/database/db'
import { calendars, eventGet, threadSummary, type CalEvent, type MailThread } from '@devflow/core/google/api'
import { startOf, refShown } from '@devflow/core/google/links'
import { isLive, taskKey } from '@devflow/core/model/plan'
import type { GoogleRef, Note, Project, Task } from '@devflow/core/model/schemas'
import { todayIso } from '@devflow/kit/data/format'
import { googleAct, useGoogle, useGoogleData } from '@devflow/kit/google/google'
import { act, placeHref, projectHref } from '@devflow/kit/data/hooks'
import { Section } from '@devflow/kit/layout/Section'
import { isOn } from '@devflow/core/modules/flags'
import { href, setParams } from '@devflow/kit/routing/router'
import { Avatar, ButtonLink, EmptyState, Ghost, IconButton, useTicks } from '@devflow/ui'
import { isoDay, time } from '@devflow/kit/calendar/time'

type LiveEvent = CalEvent & { color?: string; calendar?: string }
interface Item { ref: GoogleRef; event?: LiveEvent; mail?: MailThread; gone: boolean; loading: boolean }
type Made = Map<string, { tasks: Task[]; notes: Note[] }>

const endOf = (e: CalEvent) => Date.parse(e.end.dateTime ?? `${e.end.date}T00:00:00`)

/** A project's calendar events and conversations, as Google has them now (or by their saved titles), and what was made from each. */
function useProjectGoogle(project: Project) {
  const google = useGoogle()
  const onCal = !!google?.services.includes('calendar'), onMail = !!google?.services.includes('gmail')
  const refs = (project.google ?? []).filter(refShown) // projects from before Google have none
  const eventRefs = refs.filter(r => r.kind === 'event'), mailRefs = refs.filter(r => r.kind === 'mail')
  const events = useGoogleData<Item[]>('calendar', onCal && eventRefs.length ? `project-events:${eventRefs.map(r => r.id).join()}` : null, async () => {
    const cals = await calendars().catch(() => [])
    const cal = (id: string) => cals.find(c => c.id === id || (id === 'primary' && c.primary))
    return Promise.all(eventRefs.map(ref => eventGet(ref.calendarId ?? 'primary', ref.id).then(
      e => { const c = cal(ref.calendarId ?? 'primary'); return { ref, event: { ...e, color: c?.backgroundColor, calendar: c ? c.summaryOverride ?? c.summary : undefined }, gone: e.status === 'cancelled', loading: false } },
      () => ({ ref, gone: true, loading: false }))))
  })
  const mail = useGoogleData<Item[]>('gmail', onMail && mailRefs.length ? `project-mail:${mailRefs.map(r => r.id).join()}` : null, () =>
    Promise.all(mailRefs.map(ref => threadSummary(ref.id).then(t => ({ ref, mail: t, gone: false, loading: false }), () => ({ ref, gone: true, loading: false })))))
  const made = useLiveQuery(async () => {
    const out: Made = new Map()
    const slot = (id: string) => { let s = out.get(id); if (!s) out.set(id, (s = { tasks: [], notes: [] })); return s }
    for (const t of await db.tasks.where('projectId').equals(project.id).toArray()) if (isLive(t)) for (const g of t.google ?? []) slot(g.id).tasks.push(t)
    if (isOn('notes')) for (const n of await db.notes.where('projectId').equals(project.id).toArray()) if (isLive(n)) for (const g of n.google ?? []) slot(g.id).notes.push(n)
    return out
  }, [project.id]) ?? new Map()
  const now = Date.now()
  const eventItems: Item[] = events.data ?? eventRefs.map(ref => ({ ref, gone: false, loading: onCal }))
  const coming = eventItems.filter(i => !i.event || i.gone || endOf(i.event) > now).sort((a, b) => (a.event ? startOf(a.event) : Infinity) - (b.event ? startOf(b.event) : Infinity))
  const earlier = eventItems.filter(i => i.event && !i.gone && endOf(i.event) <= now).sort((a, b) => startOf(b.event!) - startOf(a.event!))
  const mailItems = (mail.data ?? mailRefs.map((ref): Item => ({ ref, gone: false, loading: onMail }))).sort((a, b) => (b.mail?.date ?? 0) - (a.mail?.date ?? 0))
  return { google, onCal, onMail, coming, earlier, mail: mailItems, made, count: eventRefs.length + mailRefs.length }
}

/** On the Overview: what is coming up in the calendar and the newest mail, with the way to all of it. */
export function ProjectGoogle({ project }: { project: Project }) {
  const g = useProjectGoogle(project)
  if (!g.google || !g.count) return null
  const soon = g.coming.filter(i => !i.event || startOf(i.event) < Date.now() + 14 * 86_400_000).slice(0, 4)
  const all = <ButtonLink size="s" variant="quiet" href={href(projectHref(project, 'google'))}>See all</ButtonLink>
  return <>
    {soon.length > 0 && <Section title="Calendar" hint="The next two weeks." actions={all}><ItemList project={project} items={soon} made={g.made} /></Section>}
    {g.mail.length > 0 && <Section title="Mail" actions={soon.length ? undefined : all}><ItemList project={project} items={g.mail.slice(0, 4)} made={g.made} /></Section>}
  </>
}

/** The project's Google tab: every calendar event and conversation put in it, and what came of each. */
export function ProjectGoogleTab({ project }: { project: Project }) {
  const g = useProjectGoogle(project)
  const remove = (i: Item) => (i.ref.kind === 'mail' && g.onMail
    ? googleAct('gmail.project', { threadIds: [i.ref.id], projectId: project.id, remove: true })
    : act('project.google.unlink', { id: project.id, ref: { kind: i.ref.kind, id: i.ref.id } }))
  const ticks = useTicks<Item>({ loading: [...g.coming, ...g.earlier, ...g.mail].some(i => i.loading), items: [...g.coming, ...g.earlier, ...g.mail].filter(i => !i.loading), idOf: i => `${i.ref.kind}:${i.ref.id}`, noun: ['item', 'items'], actions: rows => {
    const mail = rows.filter(i => i.mail && !i.gone).map(i => i.ref.id), dates = rows.flatMap(i => (i.event && !i.gone ? [i.event] : []))
    return [
      ...(mail.length || dates.length ? [{ id: 'download', label: 'Download', icon: <Download size={15} />, formats: !dates.length ? mailFormats() : !mail.length ? EVENT_FORMATS : undefined, run: async (_: Item[], clear: () => void, as?: string) => {
        const got = [!mail.length || await downloadMail(`${project.name} mail`, mail, as), !dates.length || await downloadEvents(dates, as)]
        if (got.every(Boolean)) clear()
      } }] : []),
      { id: 'out', label: 'Take out of the project', icon: <X size={15} />, run: async (some: Item[], clear: () => void) => { for (const i of some) await remove(i); clear() } },
    ]
  } })
  if (!g.count) {
    return (
      <EmptyState art="link" title="Nothing from Google yet" actions={<>
        {g.onMail && <ButtonLink href={href('google/gmail')} icon={<Mail size={14} />}>Open Gmail</ButtonLink>}
        {g.onCal && <ButtonLink href={href('google/calendar')} icon={<CalendarDays size={14} />}>Open Calendar</ButtonLink>}
        {!g.google && <ButtonLink variant="primary" href={href('settings/connections')}>Connect Google</ButtonLink>}</>}>
        Choose “Add to project” on an email or event.
      </EmptyState>
    )
  }
  const missing = [!g.onCal && g.coming.length + g.earlier.length > 0 && 'Calendar', !g.onMail && g.mail.length > 0 && 'Gmail'].filter(Boolean)
  const events = g.coming.length + g.earlier.length
  return (
    <div className="stack">
      {missing.length > 0 && <p className="notice">Connect {missing.join(' and ')} in <a href={href('settings/connections')}>Settings → Connections</a> to see the latest.</p>}
      {events > 0 && <Section title="Calendar" count={events} actions={ticks.all}>
        {g.coming.length > 0 && <ItemList box={ticks.box} project={project} items={g.coming} made={g.made} onRemove={remove} />}
        {g.earlier.length > 0 && <><h3 className="gi-group">Earlier</h3><ItemList box={ticks.box} project={project} items={g.earlier} made={g.made} onRemove={remove} /></>}
      </Section>}
      {g.mail.length > 0 && <Section title="Mail" count={g.mail.length} actions={!events && ticks.all}><ItemList box={ticks.box} project={project} items={g.mail} made={g.made} onRemove={remove} /></Section>}
      {ticks.dock}
    </div>
  )
}

function ItemList({ items, project, made, onRemove, box }: { box?: (i: Item) => React.ReactNode; items: Item[]; project: Project; made: Made; onRemove?: (i: Item) => void }) {
  return <Ghost on={items.every(i => i.loading)}><ul className="gi-list">{items.map(i => <GoogleItem key={i.ref.id} box={box?.(i)} item={i} project={project} made={made.get(i.ref.id)} onRemove={onRemove && (() => void onRemove(i))} />)}</ul></Ghost>
}

const MONTH = (d: Date) => d.toLocaleDateString(undefined, { month: 'short' })
const sameDay = (a: Date, b: Date) => isoDay(a) === isoDay(b)
function eventWhen(e: CalEvent) {
  const s = new Date(startOf(e)), end = new Date(endOf(e))
  if (!e.start.dateTime) {
    const last = new Date(end.getTime() - 86_400_000)
    return sameDay(s, last) ? 'All day' : `All day, until ${last.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
  }
  return `${time(s)} – ${time(end)}`
}
function mailWhen(ms: number) {
  const d = new Date(ms)
  return isoDay(d) === todayIso() ? time(d) : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) })
}

/** One event or conversation: a date tile or the sender, what it is, and the tasks and notes that came of it. */
function GoogleItem({ item: { ref, event, mail, gone }, project, made, onRemove, box }: { box?: React.ReactNode; item: Item; project: Project; made?: { tasks: Task[]; notes: Note[] }; onRemove?: () => void }) {
  const title = event?.summary || mail?.subject || ref.title
  const sender = mail ? mail.people.find(p => p !== 'me') ?? mail.people[0] : undefined
  const start = event ? new Date(startOf(event)) : null
  const past = !!event && endOf(event) <= Date.now()
  const sub = gone ? (ref.kind === 'mail' ? 'No longer in Gmail' : 'No longer in the calendar')
    : event ? [eventWhen(event), event.calendar, event.attendees?.length ? `${event.attendees.length} ${event.attendees.length === 1 ? 'guest' : 'guests'}` : null].filter(Boolean).join(' · ')
      : mail ? [mail.people.join(', '), mailWhen(mail.date)].join(' · ') : ref.kind === 'mail' ? 'Email' : 'Calendar event'
  const open = ref.kind === 'mail'
    ? <button type="button" className="gi-open" onClick={() => setParams({ mail: ref.id })} aria-label={`Open ${title}`} />
    : <button type="button" className="gi-open" onClick={() => setParams({ event: ref.id, cal: ref.calendarId ?? 'primary' })} aria-label={`Open ${title}`} />
  const tasks = made?.tasks ?? [], notes = made?.notes ?? []
  return (
    <li className="gi" data-unread={mail?.unread || undefined} data-box={!!box || undefined} data-gone={gone || undefined} data-past={past || undefined}>
      {open}
      {box}
      <span className="gi-lead" aria-hidden="true">
        {ref.kind === 'event'
          ? <span className="gi-date" data-today={start && isoDay(start) === todayIso() ? true : undefined} style={{ '--cal': event?.color ?? 'var(--text-faint)' } as React.CSSProperties}>
            {start ? <><small>{MONTH(start)}</small><b>{start.getDate()}</b></> : <CalendarDays size={16} />}</span>
          : sender ? <Avatar login={null} name={sender} size="l" /> : <span className="gi-date"><Mail size={16} /></span>}
      </span>
      <span className="gi-main">
        <span className="gi-title">{title}</span>
        <span className="gi-sub">{sub}</span>
      </span>
      {(tasks.length > 0 || notes.length > 0) && <span className="gi-made">
        {tasks.slice(0, 2).map(t => <a key={t.id} className="gi-chip" href={href(placeHref(t.projectId, 'tasks'), { task: t.id })} title={t.title}><CheckSquare size={12} /><span className="gi-key">{t.number ? taskKey(t, project) : t.title}</span></a>)}
        {notes.slice(0, 1).map(n => <a key={n.id} className="gi-chip" href={href(placeHref(n.projectId, 'notes'), { note: n.id })} title={n.title || 'Note'}><StickyNote size={12} /><span>{notes.length > 1 ? `${notes.length} notes` : 'Notes'}</span></a>)}
        {tasks.length > 2 && <span className="gi-chip gi-more">+{tasks.length - 2}</span>}
      </span>}
      {onRemove && <IconButton small className="gi-remove" label={`Take “${title}” out of the project`} onClick={onRemove}><X size={14} /></IconButton>}
    </li>
  )
}
