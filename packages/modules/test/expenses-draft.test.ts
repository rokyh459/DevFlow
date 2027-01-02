import { describe, expect, it } from 'vitest'
import { moneyAccountSchema, moneyEntrySchema, type MoneyAccount, type MoneyEntry } from '@devflow/core/model/schemas'
import { draftOf, guessTaken, moneyOf, readRate, type Draft } from '@devflow/modules/expenses/draft'

const NOW = '2026-01-02T03:04:05.000Z', base = { createdAt: NOW, updatedAt: NOW }
const account = (id: string, currency: string): MoneyAccount => moneyAccountSchema.parse({ ...base, id, name: id, currency })
const accounts = new Map([account('cash', 'USD'), account('yen', 'JPY')].map(a => [a.id, a])), prefs = { currency: 'USD', accounts: false, vaultNotNow: null, rates: { EUR: '1.1' } }
const draft = (over: Partial<Draft>) => draftOf(null, { date: '2026-12-30', accountId: 'cash', ...over })
const of = (over: Partial<Draft>) => moneyOf(draft(over), accounts, prefs)

describe('a transaction as it is typed', () => {
  it('says what is missing', () => {
    expect(of({ amount: '' })).toEqual({ trouble: { amount: 'Type an amount' } })
    expect(of({ amount: 'ten' })).toEqual({ trouble: { amount: 'Not an amount' } })
    expect(of({ amount: '1', accountId: null })).toEqual({ trouble: { account: 'Choose an account' } })
    expect(of({ amount: '1', accountId: 'yen' })).toEqual({ trouble: { rate: 'Type a rate' } })
    expect(of({ amount: '1', kind: 'transfer', toAccountId: 'cash' })).toEqual({ trouble: { to: 'Choose another account' } })
    expect(of({ amount: '1', kind: 'transfer', toAccountId: 'yen' })).toEqual({ trouble: { toAmount: 'Type what arrived' } })
  })
  it('has parts that make the amount, or isn’t kept', () => {
    const split = (b: string) => of({ amount: '10', split: [{ categoryId: null, amount: '3' }, { categoryId: null, amount: b }] })
    expect(split('6')).toEqual({ trouble: { split: 'The parts have to add up' } })
    expect(split('7')).toMatchObject({ money: { amount: 1000, parts: [{ amount: 300 }, { amount: 700 }] } })
  })
  it('keeps what was asked in another currency, and counts what was taken', () => {
    const v = draft({ amount: '20', currency: 'EUR' })
    expect(guessTaken(v, accounts.get('cash')!, prefs)).toBe('22')
    expect(moneyOf({ ...v, taken: '22.40' }, accounts, prefs)).toMatchObject({ money: { amount: 2240, rate: null, original: { currency: 'EUR', amount: 2000 } } })
    expect(moneyOf(v, accounts, prefs)).toEqual({ trouble: { taken: 'Type what was taken' } })
  })
  it('is the same again when it is opened to be changed', () => {
    const typed: Partial<Draft>[] = [
      { amount: '12.5', refund: true }, { amount: '20', currency: 'EUR', taken: '22.4' }, { amount: '900', accountId: 'yen', rate: '0.0065', kind: 'income' },
      { amount: '10', split: [{ categoryId: 'a', amount: '3' }, { categoryId: null, amount: '7' }] }, { amount: '65', kind: 'transfer', toAccountId: 'yen', toAmount: '10000' },
    ]
    for (const t of typed) {
      const made = of(t)
      if ('trouble' in made) throw new Error(JSON.stringify(made))
      const entry: MoneyEntry = moneyEntrySchema.parse({ ...base, id: 'e', date: '2026-12-30', money: made.money })
      expect(moneyOf(draftOf(entry, { date: 'x' }), accounts, prefs)).toEqual({ money: entry.money })
    }
  })
  it('reads a rate as people type it', () => expect(['122,5', ' 1.1 ', '0', 'x', '-1'].map(readRate)).toEqual(['122.5', '1.1', null, null, null]))
})
