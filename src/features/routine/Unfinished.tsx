import React, { useEffect, useMemo } from 'react'
import { unfinishedOf } from '../../core/routine/plan'
import { plural } from '../../app/format'
import { act, useTasks } from '../../app/hooks'
import { Carry } from './Carry'
import type { RoutineData } from './data'

/** What is left of the plans of the days before: asked about once, with an answer for each. */
export function Unfinished({ data }: { data: RoutineData }) {
  const tasks = useTasks(), { today, days, prefs } = data, how = prefs.plan.unfinished
  const left = useMemo(() => (tasks && how !== 'leave' ? unfinishedOf(days, tasks.byId, today) : []), [tasks, days, today, how])
  // The person wants it moved without being asked.
  const moving = how === 'move' ? left.map(u => `${u.date}:${u.id}`).join() : ''
  useEffect(() => { if (moving) void act('day.carry', { items: left.map(u => ({ date: u.date, id: u.id, to: today })) }) }, [moving, today])
  if (!left.length || how !== 'ask') return null
  return <Carry left={left} today={today} first={today} title={`${plural(left.length, 'thing')} left from before`} hint="Choose where each goes. Dropping one only takes it off the plan; a task stays in its project." />
}
