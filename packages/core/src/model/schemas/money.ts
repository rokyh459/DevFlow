import { z } from 'zod'
import { dayDate, record, ref } from './base'

/* ── Money (core/money): what is earned and spent. ── */

export const ACCOUNT_KIND = ['cash', 'bank', 'card', 'wallet'] as const
export const MONEY_KIND = ['expense', 'income'] as const
export const DEBT_WAY = ['lent', 'borrowed'] as const
export const PLAN_KIND = ['income', 'bill', 'budget'] as const
export const monthText = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM').describe('YYYY-MM')

export const currencyCode = z.string().regex(/^[A-Z]{3}$/, 'Use a code of three letters, like USD').describe('ISO 4217 code')
/** Never with a fraction: a sum of whole numbers is exact. Far below where JavaScript stops counting one by one. */
const minor = z.number().int().max(1e14, 'That amount is too big')
/** Can be below zero: what there is, not what was paid. */
export const minorAmount = minor.min(-1e14)
const amount = minor.positive('The amount has to be more than zero').describe('In the smallest unit of the currency: 12.50 USD is 1250')
/** Text, as 0.1 has no exact number. */
export const rateText = z.string().regex(/^\d{1,12}(\.\d{1,12})?$/, 'Use a number like 122.5').refine(r => Number(r) > 0, 'The rate has to be more than zero')

export const moneyAccountSchema = record({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(ACCOUNT_KIND).default('cash'),
  currency: currencyCode.describe('Can’t change once it has entries'),
  opening: minor.min(-1e14).default(0).describe('What was in it before the first entry, in the smallest unit'),
  archived: z.boolean().default(false).describe('Not offered any more; its entries stay'),
  order: z.number().default(0),
})

export const moneyCategorySchema = record({
  name: z.string().trim().min(1).max(60),
  icon: z.string().trim().max(16).default('').describe('One emoji, or empty'),
  color: z.string().nullable().default(null),
  kind: z.enum(MONEY_KIND).default('expense'),
  order: z.number().default(0),
})

const part = z.object({ categoryId: ref.nullable().default(null), amount })
/** One category, or a receipt split over several. */
const parts = z.array(part).min(1, 'Say what it was for').max(30)
const inOrOut = {
  accountId: ref, currency: currencyCode.describe('Of the account'), amount,
  rate: rateText.nullable().default(null).describe('One unit of its currency in the main one, as it was then; null when it is the main one'),
  parts,
  original: z.object({ currency: currencyCode, amount }).nullable().default(null).describe('What was asked, when that was in another currency than the account'),
}
const addsUp = (m: { amount: number; parts: { amount: number }[] }) => m.parts.reduce((n, p) => n + p.amount, 0) === m.amount
const SPLIT = { message: 'The parts don’t add up to the amount', path: ['parts'] }
/**
 * All that has to agree, as one field. Undo and syncing go field by field: apart, an amount could come from one change
 * and its parts from another, and no longer add up.
 */
export const moneySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('expense'), ...inOrOut, refund: z.boolean().default(false).describe('Money that came back: it lowers what was spent') }).refine(addsUp, SPLIT),
  z.object({ kind: z.literal('income'), ...inOrOut }).refine(addsUp, SPLIT),
  z.object({
    kind: z.literal('transfer'), accountId: ref, currency: currencyCode, amount,
    toAccountId: ref, toCurrency: currencyCode, toAmount: amount.describe('What arrived, in the currency of the other account'),
  }),
  z.object({
    kind: z.literal('debt'), accountId: ref, currency: currencyCode, amount, debtId: ref.describe('The loan it is of'),
    way: z.enum(['out', 'in']).describe('out: it left the account, lent or paid back; in: it came into it'),
  }),
  z.object({
    kind: z.literal('save'), accountId: ref, currency: currencyCode, amount, goalId: ref.describe('What it is saved for'),
    way: z.enum(['out', 'in']).describe('out: it left the account and is set aside; in: it was taken out of the goal again'),
  }),
])
export type Money = z.infer<typeof moneySchema>

export const moneyEntrySchema = record({
  date: dayDate.describe('The day the money moved'),
  title: z.string().trim().max(200).default('').describe('What for, or from whom'),
  note: z.string().max(2000).default(''),
  money: moneySchema,
  pays: z.object({ month: monthText, line: z.string(), part: z.boolean().default(false).describe('Only a part of it: the line stays open') }).nullable().default(null)
    .describe('The bill it pays or the income it is, by month and line of the plan. It counts for that month'),
  projectId: ref.nullable().default(null).describe('The project it was for'),
  billable: z.boolean().default(false).describe('To be charged to a client'),
  receipts: z.array(ref).max(20).default([]).describe('Attached files (docs)'),
})

/** One line of a month's plan or of a template. In the main currency. */
export const planLineSchema = z.object({
  kind: z.enum(PLAN_KIND), title: z.string().trim().max(120).default(''), amount,
  categoryId: ref.nullable().default(null).describe('A budget needs one'), accountId: ref.nullable().default(null),
  day: z.number().int().min(1).max(31).nullable().default(null).describe('When it is due or comes; the last day in a shorter month'),
  months: z.array(z.number().int().min(1).max(12)).max(12).nullable().default(null).describe('In a template: only in these months'),
  order: z.number().default(0),
  at: z.string().default('').describe('When it last changed'),
})
const lines = z.record(z.string(), planLineSchema).default({})

/** What a month should bring and cost. Its id says which month (monthId). What was paid is not in it: that is worked out from the entries. */
export const moneyPlanSchema = record({ month: monthText, templateId: ref.nullable().default(null), lines })
export const moneyTemplateSchema = record({ name: z.string().trim().min(1).max(80), usual: z.boolean().default(false).describe('New months start from it'), lines })

/** Money lent to someone or borrowed from them. What is left of it is worked out from its entries. */
export const moneyDebtSchema = record({
  person: z.string().trim().min(1).max(80), way: z.enum(DEBT_WAY).describe('Who owes: the other (lent) or you (borrowed)'), currency: currencyCode,
  opening: minor.min(0).default(0).describe('What was already owed without an entry for it'),
  due: dayDate.nullable().default(null), note: z.string().max(2000).default(''),
})

/** Something to save for. What is set aside is an entry; `log` is from before it was, and is in no account. */
export const moneyGoalSchema = record({
  name: z.string().trim().min(1).max(80), icon: z.string().trim().max(16).default(''),
  target: amount.nullable().describe('In the main currency; null for the Vault, which has no end'), date: dayDate.nullable().default(null),
  log: z.record(z.string(), z.object({ date: dayDate, amount: minor.min(-1e14).describe('Below zero: taken out again'), at: z.string().default('') })).default({}),
})
