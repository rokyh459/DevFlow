import { describe, expect, it } from 'vitest'
import { changesFor } from '@devflow/modules/docs/ui/editor/takeIn'

/** What `mine` becomes. */
const merged = (base: string, mine: string, theirs: string) => {
  const [b, m, t] = [base, mine, theirs].map(s => [...s]), c = changesFor(b, m, t)
  if (!c) return null
  for (const { from, to, put } of c.reverse()) m.splice(from, to - from, ...t.slice(...put))
  return m.join('')
}

describe('a doc changed somewhere else while it is open', () => {
  it('becomes theirs when nothing was changed here', () => {
    for (const theirs of ['abc', 'abXc', 'Xabc', 'abcX', 'aXc', 'ac', '', 'XYZ', 'cab']) expect(merged('abc', 'abc', theirs)).toBe(theirs)
    expect(merged('', '', 'ab')).toBe('ab')
  })
  it('keeps what both changed in different places', () => {
    expect(merged('abcd', 'aMcd', 'abcT')).toBe('aMcT')
    expect(merged('abcd', 'abcdM', 'Tabcd')).toBe('TabcdM')
    expect(merged('abcd', 'acd', 'abcTd')).toBe('acTd')
  })
  it('asks when both changed the same block', () => {
    expect(merged('abc', 'aMc', 'aTc')).toBeNull()
    expect(merged('abc', 'ac', 'aTc')).toBeNull()
  })
})
