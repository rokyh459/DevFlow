import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, ListChecks, Play, Repeat, Timer } from 'lucide-react'
import { plusDays } from '@devflow/core/routine/day'
import { isWeekend, laterBy } from '@devflow/core/routine/times'
import { dayView, movedTo, partAt } from '@devflow/core/routine/today'
import { daysFrom, isoDay, monthDays, plusMonths, startOfWeek } from '@devflow/kit/calendar/time'
import { plural } from '@devflow/kit/data/format'
import { useMedia } from '@devflow/kit/data/hooks'
import { Page } from '@devflow/kit/layout/Page'
import { onPhone } from '@devflow/kit/routing/surface'
import { useArriving } from '@devflow/kit/routing/thisPhone'
import { PhoneHero } from '@devflow/kit/layout/PhoneHero'
import { href, setParam, setParams, useRoute } from '@devflow/kit/routing/router'
import { useCommands } from '@devflow/kit/shortcuts/shortcuts'
import { Button, ButtonLink, Card, DateField, EmptyState, Ghost, IconButton, Pill, Segmented, useGhosted } from '@devflow/ui'
import { useRoutineData, type RoutineData } from './data'
import { isOn } from '@devflow/core/modules/flags'
import { Dates } from './Dates'
import { PhoneDates } from './PhoneDates'
import { openFocus } from './Focus'
import { HabitRow } from './HabitRow'
import { AddToday, DayChanges, RoutineDayButton } from './OneDay'
import { DayPlan } from './Plan'
import { RoutineEmpty } from './Routines'
import { dayText, lengthText, Mark, minutesOf, PARTS, rangeText, Ring, useRunAt, whenText } from './shared'
import { Unfinished } from './Unfinished'

const valid = (d: string | null, today: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) ? d : today)

