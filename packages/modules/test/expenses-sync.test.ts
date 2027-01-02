import '@devflow/modules/system/actions'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setJournal } from '@devflow/core/actions/registry'
import type { DevFlowDB } from '@devflow/core/database/db'
import type { MoneyDebt, MoneyEntry } from '@devflow/core/model/schemas'
import { getMoneyPrefs, MONEY_PREFS_KEY } from '@devflow/core/money/prefs'
import { VAULT_ID } from '@devflow/core/money/start'
import { balancesOf, savedOf } from '@devflow/core/money/sums'
import { everything, on, viaGitHub, viaServer } from '../../../tests/support/devices'
import { db, execute } from '../../../tests/support/helpers'

/* Expenses on two devices with one backup. */

const run = async <T>(name: string, input: object) => (await execute(name, input)).result as T
const live = async () => (await db.moneyEntries.toArray()).filter(e => !e.deletedAt)
const cash = async () => (await db.moneyAccounts.toArray()).find(a => a.name === 'Cash')!
const add = async (date: string, kind: 'expense' | 'income', amount: number, over: object = {}) => run<MoneyEntry>('moneyEntry.create', {
  date, money: { kind, accountId: (await cash()).id, currency: 'USD', amount, parts: [{ categoryId: null, amount }], ...over },
})
const spend = (amount: number, over?: object) => add('2026-12-05', 'expense', amount, over)
afterEach(() => { setJournal(null); vi.useRealTimers() })

describe.each([['the GitHub backup', viaGitHub], ['a server', viaServer]] as const)('kept in %s', (_, open) => {
  /** Both have expenses. `agree`: they sync until nothing is left, and have the same. */
  async function two() {
    const kept = open(), a = await kept.device()
    await execute('expenses.start', { currency: 'USD' })
    await kept.sync()
    const b = await kept.device(), agree = async () => {
      for (const d of [a, b, a, b, a]) await on(d, kept.sync)
      expect(await everything(b)).toEqual(await everything(a))
      const before = kept.stored()
      for (const d of [a, b]) { await on(d, kept.sync); expect(await on(d, () => db.conflicts.count())).toBe(0) }
      expect(kept.stored()).toBe(before)
    }
    return { a, b, agree, kept }
  }
  const both = async <T>(a: DevFlowDB, b: DevFlowDB, fn: () => Promise<T>) => { await on(a, fn); await on(b, fn) }

  it('what was spent on each counts on both', async () => {
    const { a, b, agree } = await two()
    await on(a, () => spend(100)); await on(b, () => spend(250))
    await agree()
    for (const d of [a, b]) expect(await on(d, async () => balancesOf([await cash()], await live()).get((await cash()).id))).toBe(-350)
  })
  it('the currency and rates of one are the other’s, and a rate that is taken away stays away', async () => {
    const { a, b, agree } = await two(), rates = async (r: object) => db.kv.put({ key: MONEY_PREFS_KEY, value: { ...await getMoneyPrefs(), rates: r } })
    await on(a, () => rates({ EUR: '1.1', GBP: '1.3' }))
    await agree()
    await on(b, () => rates({ GBP: '1.3' }))
    await on(a, async () => db.kv.put({ key: MONEY_PREFS_KEY, value: { ...await getMoneyPrefs(), accounts: true } }))
    await agree()
    for (const d of [a, b]) expect(await on(d, getMoneyPrefs)).toMatchObject({ accounts: true, currency: 'USD', rates: { GBP: '1.3' } })
    expect(Object.keys((await on(a, getMoneyPrefs)).rates)).toEqual(['GBP'])
  })
  it('a payment on a loan that went to Trash goes there with it, and one deleted for good is back', async () => {
    const { a, b, agree } = await two()
    const debt = await on(a, async () => run<MoneyDebt>('expenses.loan.start', {
      person: 'Rahim', way: 'lent', currency: 'USD', amount: 5000, accountId: (await cash()).id, date: '2026-12-01',
    }))
    const pay = async (amount: number) => run<MoneyEntry>('moneyEntry.create', {
      date: '2026-12-05', money: { kind: 'debt', accountId: (await cash()).id, currency: 'USD', amount, debtId: debt.id, way: 'in' },
    })
    await agree()
    await on(a, () => execute('moneyDebt.delete', { id: debt.id })); await on(b, () => pay(100))
    await agree()
    expect(await on(a, live)).toEqual([])
    await on(b, () => execute('moneyDebt.restore', { id: debt.id }))
    await agree()
    expect(await on(a, live)).toHaveLength(2)
    await on(a, async () => { await execute('moneyDebt.delete', { id: debt.id }); await execute('trash.empty', {}) }); await on(b, () => pay(200))
    await agree()
    for (const d of [a, b]) expect(await on(d, async () => [(await db.moneyDebts.get(debt.id))?.person, (await live()).map(e => e.money.amount)])).toEqual(['Rahim', [200]])
  })
  it.each([false, true])('an account that was deleted is back when something was paid from it (for good: %s)', async good => {
    const { a, b, agree } = await two()
    const bank = await on(a, () => run<{ id: string }>('moneyAccount.create', { name: 'Bank', kind: 'bank', currency: 'USD' }))
    await agree()
    await on(a, async () => { await execute('moneyAccount.delete', { id: bank.id }); if (good) await execute('trash.empty', {}) })
    await on(b, () => spend(100, { accountId: bank.id }))
    await agree()
    for (const d of [a, b]) expect(await on(d, () => db.moneyAccounts.get(bank.id))).toMatchObject({ name: 'Bank', deletedAt: null })
  })
  it('started on both, each category and the cash is there once', async () => {
    const kept = open(), a = await kept.device(), b = await kept.device()
    await both(a, b, () => execute('expenses.start', { currency: 'USD', have: 0 }))
    for (const d of [a, b, a]) await on(d, kept.sync)
    for (const d of [a, b]) {
      const names = await on(d, async () => (await db.moneyCategories.toArray()).map(c => c.name))
      expect(names.length).toBeGreaterThan(3)
      expect(new Set(names).size).toBe(names.length)
      expect(await on(d, () => db.moneyAccounts.count())).toBe(1)
    }
  })
  it('bills added on both are both there', async () => {
    const { a, b, agree } = await two()
    const bill = (title: string) => execute('expenses.monthly.line', { month: '2026-12', line: { kind: 'bill', title, amount: 1000, categoryId: null } })
    await on(a, () => bill('Rent')); await on(b, () => bill('Internet'))
    await agree()
    expect(await on(a, async () => (await db.moneyPlans.toArray()).filter(p => p.month === '2026-12').map(p => Object.values(p.lines).map(l => l.title).sort()))).toEqual([['Internet', 'Rent']])
  })
  it('what a month left goes to the Vault once', async () => {
    const { a, b, agree } = await two()
    await on(a, () => add('2026-11-05', 'income', 900))
    await agree()
    await both(a, b, () => execute('expenses.vault.move', { month: '2026-11' }))
    await agree()
    for (const d of [a, b]) expect(await on(d, async () => savedOf(await db.moneyGoals.toArray(), await live()).get(VAULT_ID))).toBe(900)
  })
})
