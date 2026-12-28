import { describe, expect, it } from 'vitest'
import { mergePieces, mergeText } from '../src/core/sync/lines'

describe('two versions of a text', () => {
  const base = 'a\nb\nc\nd\ne\n'
  it('are put together when they changed other lines', () => {
    expect(mergeText(base, 'A\nb\nc\nd\ne\n', 'a\nb\nc\nd\nE\n')).toBe('A\nb\nc\nd\nE\n')
    expect(mergeText(base, 'new\na\nb\nc\nd\ne\n', 'a\nb\nc\ne\n')).toBe('new\na\nb\nc\ne\n')
  })
  it('are one when they changed the same to the same, or only one changed', () => {
    expect(mergeText(base, 'a\nX\nc\nd\ne\n', 'a\nX\nc\nd\ne\n')).toBe('a\nX\nc\nd\ne\n')
    expect(mergeText(base, base, '')).toBe('')
    expect(mergeText('', '', 'x')).toBe('x')
  })
  it('are left to a person where they changed the same line, with the rest already together', () => {
    expect(mergeText(base, 'a\nX\nc\nd\ne\n', 'a\nY\nc\nd\nE\n')).toBeNull()
    expect(mergePieces(base, 'a\nX\nc\nd\ne\n', 'a\nY\nc\nd\nE\n')).toEqual([
      { lines: ['a'] }, { base: ['b'], mine: ['X'], theirs: ['Y'] }, { lines: ['c', 'd', 'E', ''] },
    ])
  })
  it('keep their line ends', () => { expect(mergeText('a\r\nb\r\nc', 'A\r\nb\r\nc', 'a\r\nb\r\nC')).toBe('A\r\nb\r\nC') })
})
