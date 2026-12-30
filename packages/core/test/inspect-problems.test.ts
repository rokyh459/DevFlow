import { expect, test } from 'vitest'
import { addBroke, brokeOf, firstLine, placeOf } from '@devflow/core/inspect/problems'

const broke = (text: string, last: number, at?: string) => brokeOf({ kind: 'error', text, at, last })!

test('what broke is counted, the newest first, and a flood has an end', () => {
  const list = addBroke([broke('a', 1), broke('b', 2)], [broke('a', 5), broke('a', 4), broke('a', 3, 'x.js:1:2')])
  expect(list.map(b => [b.text, b.count, b.last])).toEqual([['a', 3, 5], ['a', 1, 3], ['b', 1, 2]])
  const flood = addBroke([], Array.from({ length: 500 }, (_, i) => broke(`${i}`, i)))
  expect(flood).toHaveLength(200)
  expect(flood[0].text).toBe('499')
})
test('what the page says is checked and cleaned', () => {
  for (const bad of [null, {}, { kind: 'error', text: 'a' }, { kind: 'error', text: 'a', last: NaN }, { kind: 'x', text: 'a', last: 1 }]) expect(brokeOf(bad)).toBeNull()
  expect(broke('https://a.test/?token=abc failed', 1).text).not.toContain('abc')
  expect(broke('No: Bearer abcdef123 {"password": "abc", "id":7} pwd=abc', 1).text).toBe('No: Bearer {{token}} {"password": {{password}}, "id":7} pwd={{pwd}}')
  expect(broke('SyntaxError: Unexpected token: } in session', 1).text).toBe('SyntaxError: Unexpected token: } in session')
})
test('a place is a file and a line', () => {
  const places = ['at pay (https://shop.test/js/app.js?v=1:20:5)', 'https://shop.test/app.js:7:1', 'https://shop.test/orders:12', 'https://shop.test/:5:3', 'nowhere', undefined]
  expect(places.map(placeOf)).toEqual(['app.js:20:5', 'app.js:7:1', 'orders:12', '/:5:3', null, null])
  expect([firstLine(' a\nb'), firstLine('x'.repeat(200)).length]).toEqual(['a', 120])
})
