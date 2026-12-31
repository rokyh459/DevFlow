import { z } from 'zod'
import { db } from '@devflow/core/database/db'
import { newId } from '@devflow/core/model/ids'
import { isAuto } from '@devflow/core/routine/auto'
import { dayAt, dayId } from '@devflow/core/routine/day'
import { getRoutinePrefs } from '@devflow/core/routine/prefs'
import { getTimer, isOver, LEAST, nextTimer, spentOf, TIMER_KEY, type Timer } from '@devflow/core/routine/timer'
import { quoted } from '@devflow/core/actions/entities/shared'
import { ActionError, defineAction, type ActionContext } from '@devflow/core/actions/registry'

/*
 * The focus timer's buttons. The timer itself is this computer's own and isn't kept as a change, so Undo never brings
 * one back; the time that was worked is, as a quiet one.
 */

const put = (value: Timer | null) => db.kv.put({ key: TIMER_KEY, value })
const need = async () => { const t = await getTimer(); if (!t) throw new ActionError('No timer is running.', 'conflict'); return t }

/** Writes down the work of a focus phase, and adds it to a habit that is measured in minutes. */
async function keep(ctx: ActionContext, t: Timer, now: number) {
  const seconds = Math.round(spentOf(t, now))
  if (t.phase !== 'focus' || !t.began || seconds < LEAST) return 0
  const date = dayAt(new Date(t.began), (await getRoutinePrefs()).dayEnds), id = dayId(date)
  const day = await ctx.get('day', id) ?? await ctx.create('day', { date }, id)
  const habit = t.habitId ? await ctx.get('habit', t.habitId) : undefined, log = { ...day.log }
  if (habit && !habit.deletedAt && habit.measure === 'timer') {
    // One that focus time checks is filled in from all of it right after (autoHabits.ts); this is the same, sooner.
    const auto = habit.checkedBy === 'focus' && isAuto(log[habit.id]), { skipped: _, reason: __, ...was } = log[habit.id] ?? {}
    log[habit.id] = { ...was, value: (was.value ?? 0) + Math.round(seconds / 60), ...(auto ? { auto } : {}), at: ctx.now }
  }
  await ctx.update('day', id, { log, focus: { ...day.focus, [t.id]: { title: t.title, ...(t.taskId ? { taskId: t.taskId } : {}), ...(t.habitId ? { habitId: t.habitId } : {}), start: t.began, seconds, at: ctx.now } } })
  return seconds
}

const timerAction = <S extends z.ZodType>(name: string, title: string, description: string, input: S, run: (ctx: ActionContext, input: z.infer<S>, now: number) => Promise<{ result?: unknown; summary: string }>) =>
  defineAction({ name, title, description, input, internal: true, quiet: true, run: (ctx, i) => run(ctx, i as z.infer<S>, Date.parse(ctx.now)) })
const none = z.object({}).strict()

timerAction('timer.start', 'Start the focus timer', 'On a task, a habit or anything. One that is running is stopped first, and its time kept.',
  z.object({ title: z.string().trim().max(200).default(''), taskId: z.string().nullable().default(null), habitId: z.string().nullable().default(null), minutes: z.number().min(1).max(600).optional(), cycle: z.boolean().default(true) }).strict(),
  async (ctx, i, now) => {
    const old = await getTimer()
    if (old) await keep(ctx, old, now)
    const { focus } = await getRoutinePrefs()
    const title = i.title || (i.taskId && (await ctx.need('task', i.taskId)).title) || (i.habitId && (await ctx.need('habit', i.habitId)).title) || 'Focus'
    const timer: Timer = { id: newId(), phase: 'focus', title: title.slice(0, 200), taskId: i.taskId, habitId: i.habitId, cycle: i.cycle, seconds: Math.round((i.minutes ?? focus.work) * 60), spent: 0, since: ctx.now, began: ctx.now, round: 0 }
    await put(timer)
    return { result: timer, summary: `Started the timer${quoted(title)}` }
  })
timerAction('timer.pause', 'Pause the focus timer', 'It can be resumed later.', none, async (_ctx, _i, now) => {
  const t = await need()
  if (t.since && !isOver(t, now)) await put({ ...t, spent: spentOf(t, now), since: null })
  return { summary: 'Paused the timer' }
})
timerAction('timer.resume', 'Resume the focus timer', 'Also starts a phase that waits.', none, async ctx => {
  const t = await need()
  if (!t.since) await put({ ...t, since: ctx.now, began: t.began ?? ctx.now })
  return { summary: 'Resumed the timer' }
})
timerAction('timer.add', 'Add time to the focus timer', 'Minutes on top of what it has.', z.object({ minutes: z.number().int().min(1).max(120) }).strict(), async (_ctx, { minutes }) => {
  const t = await need()
  await put({ ...t, seconds: t.seconds + minutes * 60 })
  return { summary: `Added ${minutes} minutes` }
})
timerAction('timer.stop', 'Stop the focus timer', 'What was worked is kept.', none, async (ctx, _i, now) => {
  const t = await getTimer()
  if (!t) return { summary: 'No timer was running' } // stopped in another window
  const seconds = await keep(ctx, t, now)
  await put(null)
  return { result: { seconds }, summary: seconds ? `Kept ${Math.round(seconds / 60)} min${quoted(t.title)}` : 'Stopped the timer' }
})
timerAction('timer.skip', 'Go to the next phase', 'From work to a break, or back to work.', none, async (ctx, _i, now) => {
  const t = await need()
  await keep(ctx, t, now)
  await put(nextTimer(t, (await getRoutinePrefs()).focus, newId(), now, true))
  return { summary: 'Skipped ahead' }
})
/** Asked by every page and the worker when it is over: the first one does it, the others find nothing to do. */
timerAction('timer.finish', 'End a phase that is over', 'Does nothing before its time.', none, async (ctx, _i, now) => {
  const t = await getTimer()
  if (!t || !isOver(t, now)) return { result: null, summary: 'Not over yet' }
  await keep(ctx, t, now)
  const next = nextTimer(t, (await getRoutinePrefs()).focus, newId(), now)
  await put(next)
  return { result: { finished: t, next }, summary: `Finished${quoted(t.title)}` }
})
