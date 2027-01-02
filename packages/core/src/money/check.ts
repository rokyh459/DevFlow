import { ActionError, type ActionContext } from '../actions/registry'
import { db } from '../database/db'
import type { AnyRecord, EntityType, Fields, Money, MoneyAccount, MoneyDebt, MoneyEntry } from '../model/schemas'
import { checkPayment, checkPaymentDelete, checkTotal } from './loans'
import { getMoneyPrefs } from './prefs'
import { checkSaving, checkSavingDelete } from './savings'
import { checkPays } from './planned'
import { VAULT_ID } from './start'
import { startedVault } from './vault'

/* What has to be true of money before it is kept. The shape (whole numbers, parts that add up) is the schema's. */

const usedBy = (id: string) => db.moneyEntries.filter(e => !e.deletedAt && (e.money.accountId === id || (e.money.kind === 'transfer' && e.money.toAccountId === id))).count()

async function checkMoney(ctx: ActionContext, m: Money, was?: MoneyEntry): Promise<Money> {
  const before = was?.money
  const from = await ctx.need('moneyAccount', m.accountId)
  if (m.kind === 'transfer') {
    if (m.toAccountId === m.accountId) throw new ActionError('Choose two different accounts.')
    const to = await ctx.need('moneyAccount', m.toAccountId)
    if (from.currency === to.currency && m.amount !== m.toAmount) throw new ActionError('Both accounts have the same currency, so what arrives is what was sent. Add a fee as an expense.')
    return { ...m, currency: from.currency, toCurrency: to.currency }
  }
  if (m.kind === 'debt') {
    const debt = await ctx.need('moneyDebt', m.debtId)
    if (debt.currency !== from.currency) throw new ActionError(`This loan is in ${debt.currency}, and “${from.name}” is in ${from.currency}.`)
    await checkPayment(debt, m, before?.kind === 'debt' ? { id: was!.id, money: before } : undefined)
    return { ...m, currency: from.currency }
  }
  const { currency: main } = await getMoneyPrefs()
  if (!main) throw new ActionError('Choose your main currency first.')
  if (m.kind === 'save') {
    if (from.currency !== main) throw new ActionError(`Goals are in ${main}, and “${from.name}” is in ${from.currency}.`)
    await checkSaving(m.goalId === VAULT_ID ? await startedVault(ctx) : await ctx.need('moneyGoal', m.goalId), m, before?.kind === 'save' ? { id: was!.id, money: before } : undefined)
    return { ...m, currency: main }
  }
  if (from.currency !== main && !m.rate) throw new ActionError(`Say what one ${from.currency} is in ${main}.`)
  const had = new Set(before && 'parts' in before ? before.parts.map(p => p.categoryId) : [])
  for (const { categoryId } of m.parts) {
    // One that was deleted since can stay on an entry that had it.
    if (!categoryId || had.has(categoryId)) continue
    const c = await ctx.need('moneyCategory', categoryId)
    if (c.kind !== m.kind) throw new ActionError(`“${c.name}” is for ${c.kind === 'income' ? 'income' : 'expenses'}.`)
  }
  if (m.original?.currency === from.currency) throw new ActionError('The other currency is the same as the account’s.')
  return { ...m, currency: from.currency, rate: from.currency === main ? null : m.rate }
}

/** For the actions every kind of record has (actions/entities). */
export async function beforeMoney(type: EntityType, ctx: ActionContext, patch: Fields, before?: AnyRecord): Promise<Fields> {
  if (type === 'moneyEntry') {
    const was = before?.money as Money | undefined, now = patch.money as Money | undefined
    // Made into something else, it is gone from its loan.
    if (now && was?.kind === 'debt' && (now.kind !== 'debt' || now.debtId !== was.debtId)) await checkPaymentDelete(before as MoneyEntry)
    if (now && was?.kind === 'save' && (now.kind !== 'save' || now.goalId !== was.goalId)) await checkSavingDelete(before as MoneyEntry)
    const money = patch.money && await checkMoney(ctx, patch.money, before as MoneyEntry | undefined)
    if (patch.pays) await checkPays(ctx, patch.pays, money ?? before!.money!)
    if (patch.projectId && patch.projectId !== before?.projectId) await ctx.need('project', patch.projectId)
    // Made into a transfer, it no longer pays anything.
    return { ...patch, ...(money ? { money } : {}), ...(money?.kind === 'transfer' && before?.pays && patch.pays === undefined ? { pays: null } : {}) }
  }
  if (type === 'moneyAccount' && before && patch.currency && patch.currency !== before.currency && (await usedBy(before.id))) {
    throw new ActionError('An account with entries keeps its currency. Add another account instead.')
  }
  if (type === 'moneyDebt' && before && ((patch.currency && patch.currency !== before.currency) || (patch.way && patch.way !== before.way))) {
    if (await db.moneyEntries.filter(e => !e.deletedAt && e.money.kind === 'debt'
      && e.money.debtId === before.id).count()) throw new ActionError('A loan with payments keeps its currency and who owes.')
  }
  if (type === 'moneyDebt' && before && typeof patch.opening === 'number') await checkTotal(before as MoneyDebt, patch.opening - (before as MoneyDebt).opening)
  if (type === 'moneyCategory' && before && patch.kind && patch.kind !== before.kind) throw new ActionError('A category can’t change between expenses and income. Add another one instead.')
  return patch
}

export async function checkMoneyDelete(type: EntityType, record: AnyRecord) {
  if (record.id === VAULT_ID) throw new ActionError('The Vault can’t be deleted.')
  if (type === 'moneyAccount' && (await usedBy(record.id))) throw new ActionError(`“${(record as MoneyAccount).name}” has entries. Archive it instead, and they stay.`)
  if (type === 'moneyEntry') { await checkPaymentDelete(record as MoneyEntry); await checkSavingDelete(record as MoneyEntry) }
}

/** What it was paid from may have gone to Trash after it did. */
export async function checkMoneyRestore(type: EntityType, ctx: ActionContext, record: AnyRecord) {
  if (type !== 'moneyEntry') return
  const { money: m } = record as unknown as { money: Money }
  if (m.kind === 'debt') {
    const debt = await ctx.get('moneyDebt', m.debtId)
    if (!debt || debt.deletedAt) throw new ActionError('Restore its loan first.')
    await checkPayment(debt, m)
  } else if (m.kind === 'save') {
    const goal = m.goalId === VAULT_ID ? await startedVault(ctx) : await ctx.get('moneyGoal', m.goalId)
    if (!goal || goal.deletedAt) throw new ActionError('Restore its goal first.')
    await checkSaving(goal, m)
  }
  for (const id of [m.accountId, ...(m.kind === 'transfer' ? [m.toAccountId] : [])]) {
    const account = await ctx.get('moneyAccount', id)
    if (!account || account.deletedAt) throw new ActionError(`Restore its account${account ? ` “${account.name}”` : ''} first.`)
  }
}
