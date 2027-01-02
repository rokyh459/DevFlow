import { z } from 'zod'
import { defineAction } from '@devflow/core/actions/registry'
import { dayDate } from '@devflow/core/model/schemas/base'
import { beforeMoney } from '@devflow/core/money/check'

/** As many as one Undo takes back without the browser standing still. */
export const MOST_ROWS = 2000

defineAction({
  name: 'expenses.import', title: 'Add transactions from a file', internal: true,
  description: 'Into one account, in its currency. An amount below zero was spent. One Undo takes all of them back.',
  input: z.object({
    accountId: z.string(), rate: z.string().nullable().default(null),
    rows: z.array(z.object({ date: dayDate, title: z.string().max(200), amount: z.number().int().refine(n => n !== 0, 'Not an amount'), categoryId: z.string().nullable() })).min(1).max(MOST_ROWS),
  }).strict(),
  async run(ctx, { accountId, rate, rows }) {
    const { currency } = await ctx.need('moneyAccount', accountId)
    for (const { date, title, amount: signed, categoryId } of rows) {
      const amount = Math.abs(signed), money = { kind: signed > 0 ? 'income' : 'expense', accountId, currency, amount, rate, parts: [{ categoryId, amount }] }
      await ctx.create('moneyEntry', await beforeMoney('moneyEntry', ctx, { date, title, money } as never))
    }
    return { summary: `Added ${rows.length === 1 ? 'one transaction' : `${rows.length} transactions`} from a file` }
  },
})
