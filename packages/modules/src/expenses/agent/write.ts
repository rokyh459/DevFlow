import { z } from 'zod'
import { ActionError } from '@devflow/core/actions/registry'
import type { LocalDef } from '@devflow/core/agent/changes'
import type { MoneyEntry, PlanLine } from '@devflow/core/model/schemas'
import { dayDate } from '@devflow/core/model/schemas/base'
import { ACCOUNT_KIND, currencyCode, DEBT_WAY, monthText, PLAN_KIND } from '@devflow/core/model/schemas/money'
import { readAmount } from '@devflow/core/money/currency'
import { planFor } from '@devflow/core/money/plan'
import { mainAccount } from '@devflow/core/money/sums'
import { draftOf, moneyOf, type Draft } from '../draft'
import { accountIn, categoryIn, readMoney, type AgentMoney } from './data'

/*
 * What agents may change about money. They write amounts as people do (12.50) and say accounts and categories by name;
 * the rest is what the forms do, with the same checks.
 */

const amount = z.union([z.string(), z.number()]).transform(String), id = z.string()
const def = <T extends z.ZodType>(name: string, description: string, input: T, into: (i: z.output<T>, d: AgentMoney) => { action: string; input: object }): LocalDef =>
  ({ name, description, input, into: async (i: never) => into(i, await readMoney()) })
/** In the smallest unit. */
function minor(text: string, currency: string, least = 1) {
  const n = readAmount(text, currency)
  if (n === null || n < least) throw new ActionError(`“${text}” isn’t an amount in ${currency}.`)
  return n
}
const from = <T extends { id: string }>(list: T[], asked: string, what: string): T => {
  const found = list.find(x => x.id === asked)
  if (!found) throw new ActionError(`There is no ${what} ${asked}. expenses_get has the ids.`, 'not_found')
  return found
}

const part = z.object({ category: z.string().optional(), amount }).strict()
const entry = z.object({
  kind: z.enum(['expense', 'income', 'transfer']), amount, date: dayDate, account: z.string().describe('name or id'), category: z.string().describe('name or id'),
    parts: z.array(part).min(1).max(50).describe('split'),
  title: z.string().max(200), note: z.string().max(2000), to: z.string().describe('transfer: account'), arrived: amount.describe('transfer to another currency'),
  currency: currencyCode.describe('paid in another'), taken: amount.describe('then: from the account'), rate: z.string(), refund: z.boolean(),
  pays: id.nullable().describe('line of the month’s plan'), month: monthText.describe('of pays'), partly: z.boolean().describe('the line stays open'), projectId: z.string().nullable(),
    billable: z.boolean(),
}).partial().strict()

function entryInput(i: z.output<typeof entry>, d: AgentMoney, was: MoneyEntry | null) {
  const now = draftOf(was, { date: d.today, accountId: mainAccount(d.accounts, d.main)?.id ?? null }), kind = i.kind ?? now.kind, side = kind === 'income' ? 'income' : 'expense',
    fresh = kind !== now.kind
  const account = i.account ? accountIn(d, i.account).id : now.accountId, category = i.category === undefined ? undefined : i.category ? categoryIn(d, i.category, side) : null
  const changed = i.amount !== undefined || i.currency !== undefined, date = i.date ?? now.date
  const line = i.pays === undefined ? (i.partly !== undefined && now.pays ? { ...now.pays, part: i.partly } : now.pays) : i.pays && { month: i.month ?? date.slice(0, 7), line: i.pays,
    part: i.partly ?? false }
  const draft: Draft = {
    ...now, kind, date, accountId: account, title: i.title ?? now.title, note: i.note ?? now.note, amount: i.amount ?? now.amount, refund: i.refund ?? (fresh ? false : now.refund),
    currency: i.currency ?? (i.amount !== undefined && i.taken === undefined ? null : now.currency), taken: i.taken ?? (changed ? '' : now.taken), rate: i.rate ?? (i.account ? '' : now.rate),
    categoryId: category !== undefined ? category : fresh ? null : now.categoryId, toAccountId: i.to ? accountIn(d, i.to).id : now.toAccountId, toAmount: i.arrived ?? now.toAmount,
    // One amount or category for all of it: it is no longer split.
    split: i.parts ? i.parts.map(p => ({ categoryId: p.category ? categoryIn(d, p.category, side) : null, amount: p.amount })) : i.amount !== undefined || category !== undefined || fresh
      ? null : now.split,
  }
  if (i.parts && !i.amount && !was) throw new ActionError('Give the whole amount too; the parts have to add up to it.')
  const made = moneyOf(draft, new Map(d.accounts.map(a => [a.id, a])), d.prefs)
  if ('trouble' in made) throw new ActionError(`${Object.entries(made.trouble).map(([k, v]) => `${k}: ${v}`).join('; ')}.`)
  return { date, title: draft.title, note: draft.note, money: made.money, pays: made.money.kind === 'transfer' || draft.refund || (fresh && !i.pays) ? null : line ?? null,
    projectId: i.projectId === undefined ? now.projectId : i.projectId, billable: i.billable ?? now.billable }
}

