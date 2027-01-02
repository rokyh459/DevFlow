import { expect, it } from 'vitest'
import { amountText, datesOf, dueOf, monthly, nextRenewal, soon, whenText } from '../src/secrets/dates'
import { entryOf, type EntryInput } from '../src/secrets/entry'
import { mergeRecord } from '../src/sync/merge'

const T = '2027-01-31', of = (kind: EntryInput['kind'], fields: Record<string, string>, more: EntryInput = {}) => entryOf({ kind, title: 'x', fields, ...more })

it('a renewal is the next one, also years after it was written down', () => {
  const at = (cycle: string, renews: string, today = T) => nextRenewal(of('service', { cycle, renews }), today)
  expect(at('Monthly', '2026-10-31')).toBe('2027-01-31')
  expect(at('Monthly', '2026-10-31', '2027-02-01')).toBe('2027-02-28')
  expect(at('Yearly', '2024-02-29')).toBe('2027-02-28')
  expect(at('Yearly', '2020-01-15')).toBe('2028-01-15')
  expect(at('Yearly', '2028-05-01')).toBe('2028-05-01')
  expect(at('Once', '2026-01-01')).toBe('2026-01-01')
  expect(at('Monthly', 'soon')).toBe('')
})

it('knows when a key should be replaced, a card ends and an old value stops', () => {
  const days = (e: ReturnType<typeof entryOf>) => datesOf(e, T).map(d => `${d.what} ${d.day}`)
  expect(days(of('card', { until: '02/28' }))).toEqual(['ends 2028-02-29'])
  expect(days(of('card', { until: '13/28' }))).toEqual([])
  expect(days(of('key', { rotateDays: '90', rotated: '2027-01-01' }))).toEqual(['replace 2027-04-01'])
  // Not written down: from when its value last changed here.
  expect(days(of('key', { rotateDays: '10' }, { stamps: { 'envs.staging': '2027-01-20T10:00:00Z', title: '2027-01-30T10:00:00Z' } }))).toEqual(['replace 2027-01-30'])
  expect(days(of('key', { expires: '2027-03-01' }, { envs: { production: { value: 'b', before: 'a', until: '2027-02-05' } } }))).toEqual(['stops 2027-02-05', 'ends 2027-03-01'])
  expect(days(of('login', { rotateDays: '10', rotated: '2027-01-01', expires: 'never' }))).toEqual([])
})

it('the day in the open is the next one, and not of what is paid each month', () => {
  expect(dueOf(of('key', { expires: '2027-01-30', rotateDays: '30', rotated: '2027-01-10' }), T)).toBe('2027-02-09')
  expect(dueOf(of('service', { cycle: 'Monthly', renews: '2027-02-02' }), T)).toBeNull()
  expect(dueOf(of('service', { cycle: 'Yearly', renews: '2026-02-02' }), T)).toBe('2027-02-02')
  expect(soon(of('service', { cycle: 'Monthly', renews: '2027-02-02' }), T).map(d => whenText(d, x => x, T))).toEqual(['Renews in 2 days'])
  expect(soon(of('key', { expires: '2027-01-01' }), T).map(d => whenText(d, x => x, T))).toEqual(['Ended 2027-01-01'])
})

it('adds up what is paid each month, by currency', () => {
  const paid = (price: string, currency: string, cycle: string) => of('service', { price, currency, cycle })
  const all = monthly([paid('120', 'usd', 'Yearly'), paid('5,50', 'USD ', 'Monthly'), paid('9', 'EUR', 'Monthly'), paid('99', 'USD', 'Once'), paid('x', 'USD', 'Monthly')])
  expect(all).toEqual([{ currency: 'USD', amount: 15.5 }, { currency: 'EUR', amount: 9 }])
  expect(amountText(3, 'credits')).toBe('3 credits')
})

it('two devices with another day for a password don’t ask which', () => {
  const row = (due: string | null, updatedAt: string) => ({ id: 'a', versions: ['1.x'], due, updatedAt }), base = row('2027-01-01', '1')
  expect(mergeRecord(base, row('2027-03-01', '2'), row(null, '3'))).toMatchObject({ merged: { due: null }, conflicts: [] })
  expect(mergeRecord(base, row('2027-03-01', '3'), row('2027-02-01', '2'))).toMatchObject({ merged: { due: '2027-03-01' }, conflicts: [] })
})
