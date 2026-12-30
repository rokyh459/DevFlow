import { describe, expect, it } from 'vitest'
import { comparePieces, mergePieces, mergeText, patchOf } from '@devflow/core/sync/lines'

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

describe('two versions that were never the same', () => {
  it('have a place to choose at wherever they differ, and share the rest', () => {
    expect(comparePieces('a\nmine\nc', 'a\ntheirs\nc\nd')).toEqual([
      { lines: ['a'] }, { base: [], mine: ['mine'], theirs: ['theirs'] }, { lines: ['c'] }, { base: [], mine: [], theirs: ['d'] },
    ])
    expect(comparePieces('same', 'same')).toEqual([{ lines: ['same'] }])
  })
})

describe('what changed, as a patch', () => {
  it('counts the lines, and has nothing when nothing did', () => {
    expect(patchOf('a\nb\n', 'a\nc\nd\n')).toMatchObject({ additions: 2, deletions: 1, patch: expect.stringContaining('-b\n+c\n+d') })
    expect(patchOf('a', 'a')).toEqual({ patch: '', additions: 0, deletions: 0 })
    expect(patchOf('', 'new\n')).toMatchObject({ additions: 1, deletions: 0 })
  })
})
