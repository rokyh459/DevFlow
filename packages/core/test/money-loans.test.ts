import { describe, expect, it } from 'vitest'
import { stillOwed } from '@devflow/core/money/sums'

const loan = (id: string, way: 'lent' | 'borrowed', currency = 'BDT') => ({ id, way, currency })
const left = (all: Record<string, number>) => new Map(Object.entries(all).map(([id, n]) => [id, { left: n }]))

describe('What is still owed', () => {
  it('is added up each way, without loans that came back, or came back too much', () => {
    const all = [loan('a', 'lent'), loan('b', 'lent'), loan('c', 'borrowed'), loan('d', 'borrowed'), loan('e', 'lent')]
    expect(stillOwed(all, left({ a: 400, b: 150, c: 20, d: 0, e: -5 }))).toEqual({ currency: 'BDT', lent: 550, borrowed: 20 })
  })
  it('is nothing when all came back, and isn’t added across currencies', () => {
    expect(stillOwed([loan('a', 'lent')], left({ a: 0 }))).toBeNull()
    expect(stillOwed([loan('a', 'lent'), loan('b', 'lent', 'USD')], left({ a: 1, b: 1 }))).toBeNull()
    expect(stillOwed([loan('a', 'lent'), loan('b', 'lent', 'USD')], left({ a: 1, b: 0 }))).toMatchObject({ lent: 1 })
  })
})
