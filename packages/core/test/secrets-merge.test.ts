import { expect, it } from 'vitest'
import { entryOf, type Entry, type EntryInput } from '../src/secrets/entry'
import { changed, mergeEntries } from '../src/secrets/merge'

const edit = (e: Entry | null, more: EntryInput, at: string) => changed(e, entryOf({ ...e, ...more }), at)

it('a password that is replaced goes to the history, the last ten of it', () => {
  let e = edit(null, { title: 'Mail', fields: { user: 'me', password: 'p0' } }, '2026-01-01')
  expect(e.past).toEqual([])
  for (let i = 1; i <= 12; i++) e = edit(e, { fields: { user: `me${i}`, password: `p${i}` } }, `2026-02-${String(i).padStart(2, '0')}`)
  expect(e.past.map(p => p.value)).toEqual(['p11', 'p10', 'p9', 'p8', 'p7', 'p6', 'p5', 'p4', 'p3', 'p2'])
  expect(e.stamps['fields.password']).toBe('2026-02-12')
  expect(e.stamps.title).toBe('2026-01-01')
})

it('two devices that changed other parts: both changes stay', () => {
  const first = edit(null, { title: 'Mail', fields: { user: 'me', password: 'old' }, factors: { a: { type: 'totp', secret: 'S' }, b: { type: 'key' } } }, '1')
  const here = edit(first, { fields: { ...first.fields, password: 'new' }, factors: { a: first.factors.a } }, '2')
  const there = edit(first, { title: 'Work mail', tags: ['work'] }, '3')
  const both = mergeEntries(here, there)
  expect(both).toMatchObject({ title: 'Work mail', tags: ['work'], fields: { user: 'me', password: 'new' } })
  expect(Object.keys(both.factors)).toEqual(['a'])
  expect(both.past.map(p => p.value)).toEqual(['old'])
  expect(mergeEntries(there, here)).toEqual(both)
})

it('two devices that changed the same password: the later one is used, the other is kept', () => {
  const first = edit(null, { fields: { password: 'old' } }, '1')
  const a = edit(first, { fields: { password: 'mine' } }, '2'), b = edit(first, { fields: { password: 'theirs' } }, '3')
  for (const both of [mergeEntries(a, b), mergeEntries(b, a)]) {
    expect(both.fields.password).toBe('theirs')
    expect(both.past.map(p => p.value).sort()).toEqual(['mine', 'old', 'old'].sort())
  }
})

it('one’s own hidden fields, codes and values for an environment have a history too, and a name has none', () => {
  const e = edit(null, { kind: 'key', title: 'A', own: { x: { label: 'PIN', type: 'hidden', value: '1' }, y: { label: 'Shop', value: 'a' } }, envs: { prod: { value: 'k1' } },
    factors: { t: { type: 'totp', secret: 'S' } } }, '1')
  const next = edit(e, { title: 'B', own: { y: { label: 'Shop', value: 'b' } }, envs: { prod: { value: 'k2' } }, factors: {} }, '2')
  expect(next.past.map(p => [p.field, p.value]).sort()).toEqual([['envs.prod', 'k1'], ['factors.t', 'S'], ['own.x', '1']])
})
