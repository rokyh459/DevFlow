import React from 'react'
import { CalendarX, MoreHorizontal, Pencil, Plus, SquarePen, Trash2, Undo2 } from 'lucide-react'
import type { Routine } from '../../core/model/schemas'
import { isWeekend, laterBy } from '../../core/routine/times'
import { dayView } from '../../core/routine/today'
import { db } from '../../database/db'
import { act } from '../../app/hooks'
import { Button, Card, IconButton, Menu } from '../../ui'
import type { RoutineData } from './data'
import { openRoutine } from './forms'
import { dayText, Mark, minutesOf, PARTS, rangeText } from './shared'

type What = 'edit' | 'only' | 'skip' | 'trash'
type Trigger = React.ComponentProps<typeof Menu>['trigger']

/** What can be done with a routine on one day: the day itself, or every day it is on. */
function RoutineDayMenu({ routine: r, date, today, trigger }: { routine: Routine; date: string; today: string; trigger: Trigger }) {
  const single = r.schedule.kind === 'once', ahead = date >= today
  const pick = async (what: What) => {
    if (what === 'skip') await act('routine.onDay', { id: r.id, date, what: 'skip' })
    else if (what === 'trash') await act('routine.delete', { id: r.id })
    else {
      let id = r.id
      if (what === 'only') { const made = await act('routine.onDay', { id, date, what: 'copy' }) as { id: string } | undefined; if (!made) return; id = made.id }
      // As it was entered: here it may have the times of this day.
      const own = await db.routines.get(id)
      if (own) openRoutine(own)
    }
  }
  return <Menu<What> label={`${r.title}, ${dayText(date)}`} placement="bottom-end" onPick={w => void pick(w)} trigger={trigger} items={[
    ...(ahead && !single ? [{ value: 'only' as const, label: 'Change only this day', icon: <SquarePen size={14} /> }, { value: 'skip' as const, label: 'Leave out this day', icon: <CalendarX size={14} /> }, 'divider' as const] : []),
    { value: 'edit', label: single ? 'Edit' : 'Edit the routine', icon: <Pencil size={14} /> },
    ...(single ? ['divider' as const, { value: 'trash' as const, label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true }] : []),
  ]} />
}
export const RoutineDayButton = (p: Omit<React.ComponentProps<typeof RoutineDayMenu>, 'trigger'>) =>
  <RoutineDayMenu {...p} trigger={t => <IconButton small label={`Actions for ${p.routine.title}`} {...t}><MoreHorizontal size={15} /></IconButton>} />

export const addOn = (date: string) => openRoutine({ schedule: { kind: 'once', dates: [date] } })
const putBack = (id: string, date: string) => act('routine.onDay', { id, date, what: 'restore' })

/** What is different on this day: routines left out of it, and a way to add one for it alone. */
export function DayChanges({ data, date }: { data: RoutineData; date: string }) {
  const { routines, habits, days, prefs, today } = data, { skipped, parts } = dayView(routines, habits, days, date, prefs)
  const on = date > today ? parts.flatMap(p => p.groups.flatMap(g => (g.routine ? [{ r: g.routine, part: p.part, minutes: minutesOf(g.routine, g.items.map(i => i.habit), isWeekend(date, prefs.weekend)) }] : []))) : []
  if (date < today) return null
  return <>
    {on.length > 0 && <Card className="day-ahead" aria-label="Routines on this day"><h2>Routines on this day</h2><div>{on.map(({ r, part, minutes }) => (
      <div key={r.id} className="day-ahead-row"><Mark small emoji={r.icon} icon={PARTS[part].icon} color={r.color} />
        <div className="routine-text"><span className="routine-habit-title">{r.title}</span><span className="routine-meta">{r.time ? rangeText(r.time, minutes ? laterBy(r.time, minutes) : null) : PARTS[part].label}</span></div>
        <RoutineDayButton routine={r} date={date} today={today} /></div>))}</div></Card>}
    <div className="day-changes">
      {skipped.map(s => <span key={s.id}>{s.title} is left out {date === today ? 'today' : 'on this day'}.<Button small variant="ghost" icon={<Undo2 size={13} />} aria-label={`Put ${s.title} back`} onClick={() => void putBack(s.id, date)}>Put back</Button></span>)}
      <Button small variant="ghost" icon={<Plus size={14} />} onClick={() => addOn(date)}>{date === today ? 'Add a routine for today only' : 'Add a routine for this day only'}</Button>
    </div>
  </>
}
