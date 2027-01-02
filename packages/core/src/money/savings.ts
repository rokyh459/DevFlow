import { ActionError } from '../actions/registry'
import { db } from '../database/db'
import type { Money, MoneyEntry, MoneyGoal } from '../model/schemas'
import { moneyText } from './currency'
import { entriesOf } from './owned'
import { savedOf, savingOf } from './sums'

/* What has to be true of a goal: never more taken out than was set aside. */

type Saving = Extract<Money, { kind: 'save' }>
/** What is set aside for it, without one of its entries. */
async function savedWithout(goal: MoneyGoal, entryId?: string) {
  return savedOf([goal], (await entriesOf(goal.id)).filter(e => e.id !== entryId)).get(goal.id)!
}

/** Before a saving is kept. `before` is what it was, `id` whose. */
export async function checkSaving(goal: MoneyGoal, m: Saving, before?: { id: string; money: Saving }) {
  const rest = await savedWithout(goal, before?.id), was = before?.money.goalId === goal.id ? before.money : undefined
  // One that already took out too much can still get another note.
  if (rest + savingOf(m) >= 0 || (was && savingOf(m) >= savingOf(was))) return
  if (m.way === 'in') throw new ActionError(`Only ${moneyText(Math.max(0, rest), m.currency)} is set aside.`)
  throw new ActionError(TAKEN)
}
const TAKEN = 'Some of this was taken out again, so it can’t be less.'

export async function checkSavingDelete({ id, money: m }: MoneyEntry) {
  const goal = m.kind === 'save' && m.way === 'out' ? await db.moneyGoals.get(m.goalId) : undefined
  if (goal && !goal.deletedAt && (await savedWithout(goal, id)) < 0) throw new ActionError(TAKEN)
}

/** Takes out an amount from before savings were entries; what the goal has then. */
export async function withoutOld(goal: MoneyGoal, id: string): Promise<MoneyGoal['log']> {
  const { [id]: had, ...log } = goal.log
  if (!had) throw new ActionError('That isn’t there any more.', 'not_found')
  if (had.amount > 0 && (await savedWithout({ ...goal, log })) < 0) throw new ActionError(TAKEN)
  return log
}
