import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, CalendarDays, Check, CheckSquare, Circle, Milestone as MilestoneIcon, ChevronLeft, ChevronRight, Clock, FolderKanban, GripVertical, HelpCircle, ListFilter, MapPin, MapPinned, NotebookPen, Pencil, Plus, Repeat, Trash2, Users, Video, X } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../database/db'
import { isClosed, isLive, taskKey } from '../../core/model/plan'
import type { Project } from '../../core/model/schemas'
import { EVENT_TASK } from '../../core/google/links'
import type { Note } from '../../core/model/schemas'
import { allEvents, calendars, eventGet, type Cal, type CalEvent } from '../../core/google/api'
import type { GoogleAccount } from '../../core/google/auth'
import { confirmAction } from '../../app/FormDialog'
import { todayIso, useNow } from '../../app/format'
import { googleAct, useGoogleData } from '../../app/google'
import { act, copyGoogleLocation, placeHref, projectHref, useMedia, useProjects } from '../../app/hooks'
import { href, setParams, useRoute } from '../../app/router'
import { useUi } from '../../app/state'
import { Page } from '../../app/Shell'
import { Button, ButtonLink, Calendar, Checkbox, DateField, Ghost, TimeField, EmptyState, Field, IconButton, Input, Pill, Popover, ScrollArea, Segmented, Select, WindowPanel, TextArea, WindowForm, windowKind, useWindow } from '../../ui'
import { clock, daysFrom, isoDay, lanes, monthDays, noon, onDay, plusDays, plusMonths, startOfWeek, time, toEntry, whenText, type Entry } from './calendar-time'
import { AgentNote, Reload, Trouble } from './Google'
import { readingHtml, textHtml } from './mailHtml'
import { CALS, entries, EVENT } from './samples'
import { PeopleInput } from './PeopleInput'
import { DeadlineSwitch, InDevflow, useDeadlineCalendarId, usePlannable } from './links-ui'

type View = 'month' | 'week' | 'list'
const HIDDEN_KEY = 'devflow-google-calendars'
const VIEW_KEY = 'devflow-calendar-view'
const VIEWS: View[] = ['month', 'week', 'list']
const asView = (v: string | null) => VIEWS.find(x => x === v)
const readHidden = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '{}') } catch { return {} } }
const nameOf = (c: Cal) => c.summaryOverride ?? c.summary
const canWrite = (c: Cal) => c.accessRole === 'owner' || c.accessRole === 'writer'
const useCalendars = () => useGoogleData<Cal[]>('calendar', 'calendars', async () => (await calendars()).sort((a, b) => Number(!!b.primary) - Number(!!a.primary) || Number(canWrite(b)) - Number(canWrite(a)) || nameOf(a).localeCompare(nameOf(b))))
/** Due dates and target dates from DevFlow itself: a layer of their own, kept apart from Google's calendars. */
const DEVFLOW = 'devflow'
const DEVFLOW_COLOR = 'oklch(0.53 0.17 var(--accent-hue))'
const open = (e: Entry) => (e.calendarId === 'devflow:task' ? setParams({ task: e.id, event: null, cal: null }) : e.calendarId === 'devflow:milestone' ? setParams({ milestone: e.id, event: null, cal: null }) : setParams({ event: e.id, cal: e.calendarId }))
function useDeadlines(from: string, to: string, shown: boolean): Entry[] {
  return useLiveQuery(async () => {
    if (!shown) return []
    const projects = new Map((await db.projects.toArray()).filter(isLive).map(p => [p.id, p]))
    const at = (day: string) => new Date(`${day}T00:00:00`)
    const today = isoDay(new Date())
    const entry = (id: string, kind: 'task' | 'milestone', title: string, day: string, project?: Project, key?: string): Entry => ({ key: `${kind}|${id}`, id, calendarId: `devflow:${kind}`, color: DEVFLOW_COLOR, title, allDay: true, start: at(day), end: at(plusDays(day, 1)), from: day, to: day, declined: false,
      devflow: { kind, key, project: project?.name, late: day < today } })
    const tasks = (await db.tasks.toArray()).filter(t => isLive(t) && !isClosed(t) && t.dueDate && t.dueDate >= from && t.dueDate < to && (!t.projectId || projects.has(t.projectId)))
    const milestones = (await db.milestones.toArray()).filter(m => isLive(m) && !m.completedAt && m.targetDate && m.targetDate >= from && m.targetDate < to && projects.has(m.projectId))
    return [
      ...tasks.map(t => { const p = t.projectId ? projects.get(t.projectId) : undefined; return entry(t.id, 'task', t.title, t.dueDate!, p, p ? taskKey(t, p) : undefined) }),
      ...milestones.map(m => entry(m.id, 'milestone', m.title, m.targetDate!, projects.get(m.projectId))),
    ]
  }, [from, to, shown]) ?? []
}
type Draft = { day: string; hour?: number }

