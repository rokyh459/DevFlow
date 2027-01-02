import type { ActionContext } from '../actions/registry'
import type { MoneyEntry, MoneyGoal, MoneyPlan, MoneyTemplate } from '../model/schemas'
import { monthBeside, planFor, planView } from './plan'
import { flowOf, periodOf } from './report'
import { VAULT_ID } from './start'

/* The Vault: where what is left of a month goes. It is a goal without an amount to reach, so what is in it is counted like any saving. */

const VAULT = { name: 'Vault', icon: '', target: null }
/** With the Vault first, also before anything was put in it. */
export function withVault(goals: readonly MoneyGoal[]): MoneyGoal[] {
  const vault = goals.find(g => g.id === VAULT_ID) ?? { ...VAULT, id: VAULT_ID, date: null, log: {}, createdAt: '', updatedAt: '', deletedAt: null, via: 'system' } as MoneyGoal
  return [vault, ...goals.filter(g => g.id !== VAULT_ID)]
}
/** Written down with the first money that goes into it. */
export async function startedVault(ctx: ActionContext): Promise<MoneyGoal> {
  const had = await ctx.get('moneyGoal', VAULT_ID)
  if (!had) return ctx.create('moneyGoal', VAULT, VAULT_ID)
  if (had.deletedAt) await ctx.trash('moneyGoal', VAULT_ID, null)
  return { ...had, deletedAt: null }
}

export interface Leftover {
  month: string
  /** Bills of it that aren't paid: until they are, what is left isn't known. */
  bills: number
  /** Below zero: more went out than came in. */
  left: number
  /** What goes into the Vault for it, or comes out (below zero), as far as there is something in it. */
  move: number
}
interface LeftInput {
  entries: readonly MoneyEntry[]; goals: readonly Pick<MoneyGoal, 'log'>[]; plans: readonly MoneyPlan[]; templates: readonly MoneyTemplate[]; main: string; rates: Readonly<Record<string, string>>
}
/** What a month that is over left. Null when that is nothing, or can't be told, as something in it has no exchange rate. */
export function leftoverOf(d: LeftInput, inVault: number, month: string, now: string): Leftover | null {
  const { left, unknown } = flowOf(d, periodOf('month', `${month}-01`)), plan = planFor(month, d.plans, d.templates, now)
  if (unknown || month >= now) return null
  const bills = plan ? planView(plan.lines, d.entries, month, d.main).bills.filter(b => !b.closed).length : 0, move = left > 0 ? left : -Math.min(-left, Math.max(0, inVault))
  return bills || move ? { month, bills, left, move: move || 0 } : null
}
/** The month whose rest is asked about now. */
export const monthOver = (now: string) => monthBeside(now, -1)