const whose = { month: monthText.optional(), every: z.boolean().default(true).describe('also in all later months') }
const lineFields = z.object({ title: z.string().max(120), amount, category: z.string().describe('a budget needs one'), account: z.string(), day: z.number().int().min(1).max(31).nullable() }).partial()
const linesOf = (month: string, d: AgentMoney) => planFor(month, d.plans, d.templates, d.today.slice(0, 7))?.lines ?? {}
function lineInput(i: z.output<typeof lineFields>, kind: PlanLine['kind'], was: PlanLine | undefined, d: AgentMoney) {
  if (!was && i.amount === undefined) throw new ActionError('Give an amount.')
  return {
    kind, title: i.title ?? was?.title ?? '', amount: i.amount === undefined ? was!.amount : minor(i.amount, d.main), day: i.day === undefined ? was?.day ?? null : i.day,
    categoryId: i.category ? categoryIn(d, i.category, kind === 'income' ? 'income' : 'expense') : was?.categoryId ?? null, accountId: i.account ? accountIn(d, i.account).id : was?.accountId ?? null,
  }
}

const TYPES = { entry: 'moneyEntry', account: 'moneyAccount', category: 'moneyCategory', template: 'moneyTemplate', loan: 'moneyDebt', goal: 'moneyGoal' } as const
const record = z.object({ type: z.enum(Object.keys(TYPES) as [keyof typeof TYPES, ...(keyof typeof TYPES)[]]), id }).strict()

