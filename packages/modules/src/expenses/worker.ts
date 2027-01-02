import { execute } from '@devflow/core/actions/registry'
import { db } from '@devflow/core/database/db'
import type { WorkerPart } from '@devflow/core/modules/worker'
import { monthId, planFor } from '@devflow/core/money/plan'
import { dayAt } from '@devflow/core/routine/day'
import { moneyAhead, moneySource } from './notify'

/** The month that began is written down as it is now, so what changes later doesn't change it. */
export async function startMonth(now = new Date()) {
  const month = dayAt(now, '00:00').slice(0, 7)
  if (await db.moneyPlans.get(monthId(month))) return
  if (planFor(month, await db.moneyPlans.toArray(), await db.moneyTemplates.toArray(), month)) await execute('expenses.month.start', { month }, { via: 'system' })
}

export const expensesWorker: WorkerPart = {
  tick: [{ module: 'expenses.plan', name: 'month plan', run: () => startMonth() }],
  notices: [{ module: 'expenses.plan', name: 'expenses', now: () => moneySource(), ahead: moneyAhead }],
}
