import { ActionError } from '../actions/registry'
import { db } from '../database/db'
import type { Money, MoneyDebt, MoneyEntry } from '../model/schemas'
import { moneyText } from './currency'
import { addsTo, debtsOf, lendingOf } from './sums'
import { entriesOf } from './owned'

/* What has to be true of a loan and its payments: never more back than was lent, and never a loan without its amount. */

type Payment = Extract<Money, { kind: 'debt' }>
export const lendingOfLoan = async (debt: MoneyDebt) => lendingOf(debt, await entriesOf(debt.id))

/** Before a loan's amount changes, by `more` or `less` than it is. */
export async function checkTotal(debt: MoneyDebt, change: number) {
  const { total, back } = debtsOf([debt], await entriesOf(debt.id)).get(debt.id)!
  if (change < 0 && total + change < back) throw new ActionError(`${moneyText(back, debt.currency)} already came back, so it can’t be less.`)
}

/** Before a payment is kept. `before` is what it was, `id` whose. */
export async function checkPayment(debt: MoneyDebt, m: Payment, before?: { id: string; money: Payment }) {
  const all = await entriesOf(debt.id), rest = all.filter(e => e.id !== before?.id), was = before?.money.debtId === debt.id ? before.money : undefined
  if (was && lendingOf(debt, all)?.id === before!.id && m.way !== was.way) throw new ActionError('This is what the loan started with. Add what came back as a payment.')
  const { total, left } = debtsOf([debt], rest).get(debt.id)!
  if (addsTo(debt, m)) return was && addsTo(debt, was) ? checkTotal(debt, m.amount - was.amount) : undefined
  // One from before this was checked can still get smaller, or another note.
  if (m.amount <= left || (was && !addsTo(debt, was) && m.amount <= was.amount)) return
  throw new ActionError(total ? `Only ${moneyText(Math.max(0, left), debt.currency)} is left.` : 'Set the amount of the loan first.')
}

export async function checkPaymentDelete(entry: MoneyEntry) {
  const m = entry.money, debt = m.kind === 'debt' ? await db.moneyDebts.get(m.debtId) : undefined
  if (m.kind !== 'debt' || !debt || debt.deletedAt || !addsTo(debt, m)) return
  if ((await lendingOfLoan(debt))?.id === entry.id) throw new ActionError('This is what the loan started with. Delete the loan instead.')
  await checkTotal(debt, -m.amount)
}
