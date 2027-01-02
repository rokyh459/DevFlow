import { z } from 'zod'
import { ActionError, defineAction, type ActionContext } from '@devflow/core/actions/registry'
import { beforeMoney } from '@devflow/core/money/check'
import { checkTotal, lendingOfLoan } from '@devflow/core/money/loans'
import { withoutOld } from '@devflow/core/money/savings'
import { DEBT_WAY } from '@devflow/core/model/schemas/money'

/* Loans and savings goals. A payment of a loan, or what is set aside, is an entry like any other (core/money/check.ts). */

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')

const loan = {
  person: z.string().trim().min(1).max(80), way: z.enum(DEBT_WAY), currency: z.string(), amount: z.number().int().positive(), accountId: z.string().nullable().default(null),
  date: day, due: day.nullable().default(null), note: z.string().max(2000).default(''),
}
interface Lending { accountId: string; currency: string; amount: number; way: 'lent' | 'borrowed'; date: string }
async function lend(ctx: ActionContext, debtId: string, { way, date, ...of }: Lending) {
  const money = { kind: 'debt', ...of, debtId, way: way === 'lent' ? 'out' : 'in' }
  await ctx.create('moneyEntry', await beforeMoney('moneyEntry', ctx, { date, money } as never))
}

defineAction({
  name: 'expenses.loan.start', title: 'Add a loan', internal: true,
  description: 'What you lent or borrowed. With an account the money leaves or enters it that day; without one it was before.',
  input: z.object(loan).strict(),
  async run(ctx, { amount, accountId, date, ...of }) {
    const debt = await ctx.create('moneyDebt', { ...of, opening: accountId ? 0 : amount })
    if (accountId) await lend(ctx, debt.id, { accountId, currency: of.currency, amount, way: of.way, date })
    return { result: debt, summary: of.way === 'lent' ? `Lent money to ${of.person}` : `Borrowed money from ${of.person}` }
  },
})

defineAction({
  name: 'expenses.loan.update', title: 'Change a loan', internal: true,
  description: 'All of it at once: what was lent is an entry when it left an account, and is changed there.',
  input: z.object({ id: z.string(), ...loan }).strict(),
  async run(ctx, { id, amount, accountId, date, ...of }) {
    const debt = await ctx.need('moneyDebt', id), first = await lendingOfLoan(debt), was = first ? first.money.amount : debt.opening
    if (accountId && debt.opening) throw new ActionError('This loan is from before, so its money was in no account.')
    await checkTotal(debt, amount - was)
    const patch = await beforeMoney('moneyDebt', ctx, of, debt), kept = await ctx.update('moneyDebt', id, accountId ? patch : { ...patch, opening: amount })
    if (first && accountId) {
      const money = { ...first.money, accountId, amount }
      await ctx.update('moneyEntry', first.id, await beforeMoney('moneyEntry', ctx, { date, money } as never, first))
    } else if (accountId) await lend(ctx, id, { accountId, currency: of.currency, amount, way: of.way, date })
    else if (first) await ctx.trash('moneyEntry', first.id, ctx.now)
    return { result: kept, summary: `Changed the loan of ${kept.person}` }
  },
})

defineAction({
  name: 'expenses.goal.forget', title: 'Remove an old amount from a goal', internal: true,
  description: 'One from before savings were entries. No account changes.',
  input: z.object({ id: z.string(), entry: z.string() }).strict(),
  async run(ctx, { id, entry }) {
    const goal = await ctx.need('moneyGoal', id)
    return { result: await ctx.update('moneyGoal', id, { log: await withoutOld(goal, entry) }), summary: `Removed an amount from “${goal.name}”` }
  },
})
