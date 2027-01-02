import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ENTITY_SCHEMAS } from '@devflow/core/model/schemas'
import type { MoneyData } from '../src/expenses/ui/data'
import { keepShape, readShape } from '../src/expenses/ui/seen'

const at = '2026-12-30T00:00:00.000Z'
const entry = (id: string, title: string, amount: number) => ENTITY_SCHEMAS.moneyEntry.parse({
  id, createdAt: at, updatedAt: at, date: '2026-12-30', title, note: 'private note', money: { kind: 'expense', accountId: 'a', currency: 'USD', amount, parts: [{ amount }] },
})
const data = (entries: MoneyData['entries']): MoneyData => ({
  prefs: { currency: 'USD', rates: { EUR: '1.2345' }, accounts: false, vaultNotNow: null },
  main: 'USD', today: '2026-12-30', accounts: [], categories: [], entries, plans: [], templates: [], debts: [], goals: [],
  debt: new Map(), goal: new Map(), saved: new Map([['g', 12_345]]),
  owed: new Map([['d', { total: 110_000, back: 0, left: 110_000, entries: 1 }]]), account: new Map(), category: new Map(), balances: new Map([['a', -54_321]]),
})

describe('what the skeletons of Expenses are drawn from', () => {
  beforeEach(() => {
    const kept = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) })
  })

  it('has as many as there were, words as long and amounts about as big, but not the words or the amounts', () => {
    keepShape(data([entry('1', 'Milk and rice', 123_456), entry('2', 'Bus', 350), entry('3', 'Tea', 0.5e3)]))
    const { parts, balances } = readShape()!, titles = parts.entries.map(e => e.title.replace(/\u2060/g, ''))
    expect(titles.map(t => t.length)).toEqual([13, 3, 3])
    expect(parts.entries.map(e => e.money.amount)).toEqual([100_050, 350, 500])
    expect(balances).toEqual([['a', -50_050]])
    expect(JSON.stringify(readShape())).not.toMatch(/Milk|rice|Bus|Tea|private|123456|54321|1\.2345/)
  })

  it('keeps names apart that look the same, and the same name together', () => {
    keepShape(data([entry('1', 'Bus', 100), entry('2', 'Rum', 100), entry('3', 'Bun', 100), entry('4', 'Bus', 100)]))
    const titles = readShape()!.parts.entries.map(e => e.title)
    expect(new Set(titles).size).toBe(3)
    expect(titles[3]).toBe(titles[0])
  })

  it('is gone when there is no money any more', () => {
    keepShape(data([entry('1', 'Bus', 100)]))
    keepShape(null)
    expect(readShape()).toBeUndefined()
  })
})
