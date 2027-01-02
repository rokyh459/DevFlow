import { db } from '@devflow/core/database/db'
import type { MoneyCategory, MoneyEntry, MoneyPlan, MoneyTemplate } from '@devflow/core/model/schemas'
import { moneyText } from '@devflow/core/money/currency'
import { dueOn, planFor, planView } from '@devflow/core/money/plan'
import { getMoneyPrefs } from '@devflow/core/money/prefs'
import { ahead, type Ahead } from '@devflow/core/notify/ahead'
import type { NotifyInput } from '@devflow/core/notify/notify'
import { dayAt } from '@devflow/core/routine/day'

/* What money tells: a bill on its day, and a budget that is nearly or all used up. */

const FROM = '09:00', NEARLY = 0.8
export interface MoneyRows { entries: MoneyEntry[]; plans: MoneyPlan[]; templates: MoneyTemplate[]; categories: MoneyCategory[]; main: string | null }

export function moneyNotices({ entries, plans, templates, categories, main }: MoneyRows, now: Date): NotifyInput[] {
  const today = dayAt(now, '00:00'), month = today.slice(0, 7), plan = main && planFor(month, plans, templates, month)
  if (!main || !plan) return []
  const view = planView(plan.lines, entries, month, main), say = (n: number) => moneyText(n, main), route = 'expenses',
    time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  const bills = time < FROM ? [] : view.bills.filter(s => !s.closed && s.line.day && dueOn(month, s.line.day) === today)
  const used = view.budgets.filter(s => s.done >= s.line.amount * NEARLY)
  return [
    ...bills.map(s => ({ kind: 'app.bill', dedupeKey: `bill:${month}:${s.id}`, route, title: `${s.line.title} is due today`, body: say(s.left) })),
    ...used.map(s => {
      const name = categories.find(c => c.id === s.line.categoryId)?.name ?? 'A budget', all = s.left <= 0
      return { kind: 'app.budget', dedupeKey: `budget:${month}:${s.id}:${all ? 'all' : 'nearly'}`, route, title: all ? `${name}: the budget is used up` : `${name}: ${say(s.left)} left`,
        body: `${say(s.done)} of ${say(s.line.amount)} this month` }
    }),
  ]
}

async function read(now: Date): Promise<MoneyRows> {
  const live = (r: { deletedAt: string | null }) => !r.deletedAt, month = dayAt(now, '00:00').slice(0, 7)
  const [plans, templates, categories, prefs] = await Promise.all([
    db.moneyPlans.where('month').belowOrEqual(month).toArray(), db.moneyTemplates.toArray(), db.moneyCategories.toArray(), getMoneyPrefs(),
  ])
  // Without a plan there is nothing to say, and no reason to read what was spent.
  const some = plans.some(live) || templates.some(t => live(t) && t.usual)
  return { plans, templates, categories, main: prefs.currency, entries: some ? await db.moneyEntries.filter(live).toArray() : [] }
}
export const moneySource = async (now = new Date()) => moneyNotices(await read(now), now)
export async function moneyAhead(from: number, to: number): Promise<Ahead[]> {
  const rows = await read(new Date(from))
  return ahead(now => moneyNotices(rows, now), from, to, 12 * 60 * 60_000)
}
