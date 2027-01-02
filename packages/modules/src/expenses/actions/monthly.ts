import { z } from 'zod'
import { ActionError, defineAction, type ActionContext } from '@devflow/core/actions/registry'
import { db } from '@devflow/core/database/db'
import { newId } from '@devflow/core/model/ids'
import type { PlanLine } from '@devflow/core/model/schemas'
import { monthText, planLineSchema } from '@devflow/core/model/schemas/money'
import { usualOf } from '@devflow/core/money/plan'
import { checkLine, paidIn, placeOf, startedPlan, withLine, writePlan } from '@devflow/core/money/planned'

/*
 * What comes every month: bills, income, and what a category may cost. Each month keeps its own, so those gone by stay
 * as they were; the usual template has what the next ones start with. Paying is an entry with `pays` (core/money/check.ts).
 */

const line = planLineSchema.omit({ at: true, order: true, months: true })

/** What new months start with. The first time it is all that the newest one has. */
async function usualFor(ctx: ActionContext) {
  const usual = usualOf(await db.moneyTemplates.toArray())
  if (usual) return usual
  const newest = (await db.moneyPlans.orderBy('month').filter(p => !p.deletedAt).last())?.lines ?? {}
  return ctx.create('moneyTemplate', { name: 'Every month', usual: true, lines: newest })
}

defineAction({
  name: 'expenses.monthly.line', title: 'Add, change or remove a bill, income or budget', internal: true,
  description: 'In a month and, with every, in all that come after it; months before stay as they are. A line of null removes it; what was paid on it stays.',
  input: z.object({ month: monthText, id: z.string().optional(), line: line.nullable(), every: z.boolean().default(true) }).strict(),
  async run(ctx, { month, id = newId(), line: next, every }) {
    const plan = await startedPlan(ctx, month) ?? await writePlan(ctx, month, {}, null), had = plan.lines[id]
    if (!next && !had) throw new ActionError('That isn’t there any more.', 'not_found')
    const order = had?.order ?? Math.max(0, ...Object.values(plan.lines).map(l => l.order)) + 1
    const full: PlanLine | null = next && { ...next, months: null, order, at: ctx.now }
    if (full) await checkLine(ctx, full, id, plan.lines)
    // Before it changes: what comes only once is not in what every month starts with.
    const usual = await usualFor(ctx), result = await ctx.update('moneyPlan', plan.id, { lines: withLine(plan.lines, id, full) })
    const keep = every ? full : null, like = had ?? next!, at = placeOf(usual.lines, id, like)
    if (keep || usual.lines[at]) await ctx.update('moneyTemplate', usual.id, { lines: withLine(usual.lines, at, keep) })
    for (const later of await db.moneyPlans.where('month').above(month).filter(p => !p.deletedAt).toArray()) {
      const there = placeOf(later.lines, id, like)
      if (!keep && (!later.lines[there] || (await paidIn(later.month, later.lines)).has(there))) continue
      await ctx.update('moneyPlan', later.id, { lines: withLine(later.lines, there, keep) })
    }
    const name = (next ?? had).title
    return { result, summary: `${!next ? 'Removed' : had ? 'Changed' : 'Added'}${name ? ` “${name}”` : ' a limit'}` }
  },
})

defineAction({
  name: 'expenses.month.start', title: 'Start a month', internal: true,
  description: 'Writes down what a month starts with, so changing that later doesn’t change it.',
  input: z.object({ month: monthText }).strict(),
  async run(ctx, { month }) { return { result: await startedPlan(ctx, month), summary: `Started ${month}` } },
})
