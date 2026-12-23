import React from 'react'
import { dayView } from '../../core/routine/today'
import { href } from '../../app/router'
import { ListCard } from '../home/cards'
import { useRoutineData } from './data'
import { HabitRow } from './HabitRow'

const FEW = 6
/** Home, and so the popup too: what is left of today's routine, to check off right there. */
export function RoutineCard() {
  const data = useRoutineData()
  if (!data || (!data.routines.length && !data.habits.length)) return null
  const { parts, done, total } = dayView(data.routines, data.habits, data.days, data.today, data.prefs)
  if (!total) return null
  const left = parts.flatMap(p => p.groups.flatMap(g => g.items)).filter(i => i.state === 'left' && !i.spare)
  return (
    <ListCard title="Your routine" count={left.length || undefined} all={{ label: left.length > FEW ? `${left.length - FEW} more` : 'Today', href: href('routine') }}>
      {left.length ? left.slice(0, FEW).map(i => <HabitRow key={i.habit.id} item={i} standing={data.standings.get(i.habit.id)} />) : <p className="day-home-done">{`All ${done} done for today.`}</p>}
    </ListCard>
  )
}
