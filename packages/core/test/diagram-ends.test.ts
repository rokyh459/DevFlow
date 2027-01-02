import { describe, expect, it } from 'vitest'
import { endsOf } from '@devflow/core/diagram/ends'
import { HEAD, WIDTH, type Card, type Tie } from '@devflow/core/diagram/model'

const card = (id: string): Card => ({ id, title: id, schema: null, name: id, comment: '', fields: [], shown: [], w: WIDTH, h: HEAD })
const tie = (from: number, to: number, arrow?: number): Tie => ({ id: `${from}-${to}`, from, to, target: '', column: '', many: false, arrow })
const none = new Set<string>()

describe('where arrows start and end', () => {
  // 0 on the right; the others on the left, from top to bottom.
  const cards = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(card), xs = [600, 0, 0, 0, 0, 0, 0], ys = [200, 0, 80, 160, 240, 320, 400]
  it('gives each that arrives a place, in the order of where it comes from', () => {
    const ties = [tie(0, 3, 1), tie(0, 1, 1), tie(0, 2, 1)], ends = endsOf(cards, ties, xs, ys, none)
    expect(ties.map(t => ends.get(t)![0])).toEqual([9, -9, 0])
  })
  it('starts those that leave apart from the heads, also between the same two', () => {
    const into = tie(0, 1, 1), back = tie(1, 0, 1), ends = endsOf(cards, [into, back], xs, ys, none)
    expect(ends.get(into)![0]).toBeLessThan(ends.get(back)![1])
    expect(ends.get(into)![1]).toBeGreaterThan(ends.get(back)![0])
  })
  it('keeps them on the card when there are more than fit', () => {
    const ties = [1, 2, 3, 4, 5, 6].map(i => tie(0, i, 1)), at = [...endsOf(cards, [...ties, tie(1, 0, 1)], xs, ys, none).values()].flat()
    expect(Math.max(...at.map(Math.abs))).toBeLessThan(HEAD / 2 - 4)
    expect(new Set(ties.map(t => endsOf(cards, ties, xs, ys, none).get(t)![0])).size).toBe(4)
  })
  it('leaves out what is hidden, and the lines of a database', () => {
    const hidden = tie(0, 1, 1), shown = tie(0, 2, 1), key = tie(0, 3), ends = endsOf(cards, [hidden, shown, key], xs, ys, new Set(['b']))
    expect([...ends]).toEqual([[shown, [0, 0]]])
  })
})
