import { describe, expect, it } from 'vitest'
import { columnName, columnOf, kindOfFormat, showNumber } from '@devflow/core/docs/xlsx'

describe('Excel cells', () => {
  it('reads and writes column letters', () => {
    expect(['A1', 'Z9', 'AA1', 'BC12'].map(columnOf)).toEqual([0, 25, 26, 54])
    expect([0, 25, 26, 54].map(columnName)).toEqual(['A', 'Z', 'AA', 'BC'])
  })
  it('knows dates, times and percentages by their format', () => {
    expect(['General', '0.00', '#,##0 "days"', '[Red]0.0', 'm/d/yyyy', '[$-409]d-mmm-yy', 'h:mm AM/PM', 'mm:ss', 'yyyy-mm-dd hh:mm', '[h]:mm', '0.0%'].map(kindOfFormat))
      .toEqual([null, null, null, null, 'date', 'date', 'time', 'time', 'both', 'elapsed', 'percent'])
  })
  it('shows a number the way its format means it', () => {
    expect(showNumber('0.30000000000000004', null)).toBe('0.3')
    expect(showNumber('0.125', 'percent')).toBe('12.5%')
    expect(showNumber('1.5', 'elapsed')).toBe('36:00')
    expect(showNumber('46000', 'date')).toMatch(/2025/)
    expect(showNumber('44538', 'date', true)).toBe(showNumber('46000', 'date'))
  })
})
