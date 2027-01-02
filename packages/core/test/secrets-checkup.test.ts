import { expect, it, vi } from 'vitest'
import { checkup, leaksOf } from '../src/secrets/checkup'
import { entryOf, type EntryInput } from '../src/secrets/entry'
import { below, generate, letters, RECIPE } from '../src/secrets/generate'

it('a new password has what was asked for, and every letter is as likely', async () => {
  for (let i = 0; i < 200; i++) {
    const p = letters({ ...RECIPE, length: 8 })
    expect(p).toHaveLength(8)
    for (const kind of [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z\d]/]) expect(p).toMatch(kind)
    expect(letters({ ...RECIPE, clear: true, symbols: false })).toMatch(/^[^Il1O0o5S2Z8B|]{20}$/)
  }
  expect(letters({ ...RECIPE, length: 5000 })).toHaveLength(128)
  const seen = new Array(10).fill(0)
  for (let i = 0; i < 20_000; i++) seen[below(10)]++
  for (const n of seen) expect(Math.abs(n - 2000)).toBeLessThan(300)
  expect(await generate({ ...RECIPE, kind: 'words', capitals: false, digits: false })).toMatch(/^[a-z]+(-[a-z]+){5}$/)
  expect(await generate({ ...RECIPE, kind: 'words' })).toMatch(/^([A-Z][a-z]+\d?-){5}[A-Z][a-z]+\d?$/)
})

it('the checkup finds weak, reused, old, ending and unprotected ones', async () => {
  const now = Date.parse('2026-06-01'), strong = 'mV9#kq2!Lx7@Rt5$Wz'
  const one = (id: string, e: EntryInput) => ({ id, entry: entryOf(e) })
  const found = await checkup([
    one('weak', { title: 'a', fields: { password: 'password1' }, stamps: { 'fields.password': '2026-05-01' }, factors: { f: { type: 'app' } } }),
    one('same', { title: 'b', fields: { password: strong }, stamps: { 'fields.password': '2024-05-01' } }),
    one('same too', { title: 'c', kind: 'wifi', fields: { password: strong } }),
    one('ending', { title: 'd', kind: 'apiKey', fields: { secret: 'x', expires: '2026-06-10' } }),
    one('fine', { title: 'e', kind: 'note', notes: 'password1' }),
  ], new Map([['password1', 12]]), now)
  expect(found).toEqual({ leaked: ['weak'], reused: ['same', 'same too'], weak: ['weak'], ending: ['ending'], old: ['same'], single: ['same'] })
})

it('only five characters of a hash are sent to look for leaks', async () => {
  // SHA-1 of "password": 5BAA6 1E4C9B93F3F0682250B6CF8331B7EE68FD8
  const ask = vi.fn(async () => new Response('1E4C9B93F3F0682250B6CF8331B7EE68FD8:42\r\n0018A45C4D1DEF81644B54AB7F969B88D65:0\r\n'))
  const found = await leaksOf(['password', 'password', 'mV9#kq2!Lx7@Rt5$Wz', ''], ask as unknown as typeof fetch)
  expect(found).toEqual(new Map([['password', 42], ['mV9#kq2!Lx7@Rt5$Wz', 0]]))
  const urls = (ask.mock.calls as unknown as [string][]).map(c => c[0])
  expect(urls).toHaveLength(2)
  for (const url of urls) expect(url).toMatch(/^https:\/\/api\.pwnedpasswords\.com\/range\/[0-9A-F]{5}$/)
  await expect(leaksOf(['a'], (async () => new Response('', { status: 503 })) as unknown as typeof fetch)).rejects.toThrow('503')
})
