import { ActionError, type ActionContext } from '../actions/registry'
import { db } from '../database/db'
import type { Money, MoneyEntry, MoneyPlan, PlanLine } from '../model/schemas'
import { lineOf, monthId, planFor, type Lines } from './plan'

/* Writing a month's plan. Reading and counting it: plan.ts. */

const thisMonth = (now: string) => { const d = new Date(now); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }

export async function writePlan(ctx: ActionContext, month: string, lines: Lines, templateId: string | null): Promise<MoneyPlan> {
  const id = monthId(month), had = await ctx.get('moneyPlan', id)
  if (!had) return ctx.create('moneyPlan', { month, templateId, lines }, id)
  if (had.deletedAt) await ctx.trash('moneyPlan', id, null)
  return ctx.update('moneyPlan', id, { lines, templateId })
}

/** The plan of a month, written down if it only followed what comes every month until now. */
export async function startedPlan(ctx: ActionContext, month: string): Promise<MoneyPlan | null> {
  const plans = await db.moneyPlans.toArray(), own = plans.find(p => p.month === month && !p.deletedAt)
  if (own) return own
  const next = planFor(month, plans, await db.moneyTemplates.toArray(), thisMonth(ctx.now))
  return next && writePlan(ctx, month, next.lines, next.templateId)
}

export async function checkPays(ctx: ActionContext, pays: NonNullable<MoneyEntry['pays']>, money: Money) {
  const plan = await startedPlan(ctx, pays.month), line = plan?.lines[pays.line]
  if (!line) throw new ActionError('That isn’t in the month’s plan any more.', 'not_found')
  if ((money.kind !== 'income' && money.kind !== 'expense') || line.kind !== (money.kind === 'income' ? 'income' : 'bill')) throw new ActionError(`“${line.title}” can’t be paid with this.`)
  if (money.kind === 'expense' && money.refund) throw new ActionError('A refund doesn’t pay a bill.')
}

/** A line as it may be kept. */
export async function checkLine(ctx: ActionContext, line: PlanLine, id: string, lines: Lines) {
  if (line.kind === 'budget') {
    if (!line.categoryId) throw new ActionError('Choose a category for the budget.')
    if (Object.entries(lines).some(([k, l]) => k !== id && l.kind === 'budget' && l.categoryId === line.categoryId)) throw new ActionError('That category already has a budget.', 'conflict')
  } else if (!line.title) throw new ActionError('Give it a name.')
  if (lines[id] && lines[id].kind !== line.kind) throw new ActionError('A line stays income, a bill or a budget. Add another one instead.')
  if (line.categoryId && line.categoryId !== lines[id]?.categoryId) {
    const c = await ctx.need('moneyCategory', line.categoryId)
    if ((c.kind === 'income') !== (line.kind === 'income')) throw new ActionError(`“${c.name}” is for ${c.kind === 'income' ? 'income' : 'expenses'}.`)
  }
  if (line.accountId && line.accountId !== lines[id]?.accountId) await ctx.need('moneyAccount', line.accountId)
}

/** Where a line is in another month. A category has one budget, so that is found by its category when its id isn't there. */
export const placeOf = (lines: Lines, id: string, like: Pick<PlanLine, 'kind' | 'categoryId'>) =>
  (like.kind === 'budget' && !lines[id] ? Object.keys(lines).find(k => lines[k].kind === 'budget' && lines[k].categoryId === like.categoryId) : undefined) ?? id
/** With a line put in, changed or taken out (null). */
export function withLine(lines: Lines, id: string, next: PlanLine | null): Lines {
  const { [id]: had, ...rest } = lines
  return next ? { ...rest, [id]: { ...next, months: had?.months ?? null } } : rest
}
/** The lines of a month that something was paid on. */
export async function paidIn(month: string, lines: Lines): Promise<Set<string>> {
  const entries = await db.moneyEntries.filter(e => !e.deletedAt && e.pays?.month === month).toArray()
  return new Set(entries.filter(e => lineOf(e, lines)).map(e => e.pays!.line))
}
