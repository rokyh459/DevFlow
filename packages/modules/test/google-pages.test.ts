import { describe, expect, it } from 'vitest'
import { lanes, monthDays, onDay, plusMonths, startOfWeek, toEntry } from '@devflow/kit/calendar/time'
import { textHtml } from '@devflow/modules/google/ui/mailHtml'
import { badAddress } from '@devflow/core/google/api'

const cal = { id: 'c', backgroundColor: '#123456' }
const at = (day: string, t: string) => ({ dateTime: new Date(`${day}T${t}`).toISOString() })
const event = (id: string, start: object, end: object) => toEntry({ id, summary: id, start, end } as never, cal)

describe('Calendar days', () => {
  it('shows whole weeks for a month, and keeps the day when the month is shorter', () => {
    const days = monthDays('2026-12-16', 0)
    expect([days[0], days[days.length - 1], days.length]).toEqual(['2026-11-29', '2027-01-02', 35])
    expect(plusMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(startOfWeek('2026-12-20', 1)).toBe('2026-12-14')
  })
  it('puts an all-day event on its own days only, and one until midnight not on the next', () => {
    expect(event('off', { date: '2026-12-14' }, { date: '2026-12-16' })).toMatchObject({ from: '2026-12-14', to: '2026-12-15' })
    const late = event('late', at('2026-12-16', '22:00'), at('2026-12-17', '00:00'))
    expect(onDay([late], '2026-12-17')).toEqual([])
  })
  it('puts events at the same time side by side, and the next one back on full width', () => {
    const list = [event('a', at('2026-12-16', '09:00'), at('2026-12-16', '10:00')), event('b', at('2026-12-16', '09:30'), at('2026-12-16', '10:30')), event('c', at('2026-12-16', '11:00'), at('2026-12-16', '12:00'))]
    expect(lanes(list, '2026-12-16').map(x => [x.entry.id, x.lane, x.of])).toEqual([['a', 0, 2], ['b', 1, 2], ['c', 0, 1]])
  })
})

// What cleans up other people's mail needs a real page: tests/e2e/specs/mail-html.spec.ts.
describe('Mail', () => {
  it('escapes plain text and folds the quoted end', () => {
    const html = textHtml('See <b>https://a.example/x.</b>\n\nOn Tue, Ana wrote:\n> Hello')
    expect(html).toContain('&#60;b&#62;')
    expect(html).toContain('<details>')
  })
  it('finds what isn’t an address', () => {
    expect(badAddress('Ana <ana@example.com>, bo@example.com')).toBeUndefined()
    expect(badAddress('ana@example.com, bo')).toBe('bo')
  })
})
