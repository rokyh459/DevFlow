import { db } from '../database/db'
import { ActionError, type ActionContext } from '../actions/registry'
import type { EntityRecord, Fields, Habit, Routine } from '../model/schemas'
import { sourcesFor } from './auto'
import { dayAt, plusDays } from './day'
import { getRoutinePrefs } from './prefs'
import { before as beforeDay, ruleOn } from './schedule'

/* What adding and changing a routine or a habit implies. Used by their create and update actions. */

export const today = async (ctx: Pick<ActionContext, 'now'>) => dayAt(new Date(ctx.now), (await getRoutinePrefs()).dayEnds)
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

function checkDays(s: Habit['schedule'] | undefined) {
  if (s?.starts && s.ends && s.ends < s.starts) throw new ActionError('It ends before it starts.')
}
function check(h: Partial<Habit>) {
  checkDays(h.schedule)
  if ((h.measure === 'amount' || h.measure === 'timer') && !(h.target! > 0)) throw new ActionError(h.measure === 'timer' ? 'Say how many minutes it should take.' : 'Say how much counts as done.')
  if (h.checkedBy && !sourcesFor(h.measure ?? 'check').includes(h.checkedBy)) throw new ActionError('That can’t check a habit measured this way.')
  if (h.startDate && h.endDate && h.endDate < h.startDate) throw new ActionError('Its last day is before its first.')
}
/** Only an amount, a timer and something to avoid have a target. */
const tidy = (h: Partial<Habit>) => (h.measure === 'check' || h.measure === 'number' || !h.measure ? null : h.measure === 'avoid' ? h.target ?? 0 : h.target)

export async function newRoutine(type: 'routine' | 'habit', ctx: ActionContext, input: Fields) {
  if (type === 'routine') { checkDays(input.schedule); return input }
  if (input.routineId) await ctx.need('routine', input.routineId)
  const habit = input as Partial<Habit>
  check(habit)
  return { ...input, checkedFrom: habit.checkedBy && habit.checkedBy !== 'me' ? await today(ctx) : null, target: tidy(habit), startDate: habit.startDate ?? await today(ctx) }
}

export async function changedRoutine(type: 'routine' | 'habit', ctx: ActionContext, before: EntityRecord, patch: Fields) {
  const now = await today(ctx), until = plusDays(now, -1)
  // Leaving out a day to come, or ending it then, changes nothing about the days gone by.
  const sameDays = (a: Habit['schedule'], b: Habit['schedule']) => same(beforeDay(a, now), beforeDay(b, now))
  // The days gone by keep what was asked of them. Changed twice in a day, the first change never counted for one.
  const keeps = (first: string, past: { until: string }[]) => first <= until && past.at(-1)?.until !== until
  if (type === 'routine') {
    const was = before as Routine
    checkDays(patch.schedule)
    if (patch.schedule === undefined || sameDays(patch.schedule, was.schedule) || !keeps(was.createdAt.slice(0, 10), was.past)) return patch
    return { ...patch, past: [...was.past, { until, schedule: was.schedule }] }
  }
  const was = before as Habit, next = { ...was, ...patch } as Habit
  const moved = next.routineId !== was.routineId
  if (moved && next.routineId) await ctx.need('routine', next.routineId)
  check(next)
  if (next.checkedBy !== was.checkedBy) patch = { ...patch, checkedFrom: next.checkedBy === 'me' ? null : now }
  const target = tidy(next)
  if (!same(target, was.target)) patch = { ...patch, target }
  const changed = moved || !sameDays(next.schedule, was.schedule) || next.measure !== was.measure || !same(target, was.target)
  if (!changed || !keeps(was.startDate ?? was.createdAt.slice(0, 10), was.past)) return patch
  const { schedule, measure, target: asked } = ruleOn(was, was.routineId ? await db.routines.get(was.routineId) : null, until)
  return { ...patch, past: [...was.past, { until, schedule, measure, target: asked }] }
}
