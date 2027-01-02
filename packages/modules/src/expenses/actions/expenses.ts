import { z } from 'zod'
import { ActionError, defineAction, type ActionContext } from '@devflow/core/actions/registry'
import { db } from '@devflow/core/database/db'
import { dayDate } from '@devflow/core/model/schemas/base'
import { currencyCode, minorAmount, monthText, rateText } from '@devflow/core/model/schemas/money'
import { getMoneyPrefs, MONEY_PREFS_KEY, type MoneyPrefs } from '@devflow/core/money/prefs'
import { CASH_ID, FIRST_CATEGORIES } from '@devflow/core/money/start'
import { balancesOf } from '@devflow/core/money/sums'

const keep = (ctx: ActionContext, value: MoneyPrefs) => ctx.put('kv', MONEY_PREFS_KEY, { key: MONEY_PREFS_KEY, value })

defineAction({
  name: 'expenses.start', title: 'Start with expenses', internal: true,
  description: 'Chooses the main currency, and adds a cash account and the usual categories where there are none.',
  input: z.object({ currency: currencyCode, have: minorAmount.default(0) }).strict(),
  async run(ctx, { currency, have }) {
    const prefs = await getMoneyPrefs()
    if (prefs.currency) throw new ActionError(`Your main currency is already ${prefs.currency}.`)
    await keep(ctx, { ...prefs, currency })
    if (!(await db.moneyAccounts.count())) await ctx.create('moneyAccount', { name: 'Cash', kind: 'cash', currency, opening: have, order: 1 }, CASH_ID)
    if (!(await db.moneyCategories.count())) for (const { id, ...c } of FIRST_CATEGORIES) await ctx.create('moneyCategory', c, id)
    return { summary: `Expenses are counted in ${currency}` }
  },
})

/** What is in all accounts of a currency today. */
async function mainMoney(currency: string, today: string) {
  const accounts = await db.moneyAccounts.filter(a => !a.deletedAt && a.currency === currency).toArray()
  accounts.sort((a, b) => Number(a.archived) - Number(b.archived) || a.order - b.order || a.id.localeCompare(b.id))
  const balances = balancesOf(accounts, await db.moneyEntries.filter(e => !e.deletedAt && e.date <= today).toArray())
  return { account: accounts[0], sum: [...balances.values()].reduce((a, b) => a + b, 0) }
}
defineAction({
  name: 'expenses.have', title: 'Say how much money there is', internal: true,
  description: 'All of it in the main currency, today. What it started with is changed, so it isn’t earned or spent.',
  input: z.object({ amount: minorAmount, today: dayDate }).strict(),
  async run(ctx, { amount, today }) {
    const { currency } = await getMoneyPrefs()
    if (!currency) throw new ActionError('Choose your main currency first.')
    const { account, sum } = await mainMoney(currency, today)
    if (account) await ctx.update('moneyAccount', account.id, { opening: account.opening + amount - sum })
    else await ctx.create('moneyAccount', { name: 'Cash', kind: 'cash', currency, opening: amount })
    return { summary: 'Changed how much money there is' }
  },
})

defineAction({
  name: 'expenses.prefs.update', title: 'Change the settings of expenses', internal: true,
  description: 'The main currency, and the rates offered for the others. A rate of null takes it away.',
  input: z.object({ currency: currencyCode.optional(), rates: z.record(currencyCode, rateText.nullable()).optional(), accounts: z.boolean().optional(),
    vaultNotNow: monthText.optional() }).strict(),
  async run(ctx, { currency, rates, accounts, vaultNotNow }) {
    const before = await getMoneyPrefs(), next: MoneyPrefs = { ...before, currency: currency ?? before.currency, accounts: accounts ?? before.accounts,
      vaultNotNow: vaultNotNow ?? before.vaultNotNow, rates: { ...before.rates } }
    if (currency && before.currency && currency !== before.currency) {
      // Every rate was typed against the old one. In Trash they count too, as they can come back.
      if (await db.moneyEntries.count()) throw new ActionError(`Your transactions are counted in ${before.currency}, so it stays your main currency.`)
      next.rates = {}
    }
    for (const [code, rate] of Object.entries(rates ?? {})) { if (rate === null || code === next.currency) delete next.rates[code]; else next.rates[code] = rate }
    await keep(ctx, next)
    return { summary: 'Changed the settings of expenses' }
  },
})
