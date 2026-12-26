import React, { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { AlarmClock, BatteryMedium, CalendarDays, CalendarSync, Coffee, Flame, ListChecks, Moon, MoonStar, NotebookPen, Repeat, ShieldCheck, Smile, Sofa, Sun, Sunrise, Timer } from 'lucide-react'
import { db } from '../../database/db'
import { syncDeadlinesNow } from '../../core/google/deadlines'
import { ROUTINE_STATUS_KEY, type RoutineStatus } from '../../core/google/routines'
import { WEEKDAYS } from '../../core/routine/schedule'
import { openForm } from '../../app/FormDialog'
import { ago, plural } from '../../app/format'
import { useGoogle } from '../../app/google'
import { act } from '../../app/hooks'
import { href } from '../../app/router'
import { Button, Select, Switch, TimeField } from '../../ui'
import { WeekendButton } from '../routine/ScheduleFields'
import { useRoutinePrefs } from '../routine/shared'
import { SetGroup, SetNote, SetRow, SetSection } from './parts'

const PARTS = [
  { id: 'morning', label: 'Morning', icon: Sunrise }, { id: 'afternoon', label: 'Afternoon', icon: Sun }, { id: 'evening', label: 'Evening', icon: Moon },
] as const
const GRACE = [{ value: '0', label: 'None' }, { value: '1', label: '1 in a row' }, { value: '2', label: '2 in a row' }, { value: '3', label: '3 in a row' }]

const questions = (kind: 'day' | 'week', now: string[]) => openForm({
  title: `Questions for a ${kind}`, submitLabel: 'Save', fields: [{ key: 'list', label: 'Questions', type: 'textarea', hint: 'One per line, up to 12', initial: now.join('\n') }],
  onSubmit: async v => { await act('routine.prefs.update', { review: { [kind]: [...new Set(v.list.split('\n').map(q => q.trim()).filter(Boolean))] } }, { quiet: true, throws: true }) },
})
const UNFINISHED = [{ value: 'ask', label: 'Ask me' }, { value: 'move', label: 'Move it to today' }, { value: 'leave', label: 'Leave it' }]
const MINUTES = { later: [5, 10, 15, 30, 60], work: [15, 20, 25, 30, 45, 50, 60, 90], short: [3, 5, 10, 15], long: [10, 15, 20, 30, 45] }
/** One of the usual lengths, or the one that is set. */
function Pick({ label, value, of, unit = 'min', onChange }: { label: string; value: number; of: number[]; unit?: string; onChange: (v: number) => void }) {
  const all = of.includes(value) ? of : [...of, value].sort((a, b) => a - b)
  return <Select size="s" label={label} value={String(value)} options={all.map(n => ({ value: String(n), label: `${n} ${unit}`.trim() }))} onChange={v => v && onChange(Number(v))} />
}

/** Routines shown in Google: chosen in each one's form; here is how that goes. */
function CalendarRow() {
  const google = useGoogle(), status = useLiveQuery(async () => (await db.kv.get(ROUTINE_STATUS_KEY))?.value as RoutineStatus | undefined, []), [busy, setBusy] = useState(false)
  if (!google?.services.includes('calendar')) return null
  const again = async () => { setBusy(true); await syncDeadlinesNow(); setBusy(false) }
  const hint = !status ? 'Turn it on in a routine’s form.' : status.ok ? `${plural(status.count, 'routine')}, synced ${ago(status.at)}` : status.error
  return <SetRow icon={<CalendarSync size={16} />} title="Routines in Google Calendar" hint={hint}>{status && <Button small loading={busy} onClick={() => void again()}>{status.ok ? 'Sync now' : 'Try again'}</Button>}</SetRow>
}

/** How the person's day works: when it ends, its parts, what a streak forgives, reminders and the focus timer. */
export function RoutinePanel() {
  const prefs = useRoutinePrefs()
  const set = (patch: object) => act('routine.prefs.update', patch, { quiet: true })
  return (
    <SetSection id="routine" title="Routine">
      <SetGroup title="Your day">
        <SetRow icon={<MoonStar size={16} />} title="The day ends at" hint="Earlier than this counts for the day before.">
          <TimeField required label="The day ends at" value={prefs.dayEnds} onChange={dayEnds => dayEnds && set({ dayEnds })} />
        </SetRow>
        <SetRow icon={<CalendarDays size={16} />} title="The week starts on">
          <Select size="s" label="The week starts on" value={String(prefs.weekStart)} options={[1, 2, 3, 4, 5, 6, 0].map(d => ({ value: String(d), label: WEEKDAYS[d] }))} onChange={v => v && set({ weekStart: Number(v) })} />
        </SetRow>
        <SetRow icon={<Sofa size={16} />} title="Your weekend">
          <WeekendButton />
        </SetRow>
      </SetGroup>
      <SetGroup title="Parts of the day">
        {PARTS.map(({ id, label, icon: Icon }) => (
          <SetRow key={id} icon={<Icon size={16} />} title={`${label} starts at`}>
            <TimeField required label={`${label} starts at`} value={prefs.parts[id]} onChange={t => t && set({ parts: { [id]: t } })} />
          </SetRow>
        ))}
      </SetGroup>
      <SetGroup title="Streaks">
        <SetRow icon={<ShieldCheck size={16} />} title="Skipping keeps a streak" hint="Pauses count the same way.">
          <Switch label="Skipping keeps a streak" checked={prefs.streak.skipsKeep} onChange={skipsKeep => set({ streak: { skipsKeep } })} />
        </SetRow>
        <SetRow icon={<Flame size={16} />} title="Misses a streak forgives" hint="In a row">
          <Select size="s" label="Misses a streak forgives" value={String(prefs.streak.grace)} options={GRACE} onChange={v => v && set({ streak: { grace: Number(v) } })} />
        </SetRow>
      </SetGroup>
      <SetGroup title="Planning">
        <SetRow icon={<Sunrise size={16} />} title="Hours to plan from">
          <TimeField required label="Hours to plan from" value={prefs.plan.from} onChange={from => from && set({ plan: { from } })} />
        </SetRow>
        <SetRow icon={<Moon size={16} />} title="Hours to plan until"><TimeField required label="Hours to plan until" value={prefs.plan.to} onChange={to => to && set({ plan: { to } })} /></SetRow>
        <SetRow icon={<Timer size={16} />} title="A new block" hint="Tasks with a size use their own.">
          <Pick label="A new block" value={prefs.plan.minutes} of={[15, 30, 45, 60, 90, 120]} onChange={minutes => set({ plan: { minutes } })} />
        </SetRow>
        <SetRow icon={<ListChecks size={16} />} title="What you didn’t finish">
          <Select size="s" label="What you didn’t finish" value={prefs.plan.unfinished} options={UNFINISHED} onChange={v => v && set({ plan: { unfinished: v } })} />
        </SetRow>
        <SetRow icon={<CalendarDays size={16} />} title="Google Calendar events">
          <Switch label="Google Calendar events" checked={prefs.plan.events} onChange={events => set({ plan: { events } })} />
        </SetRow>
        <CalendarRow />
      </SetGroup>
      <SetGroup title="Reminders">
        <SetRow icon={<AlarmClock size={16} />} title="Later means" hint="For snoozed reminders">
          <Pick label="Later means" value={prefs.remind.later} of={MINUTES.later} onChange={later => set({ remind: { later } })} />
        </SetRow>
        <SetRow icon={<Flame size={16} />} title="Tell about streaks at" hint="Streaks of three days or more">
          <TimeField required label="Tell about streaks at" value={prefs.remind.streakAt} onChange={streakAt => streakAt && set({ remind: { streakAt } })} />
        </SetRow>
      </SetGroup>
      <SetGroup title="Journal">
        <SetRow icon={<Smile size={16} />} title="Ask for your mood"><Switch label="Ask for your mood" checked={prefs.review.mood} onChange={mood => set({ review: { mood } })} /></SetRow>
        <SetRow icon={<BatteryMedium size={16} />} title="Ask for your energy"><Switch label="Ask for your energy" checked={prefs.review.energy} onChange={energy => set({ review: { energy } })} /></SetRow>
        <SetRow icon={<NotebookPen size={16} />} title="Questions for a day" hint={`${plural(prefs.review.day.length, 'question')}`}><Button small onClick={() => questions('day', prefs.review.day)}>Edit</Button></SetRow>
        <SetRow icon={<NotebookPen size={16} />} title="Questions for a week" hint={`${plural(prefs.review.week.length, 'question')}`}><Button small onClick={() => questions('week', prefs.review.week)}>Edit</Button></SetRow>
        <SetRow icon={<AlarmClock size={16} />} title="Remind me to look back on the day" hint="Unless you already wrote">
          {prefs.review.remindDay && <TimeField required label="When to look back on the day" value={prefs.review.dayAt} onChange={dayAt => dayAt && set({ review: { dayAt } })} />}
          <Switch label="Remind me to look back on the day" checked={prefs.review.remindDay} onChange={remindDay => set({ review: { remindDay } })} />
        </SetRow>
        <SetRow icon={<AlarmClock size={16} />} title="Remind me to look back on the week">
          {prefs.review.remindWeek && <><Select size="s" label="Which day to look back on the week" value={String(prefs.review.weekday)} options={[1, 2, 3, 4, 5, 6, 0].map(d => ({ value: String(d), label: WEEKDAYS[d] }))} onChange={v => v && set({ review: { weekday: Number(v) } })} />
            <TimeField required label="When to look back on the week" value={prefs.review.weekAt} onChange={weekAt => weekAt && set({ review: { weekAt } })} /></>}
          <Switch label="Remind me to look back on the week" checked={prefs.review.remindWeek} onChange={remindWeek => set({ review: { remindWeek } })} />
        </SetRow>
      </SetGroup>
      <SetGroup title="Focus timer">
        <SetRow icon={<Timer size={16} />} title="A round of work"><Pick label="A round of work" value={prefs.focus.work} of={MINUTES.work} onChange={work => set({ focus: { work } })} /></SetRow>
        <SetRow icon={<Coffee size={16} />} title="A short break"><Pick label="A short break" value={prefs.focus.short} of={MINUTES.short} onChange={short => set({ focus: { short } })} /></SetRow>
        <SetRow icon={<Coffee size={16} />} title="A long break"><Pick label="A long break" value={prefs.focus.long} of={MINUTES.long} onChange={long => set({ focus: { long } })} /></SetRow>
        <SetRow icon={<Repeat size={16} />} title="Rounds before a long break"><Pick label="Rounds before a long break" unit="" value={prefs.focus.rounds} of={[2, 3, 4, 5, 6]} onChange={rounds => set({ focus: { rounds } })} /></SetRow>
        <SetRow icon={<Coffee size={16} />} title="Breaks start by themselves"><Switch label="Breaks start by themselves" checked={prefs.focus.autoBreak} onChange={autoBreak => set({ focus: { autoBreak } })} /></SetRow>
        <SetRow icon={<Timer size={16} />} title="Work starts by itself after a break"><Switch label="Work starts by itself after a break" checked={prefs.focus.autoWork} onChange={autoWork => set({ focus: { autoWork } })} /></SetRow>
        <SetRow icon={<ListChecks size={16} />} title="Steps start by themselves" hint="In a guided run"><Switch label="Steps start by themselves" checked={prefs.focus.autoStep} onChange={autoStep => set({ focus: { autoStep } })} /></SetRow>
      </SetGroup>
    </SetSection>
  )
}
