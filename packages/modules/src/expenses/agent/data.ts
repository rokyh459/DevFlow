import { ActionError } from '@devflow/core/actions/registry'
import { db } from '@devflow/core/database/db'
import type { MoneyAccount, MoneyCategory } from '@devflow/core/model/schemas'
import { getMoneyPrefs } from '@devflow/core/money/prefs'
import { withVault } from '@devflow/core/money/vault'
import { dayAt } from '@devflow/core/routine/day'

/** Everything about money that is there, as agents need it. */
export async function readMoney() {
  const live = async <T extends { deletedAt: string | null }>(rows: Promise<T[]>) => (await rows).filter(r => !r.deletedAt), prefs = await getMoneyPrefs()
  if (!prefs.currency) throw new ActionError('Expenses aren’t set up yet. The person chooses the main currency on the Expenses page first.')
  const [accounts, categories, entries, plans, templates, debts, goals] = await Promise.all([
    live(db.moneyAccounts.toArray()), live(db.moneyCategories.toArray()), live(db.moneyEntries.toArray()), live(db.moneyPlans.toArray()), live(db.moneyTemplates.toArray()),
    live(db.moneyDebts.toArray()), live(db.moneyGoals.toArray()),
  ])
  accounts.sort((a, b) => Number(a.archived) - Number(b.archived) || a.order - b.order || a.id.localeCompare(b.id))
  entries.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
  return { prefs, main: prefs.currency, today: dayAt(new Date(), '00:00'), accounts, categories, entries, plans, templates, debts, goals: withVault(goals) }
}
export type AgentMoney = Awaited<ReturnType<typeof readMoney>>

const fold = (s: string) => s.normalize('NFKC').trim().toLowerCase()
/** By its id or its name: an agent hears “groceries”, not an id. */
function one<T extends { id: string; name: string }>(list: T[], asked: string, what: string): T {
  const found = list.find(x => x.id === asked), named = found ? [found] : list.filter(x => fold(x.name) === fold(asked))
  if (named.length === 1) return named[0]
  if (named.length) throw new ActionError(`There are several with the name “${asked}”. Use an id of expenses_get what:setup.`)
  throw new ActionError(`There is no ${what} “${asked}”. There is: ${list.map(x => x.name).join(', ') || 'none yet'}.`, 'not_found')
}
export const accountIn = (d: AgentMoney, asked: string): MoneyAccount => one(d.accounts, asked, 'account')
export const categoryIn = (d: AgentMoney, asked: string, kind: MoneyCategory['kind']): string => one(d.categories.filter(c => c.kind === kind), asked,
  `category for ${kind === 'income' ? 'income' : 'expenses'}`).id
