import { describe, expect, it } from 'vitest'
import { lanes, monthDays, onDay, plusMonths, startOfWeek, toEntry } from '../src/features/google/calendar-time'
import { originalHtml, readingHtml, textHtml } from '../src/features/google/mailHtml'
import { badAddress } from '../src/features/google/Compose'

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

describe('Mail from other people', () => {
  it('drops scripts, styles, forms and every remote picture, and counts the real ones', () => {
    const { html, pictures } = readingHtml('<style>p{color:red}</style><p style="color:red" onclick="x()">Hi</p><script>x()</script><form><input></form><img src="https://t.example/a.gif" width="1" height="1"><img src="https://t.example/b.png" alt="Logo">')
    expect(html).not.toMatch(/script|style=|onclick|<img|<form|<input|t\.example/)
    expect(html).toContain('Logo')
    expect(pictures).toBe(1)
  })
  it('opens links outside DevFlow, and never runs one', () => {
    const { html } = readingHtml('<a href="https://a.example/">a</a><a href="javascript:x()">b</a>')
    expect(html).toContain('target="_blank"')
    expect(html).not.toContain('javascript:')
    expect(originalHtml('<script>x()</script><p onclick="x()">Hi</p>')).not.toMatch(/<script|onclick/)
  })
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