export const expenseDefs = (): LocalDef[] => [
  def('entry.add', 'Needs amount. kind=expense, date today, the first account. To pay a bill or record planned income: pays', entry.extend({ amount }), (i,
    d) => ({ action: 'moneyEntry.create', input: entryInput(i, d, null) })),
  def('entry.update', 'Only what changes', entry.extend({ id }), ({ id: at, ...i }, d) => {
    const was = from(d.entries, at, 'entry')
    if (was.money.kind === 'debt' || was.money.kind === 'save') throw new ActionError('That is of a loan or a goal. Move it to Trash and add it again with loan.pay or goal.save.')
    return { action: 'moneyEntry.update', input: { id: at, ...entryInput(i, d, was) } }
  }),
  def('monthly.add', 'A bill or income that comes every month, or the limit (budget) of a category. A bill or income needs a title, a budget a category', lineFields.extend({ ...whose,
    kind: z.enum(PLAN_KIND), amount }).strict(), ({ month = '', every, ...i }, d) =>
    ({ action: 'expenses.monthly.line', input: { month: month || d.today.slice(0, 7), every, line: lineInput(i, i.kind, undefined, d) } })),
  def('monthly.update', 'Only what changes. Months before stay as they are', lineFields.extend({ ...whose, id }).strict(), ({ month = '', every, ...i }, d) => {
    const at = month || d.today.slice(0, 7), was = linesOf(at, d)[i.id]
    if (!was) throw new ActionError(`There is no line ${i.id} there. expenses_get has the ids.`, 'not_found')
    return { action: 'expenses.monthly.line', input: { month: at, every, id: i.id, line: lineInput(i, was.kind, was, d) } }
  }),
  def('monthly.remove', 'From that month on. What was paid stays', z.object({ month: monthText.optional(), id }).strict(), (i, d) =>
    ({ action: 'expenses.monthly.line', input: { month: i.month ?? d.today.slice(0, 7), id: i.id, line: null } })),
  def('account.add', '', z.object({ name: z.string(), kind: z.enum(ACCOUNT_KIND).default('bank'), currency: currencyCode.optional(), balance: z.union([z.string(),
    z.number()]).transform(String).default('0') }).strict(),
    ({ balance, ...i }, d) => ({ action: 'moneyAccount.create', input: { ...i, currency: i.currency ?? d.main, opening: minor(balance, i.currency ?? d.main, -1e14) } })),
  def('category.add', '', z.object({ name: z.string(), kind: z.enum(['expense', 'income']).default('expense'), icon: z.string().default('').describe('emoji') }).strict(),
    i => ({ action: 'moneyCategory.create', input: i })),
  def('loan.add', 'With an account the money moves that day; without one it was before', z.object({
    person: z.string(), way: z.enum(DEBT_WAY), amount, account: z.string().optional(), currency: currencyCode.optional(), date: dayDate.optional(), due: dayDate.optional(),
      note: z.string().default(''),
  }).strict(), ({ account, date, ...i }, d) => {
    const at = account ? accountIn(d, account) : null, currency = at?.currency ?? i.currency ?? d.main
    return { action: 'expenses.loan.start', input: { ...i, currency, amount: minor(i.amount, currency), accountId: at?.id ?? null, date: date ?? d.today, due: i.due ?? null } }
  }),
  def('loan.pay', 'more: lent or borrowed again, instead of paid back', z.object({ id, amount, account: z.string().optional(), date: dayDate.optional(), more: z.boolean().default(false),
    note: z.string().default('') }).strict(), (i, d) => {
    const debt = from(d.debts, i.id, 'loan'), at = i.account ? accountIn(d, i.account) : d.accounts.find(a => !a.archived && a.currency === debt.currency)
    if (!at) throw new ActionError(`Add an account in ${debt.currency} first.`)
    const money = { kind: 'debt', accountId: at.id, currency: at.currency, amount: minor(i.amount, debt.currency), debtId: debt.id, way: (debt.way === 'lent') === i.more ? 'out' : 'in' }
    return { action: 'moneyEntry.create', input: { date: i.date ?? d.today, note: i.note, money } }
  }),
  def('goal.add', '', z.object({ name: z.string(), target: amount, date: dayDate.optional(), icon: z.string().default('').describe('emoji') }).strict(),
    (i, d) => ({ action: 'moneyGoal.create', input: { ...i, date: i.date ?? null, target: minor(i.target, d.main) } })),
  def('goal.save', 'Sets aside for it, out of the account; below zero takes it back', z.object({ id, amount, account: z.string().optional(), date: dayDate.optional() }).strict(), (i, d) => {
    const goal = from(d.goals, i.id, 'goal'), at = i.account ? accountIn(d, i.account) : d.accounts.find(a => !a.archived && a.currency === d.main), n = minor(i.amount, d.main, -1e14)
    if (!at) throw new ActionError(`Add an account in ${d.main} first.`)
    const money = { kind: 'save', accountId: at.id, currency: at.currency, amount: Math.abs(n), goalId: goal.id, way: n < 0 ? 'in' : 'out' }
    return { action: 'moneyEntry.create', input: { date: i.date ?? d.today, money } }
  }),
  def('goal.fromVault', 'Out of the Vault into a goal', z.object({ id, amount, date: dayDate.optional() }).strict(), (i, d) =>
    ({ action: 'expenses.goal.fromVault', input: { id: i.id, amount: minor(i.amount, d.main), date: i.date ?? d.today } })),
  def('vault.move', 'What a month that is over left goes to the Vault; after one that spent too much it comes out', z.object({ month: monthText }).strict(),
    i => ({ action: 'expenses.vault.move', input: i })),
  def('delete', 'To Trash', record, i => ({ action: `${TYPES[i.type]}.delete`, input: { id: i.id } })),
  def('restore', 'From Trash', record, i => ({ action: `${TYPES[i.type]}.restore`, input: { id: i.id } })),
]
export const ABOUT_EXPENSES = `expenses_write takes changes: [{ action, input }]. text unless a type is given, ? optional, = default. Dates are YYYY-MM-DD, months YYYY-MM.
Amounts are written as people do, "12.50", above zero,
  in the account's currency; plans and goals in the main currency. A bill is paid by an entry with pays: the id of its line (what:month). Paid with any amount it is done, unless partly.`
