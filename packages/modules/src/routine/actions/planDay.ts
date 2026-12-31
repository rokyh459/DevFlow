import { isWeekend, timed } from '@devflow/core/routine/times'
import { z } from 'zod'
import { BLOCK_MINUTES, isClosed } from '@devflow/core/model/plan'
import { newId } from '@devflow/core/model/ids'
import type { Day } from '@devflow/core/model/schemas'
import { dayId, plusDays } from '@devflow/core/routine/day'
import { today } from '@devflow/core/routine/history'
import { getRoutinePrefs } from '@devflow/core/routine/prefs'
import { quoted } from '@devflow/core/actions/entities/shared'
import { ActionError, defineAction, type ActionContext } from '@devflow/core/actions/registry'

/* Planning a day: its blocks, one entry each in the day's record. */

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-22').refine(d => { const t = Date.parse(`${d}T00:00:00Z`); return !Number.isNaN(t) && new Date(t).toISOString().startsWith(d) }, 'There is no such day')
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM')
const dayOf = async (ctx: ActionContext, on: string): Promise<Day> => await ctx.get('day', dayId(on)) ?? await ctx.create('day', { date: on }, dayId(on))

defineAction({
  name: 'day.plan', title: 'Plan a block', internal: true, quiet: true,
  description: 'Adds, changes or removes a block of a day: a task, anything with a title, or a routine at another time on that day only.',
  input: z.object({
    date: date.optional(), id: z.string().optional(), taskId: z.string().optional(), routineId: z.string().optional(), title: z.string().trim().max(200).optional(),
    start: hhmm.nullable().optional(), minutes: z.number().int().min(5).max(1440).optional(), outcome: z.enum(['done']).nullable().optional(), remove: z.boolean().optional(),
  }).strict(),
  async run(ctx, i) {
    const prefs = await getRoutinePrefs(), day = await dayOf(ctx, i.date ?? await today(ctx))
    // A routine is at one time a day: its block has its id.
    const id = i.id ?? i.routineId ?? newId(), { [id]: was, ...others } = day.blocks
    if (i.remove) {
      if (was) await ctx.update('day', day.id, { blocks: others })
      return { result: { id }, summary: 'Took it off the plan' }
    }
    if (i.id && !was) throw new ActionError('That block isn’t in the plan any more.', 'not_found')
    const taskId = was?.taskId ?? i.taskId, routineId = was?.routineId ?? i.routineId
    const task = taskId ? await ctx.need('task', taskId) : null, usual = routineId ? await ctx.need('routine', routineId) : null, routine = usual && timed(usual, isWeekend(day.date, prefs.weekend))
    if (!was && task && isClosed(task)) throw new ActionError('That task is finished already.')
    const title = task || routine ? undefined : i.title ?? was?.title
    if (!task && !routine && !title) throw new ActionError('Say what the time is for.')
    if (routine && i.start === null) throw new ActionError('Choose a time for it.')
    const block = {
      ...(taskId ? { taskId } : {}), ...(routineId ? { routineId } : {}), ...(title ? { title } : {}),
      start: i.start !== undefined ? i.start : was?.start ?? (routine?.time || null),
      minutes: i.minutes ?? was?.minutes ?? (task && BLOCK_MINUTES[task.size ?? '']) ?? routine?.minutes ?? prefs.plan.minutes,
      order: was?.order ?? 0, outcome: i.outcome !== undefined ? i.outcome : was?.outcome ?? null, at: ctx.now,
    }
    await ctx.update('day', day.id, { blocks: { ...others, [id]: block } })
    return { result: { id }, summary: `${was ? 'Changed' : 'Planned'}${quoted(task?.title ?? routine?.title ?? title!)}` }
  },
})

defineAction({
  name: 'day.carry', title: 'Move or drop unfinished blocks', internal: true, quiet: true,
  description: 'Blocks that weren’t done go to another day, without a time, or are dropped.',
  input: z.object({ items: z.array(z.object({ date, id: z.string(), to: date.nullable() }).strict()).min(1).max(200) }).strict(),
  async run(ctx, { items }) {
    const now = await today(ctx)
    let moved = 0, dropped = 0
    for (const { date: from, id, to } of items) {
      if (to && to < now) throw new ActionError('That day is over.')
      const day = await dayOf(ctx, from), block = day.blocks[id]
      // One with an outcome was answered for in another window.
      if (!block || block.routineId || block.outcome || to === from) continue
      await ctx.update('day', day.id, { blocks: { ...day.blocks, [id]: { ...block, outcome: to ? 'moved' : 'dropped', at: ctx.now } } })
      if (!to) { dropped++; continue }
      moved++
      const next = await dayOf(ctx, to)
      // It keeps its id: two computers that move the same one make one, not two.
      await ctx.update('day', next.id, { blocks: { ...next.blocks, [id]: { ...block, start: null, outcome: null, at: ctx.now } } })
    }
    const days = [...new Set(items.map(i => i.to).filter(Boolean))], where = days.length !== 1 ? '' : days[0] === now ? ' to today' : days[0] === plusDays(now, 1) ? ' to tomorrow' : ` to ${days[0]}`
    return { result: { moved, dropped }, summary: [moved && `Moved ${moved}${where}`, dropped && `${moved ? 'dropped' : 'Dropped'} ${dropped}`].filter(Boolean).join(', ') || 'Nothing to move' }
  },
})