/** Google Calendar: every calendar of the account, by month, week or as a list. ?view=, ?on=<day>, ?event=<id>&cal=<id>. */
export function CalendarPage({ google }: { google: GoogleAccount }) {
  const { params } = useRoute()
  const narrow = useMedia('(max-width: 56rem)')
  const view = asView(params.get('view')) ?? asView(localStorage.getItem(VIEW_KEY)) ?? (narrow ? 'list' : 'month')
  const on = /^\d{4}-\d{2}-\d{2}$/.test(params.get('on') ?? '') ? params.get('on')! : todayIso()
  const show = (next: { view?: View; on?: string }) => setParams({ view: next.view ?? view, on: next.on ?? on, event: null, cal: null })
  const all = useCalendars()
  // DevFlow's own calendar in Google holds the same dates as the layer below: shown once.
  const ownCal = useDeadlineCalendarId()
  const cals = { ...all, data: all.data?.filter(c => c.id !== ownCal) }
  // What Google Calendar itself shows, until the person ticks something else here.
  const [choice, setChoice] = useState(readHidden)
  const shownIds = cals.data?.filter(c => choice[c.id] ?? (c.selected || c.primary)).map(c => c.id) ?? []
  const toggle = (id: string, visible: boolean) => { const next = { ...choice, [id]: visible }; setChoice(next); localStorage.setItem(HIDDEN_KEY, JSON.stringify(next)) }
  const days = view === 'month' ? monthDays(on) : view === 'week' ? daysFrom(narrow ? on : startOfWeek(on), narrow ? 3 : 7) : daysFrom(on, 30)
  const from = days[0], to = plusDays(days[days.length - 1], 1)
  const events = useGoogleData<{ list: Entry[]; failed: string[] }>('calendar', cals.data ? `events:${from}:${to}:${shownIds.join()}` : null, async () => {
    const got = await Promise.allSettled(shownIds.map(async id => (await allEvents(id, new Date(`${from}T00:00:00`).toISOString(), new Date(`${to}T00:00:00`).toISOString())).filter(e => e.status !== 'cancelled').map(e => toEntry(e, cals.data!.find(c => c.id === id)!))))
    const bad = got.filter((r): r is PromiseRejectedResult => r.status === 'rejected')
    if (bad.length && bad.length === got.length) throw bad[0].reason
    return { list: got.flatMap(r => (r.status === 'fulfilled' ? r.value : [])), failed: shownIds.filter((_, i) => got[i].status === 'rejected').map(id => nameOf(cals.data!.find(c => c.id === id)!)) }
  })
  // Turning a page keeps the last events until the new ones are here; ones outside the new days aren't drawn anyway.
  const kept = useRef<{ from?: string; list: Entry[] }>({ list: [] })
  if (events.data) kept.current = { from, list: events.data.list }
  // Days never read yet: stand-ins in them. Ticking another calendar only adds to what is there.
  const waiting = !events.data && !cals.error && !events.error && kept.current.from !== from
  const deadlines = useDeadlines(from, to, choice[DEVFLOW] ?? true)
  const list = useMemo(() => (waiting ? entries(days) : [...(events.data?.list ?? kept.current.list.filter(e => shownIds.includes(e.calendarId))), ...deadlines]), [events.data, deadlines, waiting, from, view])
  const addAt = (draft: Draft) => { if (cals.data) eventForm({ draft, calendars: cals.data }) }
  const step = (n: number) => show({ on: view === 'month' ? plusMonths(`${on.slice(0, 8)}01`, n) : plusDays(on, n * (view === 'list' ? 30 : narrow ? 3 : 7)) })
  const label = view === 'month' ? noon(on).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    : `${noon(from).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${noon(days[days.length - 1]).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
  const error = cals.error ?? events.error
  const retry = () => { cals.reload(); events.reload() }
  const picker = (cals.data || !cals.error) && <Ghost on={!cals.data}><CalendarList list={cals.data ?? CALS} shown={shownIds} onToggle={toggle} devflow={choice[DEVFLOW] ?? true} /></Ghost>

  return (
    <Page title="Calendar" icon={CalendarDays} meta={<AgentNote google={google} service="calendar" />}
      views={<Segmented<View> size="s" label="View" value={view} onChange={v => { localStorage.setItem(VIEW_KEY, v); show({ view: v }) }} options={[{ value: 'month', label: 'Month' }, { value: 'week', label: narrow ? '3 days' : 'Week' }, { value: 'list', label: 'List' }]} />}
      actions={<><Reload loading={cals.loading || events.loading} onClick={retry} />
        <span className="g-cal-pop"><Popover label="Calendars" trigger={p => <Button icon={<ListFilter size={13} />} {...p}>Calendars</Button>}>{picker}</Popover></span>
        <Button variant="primary" icon={<Plus size={14} />} disabled={!cals.data} onClick={() => addAt({ day: on })}>New event</Button></>}>
      {error && <Trouble error={error} service="calendar" retry={retry} />}
      {!!events.data?.failed.length && <p className="notice amber">Couldn’t read {new Intl.ListFormat('en').format(events.data.failed)}. The other calendars are shown.</p>}
      <div className="g-cal">
        <ScrollArea as="aside" className="g-cal-side" innerClassName="g-cal-side-inner" aria-label="Days and calendars" focusable={false}>
          <Calendar label="Go to a day" value={on} onPick={d => show({ on: d })} />
          {picker}
        </ScrollArea>
        <div className="g-cal-main">
          <div className="g-cal-bar">
            <h2>{label}</h2>
            <IconButton small label="Earlier" onClick={() => step(-1)}><ChevronLeft size={16} /></IconButton>
            <IconButton small label="Later" onClick={() => step(1)}><ChevronRight size={16} /></IconButton>
            <Button size="s" onClick={() => show({ on: todayIso() })} disabled={on === todayIso()}>Today</Button>
          </div>
          <ScrollArea className="g-cal-days" innerClassName="g-cal-days-inner" aria-label={label} focusable={false}>
          {view === 'month' ? <Month waiting={waiting} days={days} month={on.slice(0, 7)} list={list} narrow={narrow} onAdd={day => addAt({ day })} onOpen={day => show({ view: narrow ? 'list' : 'week', on: day })} />
              : view === 'week' ? <Week waiting={waiting} days={days} list={list} onAdd={(day, hour) => addAt({ day, hour })} planning={!narrow} />
                : <Agenda days={days} list={list} waiting={waiting} onAdd={() => addAt({ day: on })} />}
          </ScrollArea>
        </div>
      </div>
    </Page>
  )
}

function CalendarList({ list, shown, onToggle, devflow }: { list: Cal[]; shown: string[]; onToggle: (id: string, on: boolean) => void; devflow: boolean }) {
  const group = (title: string, items: Cal[]) => items.length > 0 && (
    <section><h3 className="label">{title}</h3>{items.map(c => <div key={c.id} className="g-cal-tick" style={{ '--cal': c.backgroundColor } as React.CSSProperties}><Checkbox checked={shown.includes(c.id)} onChange={v => onToggle(c.id, v)} label={nameOf(c)} /></div>)}</section>
  )
  return <div className="g-cal-list"><section><h3 className="label">DevFlow</h3><div className="g-cal-tick" style={{ '--cal': DEVFLOW_COLOR } as React.CSSProperties}><Checkbox checked={devflow} onChange={v => onToggle(DEVFLOW, v)} label="Due dates" /></div><div className="g-cal-sub"><DeadlineSwitch /></div></section>{group('My calendars', list.filter(canWrite))}{group('Only to look at', list.filter(c => !canWrite(c)))}</div>
}

/** "9:30am", "2pm": a day in the month has little room. */
const shortTime = (d: Date) => time(d).replace(/^(\d+):00(?=\s?[ap])/i, '$1').replace(/\s?([AP])M$/i, (_, x) => `${x.toLowerCase()}m`)
const color = (e: Entry) => ({ '--cal': e.color }) as React.CSSProperties
/** What a DevFlow item is, in words: for hover and screen readers. */
const devflowWords = (e: Entry) => e.devflow && `${e.devflow.kind === 'task' ? 'Task' : 'Milestone'}${e.devflow.key ? ` ${e.devflow.key}` : ''} “${e.title}”${e.devflow.project ? ` in ${e.devflow.project}` : ''}, ${e.devflow.kind === 'task' ? 'due' : 'target'}${e.devflow.late ? ', late' : ''}`
/** The sign of a DevFlow item: a task's circle, a milestone's post. */
const DevflowMark = ({ e }: { e: Entry }) => <span className="g-df-mark" aria-hidden="true">{e.devflow!.kind === 'task' ? <Circle size={11} strokeWidth={2.4} /> : <MilestoneIcon size={12} />}</span>
function Chip({ e, day }: { e: Entry; day: string }) {
  const long = e.allDay || e.from !== e.to
  if (e.devflow) return (
    <button type="button" className="g-chip g-df" data-late={e.devflow.late || undefined} data-kind={e.devflow.kind} onClick={() => open(e)} title={devflowWords(e)} aria-label={devflowWords(e)}>
      <DevflowMark e={e} /><span className="g-chip-title">{e.title}</span>
    </button>
  )
  return (
    <button type="button" className="g-chip" data-long={long || undefined} data-declined={e.declined || undefined} style={color(e)} onClick={() => open(e)} aria-label={`${e.title}, ${whenText(e)}`}>
      {(!long || (!e.allDay && e.from === day)) && <span className="g-chip-time">{shortTime(e.start)}</span>}<span className="g-chip-title">{e.title}</span>
    </button>
  )
}

const ROOM = 4
function Month({ waiting, days, month, list, narrow, onAdd, onOpen }: { waiting: boolean; days: string[]; month: string; list: Entry[]; narrow: boolean; onAdd: (day: string) => void; onOpen: (day: string) => void }) {
  const today = todayIso()
  return (
    <div className="g-month" style={{ '--weeks': days.length / 7 } as React.CSSProperties}>
      {days.slice(0, 7).map(d => <div key={d} className="g-weekday" aria-hidden="true">{noon(d).toLocaleDateString(undefined, { weekday: narrow ? 'narrow' : 'short' })}</div>)}
      {days.map(d => {
        const here = onDay(list, d)
        const some = here.length > ROOM ? here.slice(0, ROOM - 1) : here
        const full = noon(d).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
        return (
          <section key={d} className="g-day" data-out={!d.startsWith(month) || undefined} data-today={d === today || undefined} aria-label={full}
            onClick={e => { if (e.target === e.currentTarget) (narrow ? onOpen : onAdd)(d) }}>
            <button type="button" className="g-day-num" aria-label={`Open ${full}`} onClick={() => onOpen(d)}>{Number(d.slice(8))}</button>
            <Ghost on={waiting} quiet>{narrow ? <span className="g-dots" aria-label={here.length ? `${here.length} events` : undefined}>{here.slice(0, 4).map(e => <i key={e.key} style={color(e)} />)}</span>
              : <>{some.map(e => <Chip key={e.key} e={e} day={d} />)}
                {here.length > some.length && <button type="button" className="g-day-more" onClick={() => onOpen(d)}>{here.length - some.length} more</button>}</>}</Ghost>
          </section>
        )
      })}
    </div>
  )
}

function Week({ waiting, days, list, onAdd, planning }: { waiting: boolean; days: string[]; list: Entry[]; onAdd: (day: string, hour: number) => void; planning: boolean }) {
  const [dropAt, setDropAt] = useState<string | null>(null)
  const plan = async (taskId: string, day: string, hour: number) => {
    setDropAt(null)
    await googleAct('calendar.block', { taskId, start: new Date(`${day}T${String(hour).padStart(2, '0')}:00:00`).toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
  }
  const now = new Date(useNow())
  const today = isoDay(now)
  const scroller = useRef<HTMLElement>(null)
  // Opens on the working day, not at midnight.
  useEffect(() => { const el = scroller.current; if (el) el.scrollTop = el.scrollHeight * (7.5 / 24) }, [])
  const long = (e: Entry) => e.allDay || e.end.getTime() - e.start.getTime() >= 86_400_000
  const top = days.map(d => onDay(list.filter(long), d))
  const cols = { gridTemplateColumns: `3.5rem repeat(${days.length}, minmax(0, 1fr))` }
  return (
    <>{planning && <Tray />}
    <div className="g-week">
      <div className="g-week-head" style={cols}><span />{days.map((d, i) => (
        <div key={d} data-today={d === today || undefined}>
          <span className="g-week-day">{noon(d).toLocaleDateString(undefined, { weekday: 'short' })} <b>{Number(d.slice(8))}</b></span>
          {top[i].map(e => <Chip key={e.key} e={e} day={d} />)}
        </div>))}</div>
      <ScrollArea className="g-week-scroll" scrollerRef={scroller as any} focusable={false}>
        <div className="g-week-grid" style={cols}>
          <div className="g-hours" aria-hidden="true">{Array.from({ length: 24 }, (_, h) => <span key={h}>{h ? new Date(2026, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric' }) : ''}</span>)}</div>
          {days.map(d => (
            <div key={d} className="g-week-col" data-today={d === today || undefined}>
              {Array.from({ length: 24 }, (_, h) => <button key={h} type="button" className="g-slot" tabIndex={-1} aria-label={`New event, ${noon(d).toLocaleDateString(undefined, { weekday: 'long' })} at ${h}:00`} onClick={() => onAdd(d, h)}
                data-drop={dropAt === `${d}|${h}` || undefined}
                onDragOver={e => { if (e.dataTransfer.types.includes(TASK_MIME)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setDropAt(`${d}|${h}`) } }}
                onDragLeave={() => setDropAt(x => (x === `${d}|${h}` ? null : x))}
                onDrop={e => { const id = e.dataTransfer.getData(TASK_MIME); if (id) { e.preventDefault(); void plan(id, d, h) } }} />)}
              <Ghost on={waiting} quiet>{lanes(onDay(list.filter(e => !long(e)), d), d).map(({ entry: e, top, height, lane, of }) => (
                <button key={e.key} type="button" className="g-block" data-short={height < 1 / 32 || undefined} data-declined={e.declined || undefined} onClick={() => open(e)} aria-label={`${e.title}, ${whenText(e)}`}
                  style={{ ...color(e), top: `${top * 100}%`, height: `calc(${height * 100}% - 2px)`, left: `${(lane / of) * 100}%`, width: `calc(${100 / of}% - 3px)` }}>
                  <strong>{e.title}</strong><span>{time(e.start)}{e.place ? ` · ${e.place}` : ''}</span>
                </button>
              ))}</Ghost>
              {d === today && <span className="g-now" aria-hidden="true" style={{ top: `${((now.getHours() * 60 + now.getMinutes()) / 1440) * 100}%` }} />}
            </div>
          ))}
        </div>
      </ScrollArea>
    </div></>
  )
}

const TASK_MIME = 'application/x-devflow-task'
/** Tasks to drag onto the week: an hour, or as long as the task's size says, held in the main calendar. */
function Tray() {
  const tasks = usePlannable()
  if (!tasks?.length) return null
  return (
    <div className="g-tray" role="group" aria-label="Tasks to plan time for">
      <span className="g-tray-label faint">Drag a task onto the week to plan time for it</span>
      <ul>{tasks.map(({ task, key }) => (
        <li key={task.id} draggable onDragStart={e => { e.dataTransfer.setData(TASK_MIME, task.id); e.dataTransfer.setData('text/plain', `${key} ${task.title}`); e.dataTransfer.effectAllowed = 'copy' }}
          title={`${key} ${task.title}`}><GripVertical size={12} aria-hidden="true" /><span className="key">{key}</span><span className="g-name">{task.title}</span></li>
      ))}</ul>
    </div>
  )
}

function Agenda({ days, list, waiting, onAdd }: { days: string[]; list: Entry[]; waiting: boolean; onAdd: () => void }) {
  const today = todayIso()
  const filled = days.map(d => ({ d, here: onDay(list, d) })).filter(x => x.here.length)
  return <Ghost on={waiting}>{!filled.length ? <EmptyState art="clear" title="Nothing in these 30 days" actions={<Button icon={<Plus size={14} />} onClick={onAdd}>New event</Button>}>No events in the calendars you have ticked.</EmptyState> : (
    <div className="g-agenda">
      {filled.map(({ d, here }) => (
        <section key={d} data-today={d === today || undefined}>
          <h3><b>{Number(d.slice(8))}</b><span>{d === today ? 'Today' : d === plusDays(today, 1) ? 'Tomorrow' : noon(d).toLocaleDateString(undefined, { weekday: 'long' })}</span><span className="faint">{noon(d).toLocaleDateString(undefined, { month: 'long' })}</span></h3>
          <div>{here.map(e => (
            <button key={e.key} type="button" className={e.devflow ? 'g-agenda-row g-df' : 'g-agenda-row'} data-late={e.devflow?.late || undefined} data-declined={e.declined || undefined} style={e.devflow ? undefined : color(e)} onClick={() => open(e)} aria-label={e.devflow ? devflowWords(e) : undefined}>
              <span className="g-agenda-time">{e.devflow ? <><DevflowMark e={e} />{e.devflow.kind === 'task' ? `Due${e.devflow.key ? ` · ${e.devflow.key}` : ''}` : 'Milestone'}</> : e.allDay ? 'All day' : e.from === e.to ? `${time(e.start)} – ${time(e.end)}` : e.from === d ? `From ${time(e.start)}` : e.to === d ? `Until ${time(e.end)}` : 'All day'}</span>
              <span className="g-agenda-title">{e.title}</span>{e.place && <span className="g-agenda-place">{e.place}</span>}
            </button>))}</div>
        </section>
      ))}
    </div>
  )}</Ghost>
}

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
  const mine = !!cal && canWrite(cal)
  const me = e.attendees?.find(a => a.self)
  const others = e.attendees?.filter(a => !a.self) ?? []
  // Only the organiser (or guests they let) can change it for everyone.
  const canEdit = mine && (!e.organizer || e.organizer.self || e.guestsCanModify || !e.attendees?.length)
  const answer = async (response: string) => {
    setAnswering(response)
    if (await googleAct('calendar.event.respond', { calendarId, eventId: id, response })) patch(d => ({ ...d, attendees: d.attendees?.map(a => (a.self ? { ...a, responseStatus: response } : a)) }))
    setAnswering(null)
  }
  const remove = () => confirmAction(`Delete “${entry.title}”?`, [e.recurringEventId ? 'Only this one is deleted, not the others it repeats with.' : 'It goes to the trash in Google Calendar, where it can be brought back for 30 days.', others.length ? 'The guests get an email.' : ''].join(' '), 'Delete event', async () => { if (await googleAct('calendar.event.delete', { calendarId, eventId: id })) close() })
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
      <IconButton small label="Copy location for AI" onClick={() => void copyGoogleLocation({ kind: 'event', id, calendarId, calendar: cal ? nameOf(cal) : undefined, title: entry.title, start: e.start.dateTime ?? e.start.date ?? '', end: e.end.dateTime ?? e.end.date ?? '', url: e.htmlLink })}><MapPinned size={15} /></IconButton>
      {e.htmlLink && <ButtonLink size="s" variant="ghost" className="icon" href={e.htmlLink} target="_blank" rel="noreferrer" aria-label="Open in Google Calendar" title="Open in Google Calendar" icon={<ArrowUpRight size={15} />} />}</>}>
      <Ghost on={!read}>
      <h2 className="g-event-title" data-declined={entry.declined || undefined}>{entry.title}</h2>
      <ul className="g-facts">
        <li><Clock size={15} /><span>{whenText(entry)}{!entry.allDay && <span className="faint"> · {minutes(entry.start, entry.end)}</span>}</span></li>
        {e.recurringEventId && <li><Repeat size={15} /><span className="muted">Repeats. Changes here are for this one only.</span></li>}
        {showPlace && <li><MapPin size={15} /><a href={place!} target="_blank" rel="noreferrer" title={e.location}>{placeUrl ? shortUrl(placeUrl, 44) : e.location}</a></li>}
        {forTask && <li><CheckSquare size={15} /><span>Time for <a href={href(placeHref(forTask.projectId, 'tasks'), { task: forTask.id })}>{forTask.title}</a></span></li>}
      </ul>
      {join && <div className="g-join"><ButtonLink variant="primary" href={join} target="_blank" rel="noreferrer" icon={<Video size={14} />}>{e.hangoutLink ? 'Join with Google Meet' : 'Join the meeting'}</ButtonLink><span className="faint g-name" title={join}>{shortUrl(join)}</span></div>}
      <InDevflow from={{ kind: 'event', id, calendarId, title: entry.title }} notes={notes} task={task} />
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

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/
interface EventStart { draft?: Draft; event?: CalEvent; calendarId?: string; calendars: Cal[] }
/** New event, or a change to one, in a window. */
const eventWindow = windowKind('event-form', (start: EventStart) => ({ content: close => <EventForm {...start} onClose={close} />, icon: <CalendarDays size={16} />, ...(start.event ? { id: `edit-event:${start.event.id}` } : {}) }))
const eventForm = (start: EventStart) => { eventWindow(start) }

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
    else setProblem({ field: 'all', text: 'Google didn’t save it. Nothing you typed is lost: try again.' })
  }
  const html = !!event?.description && /<[a-z][^>]*>/i.test(event.description)
  return (
    <WindowForm name={v.title} title={event ? 'Change event' : 'New event'} description={event?.recurringEventId ? 'It repeats. Only this one changes.' : undefined} onSubmit={save}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>{event ? 'Save event' : v.guests.trim() ? 'Save and invite' : 'Save event'}</Button></>}>
      <div className="form-grid">
        <Field label="Title" required error={error('title')}><Input value={v.title} onChange={e => set({ title: e.target.value })} data-autofocus /></Field>
        <Field label="Starts" error={error('when')}><div className="g-when"><DateField label="Start day" value={v.from} onChange={d => d && set({ from: d, to: plusDays(d, Math.max(0, Math.round((noon(v.to).getTime() - noon(v.from).getTime()) / 86_400_000))) })} />{!v.allDay && <TimeField size="m" label="Start time" value={v.start} onChange={start => {
          if (!start) return  // an event that isn't all day always has a start
          // Moving the start keeps the length, when it stays on the same day.
          const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
          const end = mins(v.end) + mins(start) - mins(v.start)
          set({ start, ...(v.from === v.to && end > 0 && end < 1440 ? { end: `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}` } : {}) })
        }} />}</div></Field>
        <Field label="Ends"><div className="g-when"><DateField label="End day" value={v.to} min={v.from} onChange={d => d && set({ to: d })} />{!v.allDay && <TimeField size="m" label="End time" value={v.end} onChange={end => end && set({ end })} />}</div></Field>
        <div className="g-allday"><Checkbox checked={v.allDay} onChange={allDay => set({ allDay })} label="All day" /></div>
        {!event && writable.length > 1 && <Field label="Calendar"><Select value={v.calendar} options={writable.map(c => ({ value: c.id, label: nameOf(c), icon: <span className="g-cal-dot" style={{ '--cal': c.backgroundColor } as React.CSSProperties} /> }))} onChange={c => c && set({ calendar: c })} label="Calendar" /></Field>}
        <Field label="Where"><Input value={v.place} onChange={e => set({ place: e.target.value })} placeholder="A place or a link" /></Field>
        <div className="g-allday"><Checkbox checked={v.meet} onChange={meet => set({ meet })} label="Google Meet link" /></div>
        <Field label="Guests" error={error('guests')} hint="Google emails each guest an invitation, and again when something changes."><PeopleInput bare value={v.guests} onValue={guests => set({ guests })} placeholder="ana@example.com, bo@example.com" /></Field>
        {html ? <p className="hint-line"><span>The description is formatted. Change it in Google Calendar, so its formatting stays.</span></p>
          : <Field label="Description"><TextArea rows={3} autosize value={v.about} onChange={e => set({ about: e.target.value })} /></Field>}
        {error('all') && <p className="notice red" role="alert">{error('all')}</p>}
      </div>
    </WindowForm>
  )
}
