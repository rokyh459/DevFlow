import React, { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { AlarmClock, CalendarDays, CalendarSync, Flame, Moon, MoonStar, ShieldCheck, Sofa, Sun, Sunrise } from 'lucide-react'
import { db } from '@devflow/core/database/db'
import { syncDeadlinesNow } from '@devflow/core/google/deadlines'
import { isOn } from '@devflow/core/modules/flags'
import { WEEKDAYS } from '@devflow/core/routine/schedule'
import { ago, plural } from '@devflow/kit/data/format'
import { useGoogle } from '@devflow/kit/google/google'
import { Button, Select, TimeField } from '@devflow/ui'
import { SetGroup, SetMore, SetRow } from '@devflow/ui/SettingRows'
import { ROUTINE_STATUS_KEY, type RoutineStatus } from '../../calendar'
import { WeekendButton } from '../ScheduleFields'
import { Pick, SwitchRow, useRoutineSettings } from './parts'

const PARTS = [
  { id: 'morning', label: 'Morning', icon: Sunrise }, { id: 'afternoon', label: 'Afternoon', icon: Sun }, { id: 'evening', label: 'Evening', icon: Moon },
] as const
const GRACE = [{ value: '0', label: 'None' }, { value: '1', label: '1 in a row' }, { value: '2', label: '2 in a row' }, { value: '3', label: '3 in a row' }]

/** Routines shown in Google: chosen in each one's form; here is how that goes. */
function CalendarRow() {
  const google = useGoogle(), status = useLiveQuery(async () => (await db.kv.get(ROUTINE_STATUS_KEY))?.value as RoutineStatus | undefined, []), [busy, setBusy] = useState(false)
  if (!google?.services.includes('calendar')) return null
  const again = async () => { setBusy(true); await syncDeadlinesNow(); setBusy(false) }
  const hint = !status ? 'Turn it on in a routine’s form.' : status.ok ? `${plural(status.count, 'routine')}, synced ${ago(status.at)}` : status.error
  return (
    <SetRow id="routine-calendar" icon={<CalendarSync size={16} />} title="Routines in Google Calendar" hint={hint}>
      {status && <Button small loading={busy} onClick={() => void again()}>{status.ok ? 'Sync now' : 'Try again'}</Button>}
    </SetRow>
  )
}

export function DaySettings({ more }: { more: number }) {
  const { prefs, set, reset } = useRoutineSettings(), streaks = isOn('routine.streaks')
  return <>
    <SetGroup>
      <SetRow id="week-start" icon={<CalendarDays size={16} />} title="The week starts on" onReset={reset('The first day of the week', 'weekStart')}>
        <Select size="s" label="The week starts on" value={String(prefs.weekStart)} options={[1, 2, 3, 4, 5, 6, 0].map(d => ({ value: String(d), label: WEEKDAYS[d] }))}
          onChange={v => v && set({ weekStart: Number(v) })} />
      </SetRow>
      <SetRow id="weekend" icon={<Sofa size={16} />} title="Your weekend" onReset={reset('Your weekend', 'weekend')}><WeekendButton /></SetRow>
      {isOn('routine.calendar') && <CalendarRow />}
    </SetGroup>
    {/* The parts of the day are one thing to look for, and a row each. */}
    <SetMore count={more + PARTS.length - 1}>
      <SetGroup id="day-parts" title="Times">
        <SetRow id="day-ends" icon={<MoonStar size={16} />} title="The day ends at" hint="Earlier than this counts for the day before." onReset={reset('The end of the day', 'dayEnds')}>
          <TimeField required label="The day ends at" value={prefs.dayEnds} onChange={dayEnds => dayEnds && set({ dayEnds })} />
        </SetRow>
        {PARTS.map(({ id, label, icon: Icon }) => (
          <SetRow key={id} icon={<Icon size={16} />} title={`${label} starts at`} onReset={reset(`The start of the ${id}`, `parts.${id}`)}>
            <TimeField required label={`${label} starts at`} value={prefs.parts[id]} onChange={t => t && set({ parts: { [id]: t } })} />
          </SetRow>
        ))}
      </SetGroup>
      {streaks && <SetGroup title="Streaks">
        <SwitchRow id="streak-skips" icon={<ShieldCheck size={16} />} title="Skipping keeps a streak" hint="Pauses count the same way." onReset={reset('Skipping keeps a streak', 'streak.skipsKeep')}
          checked={prefs.streak.skipsKeep} onChange={skipsKeep => set({ streak: { skipsKeep } })} />
        <SetRow id="streak-grace" icon={<Flame size={16} />} title="Missed days allowed" onReset={reset('Missed days allowed', 'streak.grace')}>
          <Select size="s" label="Missed days allowed" value={String(prefs.streak.grace)} options={GRACE} onChange={v => v && set({ streak: { grace: Number(v) } })} />
        </SetRow>
      </SetGroup>}
      <SetGroup title="Reminders">
        <SetRow id="snooze" icon={<AlarmClock size={16} />} title="Snooze for" onReset={reset('Snooze', 'remind.later')}>
          <Pick label="Snooze for" value={prefs.remind.later} of={[5, 10, 15, 30, 60]} onChange={later => set({ remind: { later } })} />
        </SetRow>
        {streaks && <SetRow id="streak-reminder" icon={<Flame size={16} />} title="Streak reminder" hint="Streaks of three days or more" onReset={reset('Streak reminder', 'remind.streakAt')}>
          <TimeField required label="Streak reminder" value={prefs.remind.streakAt} onChange={streakAt => streakAt && set({ remind: { streakAt } })} />
        </SetRow>}
      </SetGroup>
    </SetMore>
  </>
}
