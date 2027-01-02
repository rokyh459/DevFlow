import { z } from 'zod'
import { ActionError, defineAction, type ActionContext } from '@devflow/core/actions/registry'
import { db } from '@devflow/core/database/db'
import { idFor } from '@devflow/core/model/ids'
import { monthText } from '@devflow/core/model/schemas/money'
import { beforeMoney } from '@devflow/core/money/check'
import { moneyText } from '@devflow/core/money/currency'
import { dueOn } from '@devflow/core/money/plan'
import { getMoneyPrefs } from '@devflow/core/money/prefs'
import { VAULT_ID } from '@devflow/core/money/start'
import { mainAccount, savedOf } from '@devflow/core/money/sums'
import { leftoverOf, withVault } from '@devflow/core/money/vault'

/* The Vault (core/money/vault.ts). Each of these is one Undo. */

const live = <T extends { deletedAt: string | null }>(rows: T[]) => rows.filter(r => !r.deletedAt)
/** What is set aside is in the main currency, and so is the account it leaves. */
async function save(ctx: ActionContext, main: string, date: string, goalId: string, amount: number, way: 'in' | 'out', id?: string) {
  const accounts = live(await db.moneyAccounts.toArray()).filter(a => a.currency === main).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)), account = mainAccount(accounts, main)
  if (!account) throw new ActionError(`Add an account in ${main} first.`)
  const money = { kind: 'save', accountId: account.id, currency: main, amount, goalId, way }
  await ctx.create('moneyEntry', await beforeMoney('moneyEntry', ctx, { date, money } as never), id && !await ctx.get('moneyEntry', id) ? id : undefined)
}
async function mainCurrency() {
  const prefs = await getMoneyPrefs()
  if (!prefs.currency) throw new ActionError('Choose your main currency first.')
  return { main: prefs.currency, rates: prefs.rates }
}

defineAction({
  name: 'expenses.vault.move', title: 'Move what a month left to the Vault', internal: true,
  description: 'All that is left of a month that is over goes into the Vault, on its last day. After a month that spent too much, what is missing comes out of it.',
  input: z.object({ month: monthText }).strict(),
  async run(ctx, { month }) {
    const { main, rates } = await mainCurrency(), d = new Date(ctx.now), now = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    const [entries, kept, plans, templates] = await Promise.all([db.moneyEntries.toArray(), db.moneyGoals.toArray(), db.moneyPlans.toArray(), db.moneyTemplates.toArray()])
    const goals = withVault(live(kept)), own = live(entries), left = leftoverOf({ entries: own, goals, plans, templates, main, rates }, savedOf(goals, own).get(VAULT_ID)!, month, now)
    if (!left?.move) throw new ActionError('Nothing is left of that month to move.')
    // Moved on two devices before they hear of each other, it still goes there once.
    await save(ctx, main, dueOn(month, 31), VAULT_ID, Math.abs(left.move), left.move > 0 ? 'out' : 'in', idFor(`vault:${month}`, Date.parse(month)))
    return { summary: `${left.move > 0 ? 'Moved' : 'Took'} ${moneyText(Math.abs(left.move), main)} ${left.move > 0 ? 'to' : 'from'} the Vault` }
  },
})

defineAction({
  name: 'expenses.goal.fromVault', title: 'Fill a goal from the Vault', internal: true,
  description: 'What you have stays the same: it only changes its place.',
  input: z.object({ id: z.string(), amount: z.number().int().positive(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD') }).strict(),
  async run(ctx, { id, amount, date }) {
    if (id === VAULT_ID) throw new ActionError('Choose another goal than the Vault.')
    const goal = await ctx.need('moneyGoal', id), { main } = await mainCurrency()
    await save(ctx, main, date, VAULT_ID, amount, 'in')
    await save(ctx, main, date, id, amount, 'out')
    return { summary: `Moved ${moneyText(amount, main)} from the Vault to “${goal.name}”` }
  },
})
