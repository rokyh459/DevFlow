import React, { useMemo, useState } from 'react'
import { CalendarCheck, ChevronLeft, ChevronRight, Dumbbell, Flame, Pencil, Trophy } from 'lucide-react'
import type { ContributionDay } from '@devflow/core/github/contributions'
import { lastOfMonth, periodStart, plusDays } from '@devflow/core/routine/day'
import { habitDay, ruleOn, scheduleText, targetText, WEEKDAYS } from '@devflow/core/routine/schedule'
import { resultOn, shareOf, type Result } from '@devflow/core/routine/streak'
import { itemOn } from '@devflow/core/routine/today'
import { plural } from '@devflow/kit/data/format'
import { Button, Ghost, IconButton, WindowPanel } from '@devflow/ui'
import { Heatmap } from '@devflow/kit/layout/Heatmap'
import { useRoutineData, type RoutineData } from './data'
import { openHabit } from './forms'
import { onPhone } from '@devflow/kit/routing/surface'
import { HabitMark, HabitRow } from './HabitRow'
import { dayText } from './shared'
import { isOn } from '@devflow/core/modules/flags'

const SAY: Record<Result, string> = { done: 'done', partial: 'partly done', missed: 'missed', skipped: 'skipped or paused', open: 'open', off: 'not due' }

/** How a habit went: its numbers, a month to correct days in, and the year. */
export default function HabitHistory({ id }: { id: string }) {
  const data = useRoutineData(), habit = data?.habits.find(h => h.id === id)
  if (data && !habit) return <WindowPanel label="Habit" width={560}><p className="muted">This habit was deleted.</p></WindowPanel>
  return <WindowPanel label={habit?.title ?? 'Habit'} width={560}>{data && habit ? <History data={data} id={id} /> : <Ghost><p>Reading the history of this habit</p></Ghost>}</WindowPanel>
}

function History({ data, id }: { data: RoutineData; id: string }) {
  const { habits, routines, days, prefs, today, standings } = data
  const h = habits.find(x => x.id === id)!, routine = routines.find(r => r.id === h.routineId) ?? null, s = standings.get(id)!
  const [picked, setPicked] = useState(today), date = picked > today ? today : picked
  const [month, setMonth] = useState(today.slice(0, 7))
  const start = h.startDate ?? h.createdAt.slice(0, 10), length = lastOfMonth(`${month}-01`)
  const lead = Array.from({ length: 7 }, (_, i) => plusDays(periodStart(`${month}-01`, 'week', prefs.weekStart), i)).filter(d => d < `${month}-01`).length
  const move = (by: number) => setMonth(plusDays(by < 0 ? `${month}-01` : `${month}-${length}`, by).slice(0, 7))

  const heat = useMemo(() => {
    const out: ContributionDay[] = [], year = plusDays(today, -370)
    for (let d = start < year ? start : year; d <= today; d = plusDays(d, 1)) {
      const entry = days.get(d)?.log[h.id], rule = ruleOn(h, routine, d), result = resultOn(h, routine, d, entry, today)
      // On a day it wasn't due, what was done all the same still shows.
      const share = result === 'skipped' || (rule.measure === 'avoid' && result !== 'done') ? 0 : result === 'done' ? 1 : entry ? shareOf(rule, entry) : 0
      out.push({ date: d, count: share === 1 ? 1 : 0, level: share ? Math.max(1, Math.floor(share * 4)) : 0 } as ContributionDay)
    }
    return out
  }, [days, h, routine, start, today])

  const stats: { icon: typeof Flame; tone?: string; label: string; value: string; hint: string }[] = [
    ...(isOn('routine.streaks') ? [{ icon: Flame, tone: s.streak ? 'amber' : undefined, label: 'Streak', value: plural(s.streak, s.counted), hint: 'In a row, up to now' },
    { icon: Trophy, label: 'Longest', value: plural(s.best, s.counted), hint: s.best && s.best === s.streak ? 'The one still running' : 'Your record' }] : []),
    { icon: CalendarCheck, label: 'Kept up', value: s.rate === null ? '–' : `${Math.round(s.rate * 100)}%`, hint: s.rate === null ? 'Nothing was due yet' : `${s.done} of ${plural(s.done + s.missed, s.counted)}` },
    { icon: Dumbbell, label: 'Strength', value: `${Math.round(s.strength * 100)}%`, hint: 'One miss costs only a little' },
  ]
  return (
    <div className="habit-history">
      <header>
        <HabitMark habit={h} color={routine?.color} />
        <div className="routine-text"><h2>{h.title}</h2><p className="routine-meta">{[routine?.title, targetText(h), scheduleText(ruleOn(h, routine, today).schedule, prefs.weekStart)].filter(Boolean).join(' · ')}</p></div>
        {!onPhone() && <Button small icon={<Pencil size={13} />} onClick={() => openHabit(h)}>Edit</Button>}
      </header>
      <dl className="heat-stats">{stats.map(({ icon: Icon, tone, label, value, hint }) => <div key={label}><span className="key-icon home-sign" data-tone={tone}><Icon size={16} aria-hidden="true" /></span><dt>{label}</dt><dd><b>{value}</b><span>{hint}</span></dd></div>)}</dl>
      <section aria-label="Month">
        <div className="habit-month-head">
          <h3>{new Date(`${month}-01T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h3>
          <IconButton small label="The month before" disabled={month <= start.slice(0, 7)} onClick={() => move(-1)}><ChevronLeft size={15} /></IconButton>
          <IconButton small label="The month after" disabled={month >= today.slice(0, 7)} onClick={() => move(1)}><ChevronRight size={15} /></IconButton>
        </div>
        <div className="habit-month">
          {[0, 1, 2, 3, 4, 5, 6].map(i => <span key={i} aria-hidden="true">{WEEKDAYS[(i + prefs.weekStart) % 7].slice(0, 2)}</span>)}
          {Array.from({ length: lead }, (_, i) => <span key={`lead-${i}`} />)}
          {Array.from({ length }, (_, i) => {
            const d = `${month}-${String(i + 1).padStart(2, '0')}`, entry = days.get(d)?.log[h.id]
            // A day of “so many times a week” without it isn't due, one with it is done.
            const result = resultOn(h, routine, d, entry, today)
            return <button key={d} type="button" data-result={result} aria-pressed={d === date} disabled={d > today || habitDay(h, routine, d) === 'off'} aria-label={`${dayText(d)}: ${SAY[result]}`} title={`${dayText(d)}: ${SAY[result]}`} onClick={() => setPicked(d)}>{i + 1}</button>
          })}
        </div>
        <p className="habit-legend" aria-hidden="true"><i data-result="done" />Done<i data-result="partial" />Partly<i data-result="missed" />Missed<i data-result="skipped" />Skipped</p>
      </section>
      <section aria-label={dayText(date)}>
        <h3>{date === today ? 'Today' : dayText(date)}</h3>
        {habitDay(h, routine, date) === 'on' ? <HabitRow plain item={itemOn(h, routine, days, date, prefs.weekStart)} /> : <p className="muted">{habitDay(h, routine, date) === 'paused' ? 'It was paused on this day.' : 'It isn’t due on this day.'}</p>}
      </section>
      <section aria-label="Year"><Heatmap days={heat} noun={h.measure === 'avoid' ? 'kept day' : 'check-off'} /></section>
    </div>
  )
}
