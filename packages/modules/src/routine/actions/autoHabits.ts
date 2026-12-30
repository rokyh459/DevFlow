import { z } from 'zod'
import { isOn } from '@devflow/core/modules/flags'
import { db } from '@devflow/core/database/db'
import { cachedContributions, refreshContributions } from '@devflow/core/github/contributions'
import { autoFound, isAuto } from '@devflow/core/routine/auto'
import { dayAt, dayId, plusDays } from '@devflow/core/routine/day'
import { getRoutinePrefs } from '@devflow/core/routine/prefs'
import { getAuth } from '@devflow/core/session'
import { defineAction, execute } from '@devflow/core/actions/registry'

/* Writes down what habits that check themselves have reached (routine/auto.ts). */

defineAction({
  name: 'day.auto', title: 'Fill in habits that check themselves', internal: true, quiet: true,
  description: 'Values found in finished tasks, focus time or GitHub. What the person set stays.',
  input: z.object({ found: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), habitId: z.string(), value: z.number().min(0) }).strict()).max(5000) }).strict(),
  async run(ctx, { found }) {
    for (const { date, habitId, value } of found) {
      const id = dayId(date), day = await ctx.get('day', id) ?? await ctx.create('day', { date }, id), was = day.log[habitId]
      // Set by hand since it was looked up.
      if (isAuto(was)) await ctx.update('day', id, { log: { ...day.log, [habitId]: { ...was, value, auto: true, at: ctx.now } } })
    }
    return { summary: 'Filled in habits' }
  },
})

const live = (r: { deletedAt: string | null }) => !r.deletedAt
/** Looks at the sources and writes what is new. `read`: GitHub is asked first, at most every quarter of an hour. */
export async function fillHabits({ read = false, now = new Date() } = {}) {
  const habits = await db.habits.filter(h => live(h) && h.checkedBy !== 'me' && !h.archivedOn).toArray()
  if (!habits.length) return
  const uses = (s: string) => habits.some(h => h.checkedBy === s), login = uses('github') && isOn('github.account') ? (await getAuth())?.login : undefined
  // Without a connection what was read before still counts.
  if (login && read) await refreshContributions(login).catch(e => console.warn('[DevFlow] contributions:', (e as Error).message))
  const kept = login ? await cachedContributions(login) : null, { dayEnds } = await getRoutinePrefs(), today = dayAt(now, dayEnds)
  const [routines, days, tasks] = await Promise.all([db.routines.toArray(), db.days.where('date').aboveOrEqual(plusDays(today, -7)).toArray(), uses('tasks') || uses('focus') ? db.tasks.toArray() : []])
  const found = autoFound({ routines, habits, tasks, days: new Map(days.map(d => [d.date, d])), github: kept && new Map(kept.days.map(d => [d.date, d.count])) }, today, dayEnds)
  if (found.length) await execute('day.auto', { found }, { via: 'system', actor: null })
}
