import { describe, expect, it } from 'vitest'
import { parseTime } from '../src/ui/TimeField'

describe('typed times', () => {
  it('reads times the way people type them', () => {
    expect(parseTime('14:30')).toBe('14:30')
    expect(parseTime('1430')).toBe('14:30')
    expect(parseTime('930')).toBe('09:30')
    expect(parseTime('9')).toBe('09:00')
    expect(parseTime('2pm')).toBe('14:00')
    expect(parseTime('2:30 p.m.')).toBe('14:30')
    expect(parseTime('12am')).toBe('00:00')
    expect(parseTime('12 pm')).toBe('12:00')
  })
  it('refuses what is not a time', () => {
    for (const t of ['25:00', '13pm', '9:75', 'noon', '']) expect(parseTime(t)).toBeNull()
  })
})
