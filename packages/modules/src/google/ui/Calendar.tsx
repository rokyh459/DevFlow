import { useMemo, useRef, useState } from 'react'
import { CalendarDays, CalendarRange, ChevronLeft, ChevronRight, Download, ListFilter, Plus } from 'lucide-react'
import { allEvents } from '@devflow/core/google/api'
import type { GoogleAccount } from '@devflow/core/google/auth'
import { downloadCalendars } from '@devflow/kit/downloads/downloads'
import { todayIso } from '@devflow/kit/data/format'
import { useGoogleData } from '@devflow/kit/google/google'
import { useMedia } from '@devflow/kit/data/hooks'
import { setParams, useRoute } from '@devflow/kit/routing/router'
import { KeyHint, keysNow, useCommands } from '@devflow/kit/shortcuts/shortcuts'
import { useUi } from '@devflow/kit/data/state'
import { Page } from '@devflow/kit/layout/Page'
import { Button, Calendar, Ghost, IconButton, Menu, Popover, ScrollArea, Segmented } from '@devflow/ui'
import { daysFrom, monthDays, noon, plusDays, plusMonths, startOfWeek, toEntry, type Entry } from '@devflow/kit/calendar/time'
import { Month, Week } from '@devflow/kit/calendar/Grid'
import { AgentNote, Reload } from './Google'
import { Trouble } from '@devflow/kit/google/connect'
import { CALS, entries } from './samples'
import { useDeadlineCalendarId } from '@devflow/kit/calendar/deadlines'
import { asView, VIEW_KEY, type View, useCalendars, readHidden, HIDDEN_KEY, nameOf, useDeadlines, DEVFLOW, type Draft, open } from './calendar/data'
import { eventForm } from './calendar/EventForm'
import { CalendarList, spanFormats, Tray, planTask, Agenda } from './calendar/Agenda'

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
  const showAs = (v: View) => { localStorage.setItem(VIEW_KEY, v); show({ view: v }) }
  useCommands({
    'calendar.today': () => show({ on: todayIso() }), 'calendar.month': () => showAs('month'), 'calendar.week': () => showAs('week'), 'calendar.list': () => showAs('list'),
    'calendar.prev': () => step(-1), 'calendar.next': () => step(1), 'calendar.add': !!cals.data && (() => addAt({ day: on })), 'calendar.refresh': retry,
  })
  const picker = (cals.data || !cals.error) && <Ghost on={!cals.data}><CalendarList list={cals.data ?? CALS} shown={shownIds} onToggle={toggle} devflow={choice[DEVFLOW] ?? true} /></Ghost>

  return (
    <Page title="Calendar" icon={CalendarDays} meta={<AgentNote google={google} service="calendar" />}
      views={<Segmented<View> size="s" label="View" value={view} onChange={showAs} options={[{ value: 'month', label: 'Month' }, { value: 'week', label: narrow ? '3 days' : 'Week' }, { value: 'list', label: 'List' }]} />}
      actions={<><Reload keys={keysNow('calendar.refresh')} loading={cals.loading || events.loading} onClick={retry} />
        <span className="g-cal-pop"><Popover label="Calendars" trigger={p => <Button icon={<ListFilter size={13} />} {...p}>Calendars</Button>}>{picker}</Popover></span>
        <Menu label="Download" placement="bottom-end" items={[{ value: 'shown', label, icon: <CalendarDays size={14} />, items: spanFormats('shown') }, { value: 'all', label: 'All events, past and future', icon: <CalendarRange size={14} />, items: spanFormats('all') }]}
          onPick={picked => { const [v, as] = picked.split(':'), list = cals.data!.filter(c => shownIds.includes(c.id)); if (!list.length) return useUi.getState().toast({ text: 'Tick a calendar first.' }); void (v === 'all' ? downloadCalendars(list.length === 1 ? nameOf(list[0]) : `Google Calendar ${todayIso()}`, list, undefined, as) : downloadCalendars(`Calendar ${label}`, list, { from: new Date(`${view === 'month' ? `${on.slice(0, 7)}-01` : from}T00:00:00`).toISOString(), to: new Date(`${view === 'month' ? plusMonths(`${on.slice(0, 7)}-01`, 1) : to}T00:00:00`).toISOString() }, as)) }}
          trigger={p => <Button icon={<Download size={14} />} disabled={!cals.data} {...p}>Download</Button>} />
        <KeyHint id="calendar.add"><Button variant="primary" icon={<Plus size={14} />} disabled={!cals.data} onClick={() => addAt({ day: on })}>New event</Button></KeyHint></>}>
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
            <IconButton small label="Earlier" shortcut={keysNow('calendar.prev')} onClick={() => step(-1)}><ChevronLeft size={16} /></IconButton>
            <IconButton small label="Later" shortcut={keysNow('calendar.next')} onClick={() => step(1)}><ChevronRight size={16} /></IconButton>
            <Button size="s" onClick={() => show({ on: todayIso() })} disabled={on === todayIso()}>Today</Button>
          </div>
          <ScrollArea className="g-cal-days" innerClassName="g-cal-days-inner" aria-label={label} focusable={false}>
          {view === 'month' ? <Month onPick={open} waiting={waiting} days={days} month={on.slice(0, 7)} list={list} narrow={narrow} onAdd={day => addAt({ day })} onOpen={day => show({ view: narrow ? 'list' : 'week', on: day })} />
              : view === 'week' ? <>{!narrow && <Tray />}<Week waiting={waiting} days={days} list={list} onAdd={(day, hour) => addAt({ day, hour })} onPick={open} onPlan={(taskId, day, hour) => void planTask(taskId, day, hour)} /></>
                : <Agenda days={days} list={list} waiting={waiting} onAdd={() => addAt({ day: on })} />}
          </ScrollArea>
        </div>
      </div>
    </Page>
  )
}