type Scale = 'day' | 'week' | 'month'
const SCALES: { value: Scale; label: string }[] = [{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]
const span = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const at = (d: string) => new Date(`${d}T00:00`)
const VIEW_KEY = 'devflow-day-view'
/** What there is to do today and when, on a day gone by to correct, or on one to come to plan; or a whole week or month of it. */
export function Today() {
  const arriving = useArriving(), read = useRoutineData(), data = arriving ? undefined : read, { params } = useRoute(), asked = params.get('day'), given = params.get('view'), scale: Scale = given === 'week' || given === 'month' ? given : 'day'
  const none = !!data && !data.routines.length && !data.habits.length
  const today = data?.today ?? (onPhone() ? isoDay(new Date()) : ''), date = valid(asked, today)
  const go = (d: string) => setParam('day', d === today ? null : d), openDay = (d: string) => setParams({ view: null, day: d === today ? null : d })
  // As in the calendar: three days where seven have no room. The phone lists a week, so it has all of it.
  const small = useMedia('(max-width: 56rem)'), narrow = small && !onPhone(), first = data?.prefs.weekStart ?? 1, dates = useMemo(() => (!date || scale === 'day' ? [] : scale === 'week' ? daysFrom(narrow ? date : startOfWeek(date, first), narrow ? 3 : 7) : monthDays(date, first)), [date, scale, first, narrow])
  const step = (by: number) => go(scale === 'month' ? plusMonths(date, by) : plusDays(date, scale === 'week' ? by * (narrow ? 3 : 7) : by))
  const here = scale === 'day' ? date === today : scale === 'week' ? dates.includes(today) : date.slice(0, 7) === today.slice(0, 7)
  const label = (d: string) => (scale === 'day' ? dayText(d) : scale === 'week' ? span.formatRange(at(dates[0]), at(dates[dates.length - 1])) : at(d).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }))
  const view = useMemo(() => data && dayView(data.routines, data.habits, data.days, date, data.prefs), [data, date])
  const page = useRef<HTMLDivElement>(null)
  // Where there is no room for both. A day to come only has a plan: nothing can be checked off yet.
  const [picked, setPicked] = useState<'list' | 'plan'>(() => { try { return localStorage.getItem(VIEW_KEY) === 'plan' ? 'plan' : 'list' } catch { return 'list' } })
  const ahead = !!today && date > today, plans = isOn('routine.plan'), show = !plans ? 'list' : ahead ? 'plan' : picked
  const choose = (v: 'list' | 'plan') => { setPicked(v); try { localStorage.setItem(VIEW_KEY, v) } catch { /* full */ } }

  useCommands({ 'routine.today': () => go(today!), 'routine.day': () => setParam('view', null), 'routine.week': () => setParam('view', 'week'), 'routine.month': () => setParam('view', 'month') }, !!data)

  // ← → change the day and ↑ ↓ go from one habit to the next, unless something else has the keyboard.
  useEffect(() => {
    if (!data) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return
      const at = document.activeElement, mine = !at || at === document.body || !!at.closest('.page')
      if (!mine || at?.closest('input, textarea, [aria-expanded="true"]') || document.querySelector('.menu, .popover-panel')) return
      if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1) }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1) }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const all = [...page.current?.querySelectorAll<HTMLElement>('[data-habit-check]') ?? []], i = all.indexOf(at as HTMLElement)
        const next = all[i < 0 ? (e.key === 'ArrowDown' ? 0 : all.length - 1) : i + (e.key === 'ArrowDown' ? 1 : -1)]
        if (next) { e.preventDefault(); next.focus() }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (onPhone()) {
    // One choice for what is shown; the day itself is picked on the dark top.
    const at = scale === 'day' ? show : scale
    // Habits of a day to come can't be checked off, so from there it goes to today's. The choice itself never moves.
    const pick = (v: 'list' | 'plan' | 'week' | 'month') => { if (v === 'list' || v === 'plan') choose(v); setParams({ view: v === 'week' || v === 'month' ? v : null, ...(v === 'list' && ahead && plans ? { day: null } : {}) }, true) }
    // Turning lands on today where that is in it, else on the first day. Picking a day is not a step to go Back through.
    const to = (d: string) => setParams({ day: d === today ? null : d }, true)
    const turn = (by: 1 | -1) => {
      if (scale === 'day') return step(by)
      const d = scale === 'month' ? plusMonths(`${date.slice(0, 8)}01`, by) : plusDays(startOfWeek(date, first), by * 7)
      to((scale === 'month' ? today.slice(0, 7) === d.slice(0, 7) : startOfWeek(today, first) === d) ? today : d)
    }
    const visit = (d: string) => { openDay(d); document.getElementById('main')?.scrollTo(0, 0) }
    const nav = <span className="day-nav">
      <IconButton small label={`The ${scale} before`} onClick={() => turn(-1)}><ChevronLeft size={18} /></IconButton>
      <DateField size="s" variant="ghost" label="Go to a day" required value={date} format={d => (scale === 'day' && d === today ? `Today, ${label(d)}` : label(d))} onChange={d => d && go(d)} />
      <IconButton small label={`The ${scale} after`} onClick={() => turn(1)}><ChevronRight size={18} /></IconButton>
    </span>
    return (
      <Page title="Routine" icon={ListChecks} actions={!here && <Button size="s" className="day-back" onClick={() => go(today)}>{scale === 'day' ? 'Today' : `This ${scale}`}</Button>}
        hero={none ? undefined : scale !== 'day' ? <div className="phone-hero hero-slim">{nav}</div> : data ? <DayHero data={data} date={date} nav={nav} onGo={go} />
          : <PhoneHero loading label={<span className="day-nav">Today, Wed, Dec 23</span>} value="0" rest="/9" say="9 left today · Next: Morning, 7:00 AM" actions={<Button icon={<Play size={16} />}>Start Morning</Button>}><div className="hero-week-room" /></PhoneHero>}>
        {!none && <Segmented label="Show" value={at} onChange={pick} options={[{ value: 'list', label: plans ? 'Habits' : 'Day' }, ...(plans ? [{ value: 'plan' as const, label: 'Plan' }] : []), { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} />}
        {scale !== 'day' ? (none ? <RoutineEmpty /> : <PhoneDates key={scale} data={data} date={date} today={today} month={scale === 'month'} onPick={to} onTurn={turn} onOpen={visit} />)
          : <div ref={page} className="day-cols" data-view={show} data-only={ahead || !plans || undefined}>
            {(!ahead || !plans) && <div className="day-main" inert={ahead}><Ghost on={!data}>{none ? <RoutineEmpty /> : <DayList date={date} />}</Ghost></div>}
            {plans && data && !none && <DayPlan data={data} date={date} shown={show === 'plan'} />}
          </div>}
        {scale === 'day' && view && view.total > 0 && <p className="visually-hidden" role="status">{`${view.done} of ${view.total} done`}</p>}
      </Page>
    )
  }

  return (
    <Page title={!data ? 'Today' : here ? { day: 'Today', week: 'This week', month: 'This month' }[scale] : label(date)} icon={ListChecks}
      views={data && <><Segmented<Scale> size="s" label="Show a" value={scale} onChange={v => setParam('view', v === 'day' ? null : v)} options={SCALES} /><span className="day-nav">
        <IconButton small label={`The ${scale} before`} onClick={() => step(-1)}><ChevronLeft size={15} /></IconButton>
        <DateField size="s" variant="ghost" label="Go to a day" required value={date} format={label} onChange={d => d && go(d)} />
        <IconButton small label={`The ${scale} after`} onClick={() => step(1)}><ChevronRight size={15} /></IconButton>
        {!here && <Button small variant="ghost" onClick={() => go(today)}>{scale === 'day' ? 'Today' : `This ${scale}`}</Button>}
      </span></>}
      actions={<>{isOn('routine.timer') && <Button icon={<Timer size={14} />} onClick={() => void openFocus()}>Focus</Button>}{!none && <ButtonLink href={href('routine/routines')} icon={<Repeat size={14} />}>Routines</ButtonLink>}</>}>
      {data && scale !== 'day' ? <div className="day-wrap">{none ? <RoutineEmpty /> : <Dates data={data} dates={dates} month={scale === 'month' ? date.slice(0, 7) : undefined} narrow={narrow} onOpen={openDay} />}</div> : <div ref={page} className="day-wrap">
        {data && !none && <Summary data={data} date={date} onGo={go} />}
        {plans && data && date === today && <Unfinished data={data} />}
        {data && !none && <DayChanges data={data} date={date} />}
        {plans && !ahead && <div className="day-view"><Segmented size="s" label="Show" value={show} onChange={choose} options={[{ value: 'list', label: 'Habits' }, { value: 'plan', label: 'Plan' }]} /></div>}
        <div className="day-cols" data-view={show} data-only={ahead || !plans || undefined}>
          {(!ahead || !plans) && <div className="day-main" inert={ahead}><Ghost on={!data}>{none ? <RoutineEmpty /> : <DayList date={date} />}</Ghost></div>}
          {plans && data && <DayPlan data={data} date={date} shown={show === 'plan'} />}
        </div>
      </div>}
      {scale === 'day' && view && view.total > 0 && <p className="visually-hidden" role="status">{`${view.done} of ${view.total} done`}</p>}
    </Page>
  )
}

/** How a day stands and what comes next, and the days around it. */
function useStanding(data: RoutineData, date: string) {
  const { routines, habits, days, prefs, today } = data, run = useRunAt()
  // The days just gone, today and tomorrow; around the day itself when it is further away.
  const near = plusDays(today, -5), start = date >= near && date <= plusDays(today, 1) ? near : plusDays(date, -3)
  const week = useMemo(() => Array.from({ length: 7 }, (_, i) => { const d = plusDays(start, i); return { d, view: d > today ? null : dayView(routines, habits, days, d, prefs) } }), [routines, habits, days, prefs, today, start])
  const { parts, done, total } = useMemo(() => dayView(routines, habits, days, date, prefs), [routines, habits, days, date, prefs])
  const ahead = date > today, left = total - done
  const next = date === today ? parts.flatMap(p => p.groups).map(g => ({ r: g.routine, open: g.items.filter(i => i.state === 'left' && !i.spare).length })).find(g => g.r && g.open) : undefined
  const title = ahead ? (isOn('routine.plan') ? 'A day to plan' : 'Still to come') : !total ? (date === today ? 'Nothing to do today' : 'Nothing was due') : !left ? 'All done' : date === today ? `${left} left today` : `${done} of ${total} done`
  const sub = ahead ? 'Not here yet.' : next?.r ? `Next: ${next.r.title}, ${next.r.time ? `${whenText(next.r)}, ` : ''}${plural(next.open, 'habit')}` : !left && total ? (date === today ? 'Enjoy the rest of the day.' : 'Every habit of this day.') : date === today && left ? 'Any time' : dayText(date)
  const going = !!next?.r && run?.routineId === next.r.id && run.date === date
  return { today, week, done, total, left, ahead, next, title, sub, going }
}

const DayStrip = ({ week, date, today, onGo }: { week: ReturnType<typeof useStanding>['week']; date: string; today: string; onGo: (d: string) => void }) => (
  <div className="day-week" role="group" aria-label="Days">{week.map(({ d, view }) => (
    <button key={d} type="button" aria-current={d === date ? 'date' : undefined} data-today={d === today || undefined} aria-label={`${dayText(d)}${view?.total ? `, ${view.done} of ${view.total} done` : ''}`} onClick={() => onGo(d)}>
      <span>{new Date(`${d}T00:00`).toLocaleDateString(undefined, { weekday: 'short' })}</span>
      <Ring share={view?.total ? view.done / view.total : null}>{Number(d.slice(8))}</Ring>
    </button>))}</div>
)

/** The same on the phone's dark top. */
function DayHero({ data, date, nav, onGo }: { data: RoutineData; date: string; nav: React.ReactNode; onGo: (d: string) => void }) {
  const { today, week, done, total, ahead, next, title, sub, going } = useStanding(data, date), counted = !ahead && total > 0
  return (
    <PhoneHero label={nav} value={counted ? done : title} rest={counted ? `/${total}` : undefined} say={counted ? `${title}${next?.r ? ` · ${sub}` : ''}` : sub}
      actions={next?.r && <ButtonLink href={href(`routine/run/${next.r.id}`)} icon={<Play size={16} />} aria-label={`${going ? 'Resume' : 'Start'} next: ${next.r.title}`}>{going ? 'Resume' : 'Start'} {next.r.title}</ButtonLink>}>
      <DayStrip week={week} date={date} today={today} onGo={onGo} />
    </PhoneHero>
  )
}

/** The same as a card, with the days around it to go to another day. */
function Summary({ data, date, onGo }: { data: RoutineData; date: string; onGo: (d: string) => void }) {
  const { today, week, done, total, left, ahead, next, title, sub, going } = useStanding(data, date)
  return (
    <Card className="day-summary">
      <div className="day-stand" role={total && !ahead ? 'progressbar' : undefined} aria-label={total && !ahead ? 'Done' : undefined} aria-valuemin={total && !ahead ? 0 : undefined} aria-valuemax={total && !ahead ? total : undefined} aria-valuenow={total && !ahead ? done : undefined}>
        {!ahead && total > 0 && <Ring share={done / total}>{left ? <span><b>{done}</b>/{total}</span> : <Check size={24} strokeWidth={2.5} aria-hidden="true" />}</Ring>}
      </div>
      <div className="day-say"><h2>{title}</h2><p>{sub}</p></div>
      {next?.r && <ButtonLink variant="primary" href={href(`routine/run/${next.r.id}`)} icon={<Play size={14} />} aria-label={`${going ? 'Resume' : 'Start'} next: ${next.r.title}`}>{going ? 'Resume' : 'Start'}</ButtonLink>}
      <DayStrip week={week} date={date} today={today} onGo={onGo} />
    </Card>
  )
}

function DayList({ date: given }: { date: string }) {
  const data = useRoutineData(), ghosted = useGhosted()
  if (!data) return null
  return <DayParts data={data} date={ghosted ? data.today : given} />
}

function DayParts({ data, date }: { data: RoutineData; date: string }) {
  const { routines, habits, days, prefs, today, standings } = data
  const { parts, paused } = dayView(routines, habits, days, date, prefs)
  const run = useRunAt()
  const clock = new Date(), now = date === today ? partAt(`${String(clock.getHours()).padStart(2, '0')}:${String(clock.getMinutes()).padStart(2, '0')}`, prefs.parts) : null
  return (
    <div className="day">
      {!parts.length && <EmptyState compact art="clear" title={date === today ? 'Nothing to do today' : 'Nothing was due'}>{paused.length ? 'Everything else is paused.' : 'Nothing on this day.'}</EmptyState>}
      {parts.map(({ part, groups }) => {
        const { label, icon: Icon } = PARTS[part], nowPill = part === now && <Pill tone="accent">Now</Pill>
        // One card that says the same as its part of the day needs no heading over it.
        const alone = groups.length === 1 && (groups[0].routine?.title ?? label) === label
        // On the phone also where only its first card says it: the same word twice takes a line of a small screen.
        const said = alone || (onPhone() && groups[0].routine?.title === label)
        return (
          <section key={part} className="day-part" aria-label={label}>
            {!said && <h2><Icon size={15} aria-hidden="true" />{label}{nowPill}</h2>}
            <div className="routine-grid">
              {groups.map(({ routine: r, items }) => {
                const minutes = r ? movedTo(days.get(date)?.blocks, r.id)?.minutes ?? minutesOf(r, items.map(i => i.habit), isWeekend(date, prefs.weekend)) : 0, asked = items.filter(i => !i.spare), open = asked.filter(i => i.state === 'left').length
                return (
                  <section key={r?.id ?? 'loose'} className="card pad-m routine-card" aria-label={r?.title ?? 'On their own'}>
                    <header>
                      <Mark emoji={r?.icon ?? ''} icon={Icon} color={r?.color} />
                      <div className="routine-text"><h3>{r?.title ?? (alone ? label : 'On their own')}{(alone || (said && r === groups[0].routine)) && nowPill}</h3><p className="routine-meta">{r ? [r.time && rangeText(r.time, minutes ? laterBy(r.time, minutes) : null), minutes > 0 && lengthText(minutes)].filter(Boolean).join(' · ') : 'Habits that aren’t part of a routine'}</p></div>
                      {asked.length > 0 && <span className="day-left" data-done={!open || undefined}>{open ? `${asked.length - open} of ${asked.length}` : <><Check size={14} aria-hidden="true" />Done</>}</span>}
                      {r && date === today && items.some(i => i.state === 'left' && !i.spare) && <ButtonLink small href={href(`routine/run/${r.id}`)} icon={<Play size={13} />} aria-label={`${run?.routineId === r.id && run.date === date ? 'Resume' : 'Start'} ${r.title}`}>{run?.routineId === r.id && run.date === date ? 'Resume' : 'Start'}</ButtonLink>}
                      {r && !onPhone() && <RoutineDayButton routine={r} date={date} today={today} />}
                    </header>
                    {items.length > 0 && <div className="rows">{items.map(i => <HabitRow key={i.habit.id} item={i} standing={standings.get(i.habit.id)} />)}</div>}
                  </section>
                )
              })}
            </div>
          </section>
        )
      })}
      {date === today && !onPhone() && <AddToday today={today} />}
      {paused.length > 0 && <p className="day-paused">Paused: {paused.map(p => p.title).join(', ')}. {!onPhone() && <a href={href('routine/routines')}>Resume in Routines</a>}</p>}
    </div>
  )
}
