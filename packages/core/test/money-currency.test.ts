import { describe, expect, it } from 'vitest'
import { convert, digitsOf, moneyText, plainAmount, readAmount, shareOut } from '@devflow/core/money/currency'

describe('amounts', () => {
  it('knows how many decimals a currency has', () => {
    expect(['USD', 'JPY', 'KWD'].map(digitsOf)).toEqual([2, 0, 3])
  })

  it.each([
    ['12.5', 'USD', 1250], ['12,50', 'USD', 1250], ['1,250', 'USD', 125_000], ['1,250.50', 'USD', 125_050], ['1.250,50', 'USD', 125_050],
    ['1,00,000', 'BDT', 10_000_000], ['.5', 'USD', 50], ['7', 'JPY', 7], ['1.234', 'KWD', 1234], ['12.500', 'USD', 1250], ['-3', 'USD', -300],
  ])('reads %s %s', (text, currency, minor) => expect(readAmount(text, currency)).toBe(minor))

  it.each([['', 'USD'], ['abc', 'USD'], ['1.234', 'USD'], ['1.5', 'JPY'], ['1.2.3', 'USD'], ['.', 'USD'], ['99999999999999999', 'USD']])(
    'doesn’t guess at “%s” %s', (text, currency) => expect(readAmount(text, currency)).toBeNull())

  it('writes an amount so that it reads the same again', () => {
    for (const currency of ['USD', 'JPY', 'KWD']) for (const n of [0, 1, 9, 10, 99, 100, 1005, 125_050, -7, -1250]) expect(readAmount(plainAmount(n, currency), currency)).toBe(n)
  })

  it('leaves out decimals that say nothing', () => {
    expect(moneyText(125_000, 'USD')).not.toContain('.00')
    expect(moneyText(125_050, 'USD')).toContain('.50')
    expect(moneyText(125_000, 'USD', { exact: true })).toContain('.00')
  })
})

describe('another currency', () => {
  it('goes between currencies with other decimals', () => {
    expect(convert(1000, 'USD', 'BDT', '122.5')).toBe(122_500)
    expect(convert(1000, 'USD', 'JPY', '150')).toBe(1500)
    expect(convert(100, 'JPY', 'KWD', '0.002')).toBe(200)
  })
  it('rounds once, half away from zero, where floating point would not', () => {
    expect(convert(100, 'USD', 'EUR', '1.005')).toBe(101)
    expect(convert(-100, 'USD', 'EUR', '1.005')).toBe(-101)
  })
})

it('shares an amount out with nothing lost', () => {
  expect(shareOut(100, [1, 1, 1])).toEqual([34, 33, 33])
  expect(shareOut(1, [5, 5])).toEqual([1, 0])
  for (let total = 0; total < 300; total += 7) expect(shareOut(total, [3, 11, 1, 29]).reduce((a, b) => a + b)).toBe(total)
})
