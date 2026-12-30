import { expect, test } from 'vitest'
import { addCalls, callOf, endpointOf, filterCalls, groupCalls, MAX_CALLS, repeatedIds, totalsOf, type Call } from '@devflow/core/inspect/calls'
import { callsText } from '@devflow/core/inspect/report'

let n = 0
const call = (url: string, more: Partial<Call> = {}): Call => ({
  id: `c${++n}`, method: 'GET', url: url.startsWith('/') ? `https://api.shop.test${url}` : url, status: 200, ms: 100, size: 1000, at: ++n, ...more,
})

test('what a page says is checked, cut and cleaned', () => {
  const good = { id: 'a', method: 'POST', url: 'https://me:pw@a.test/x?token=abc&page=2', status: 201, ms: 12.6, size: 5, at: 10.2 }
  expect(callOf(good)).toEqual({ id: 'a', method: 'POST', url: 'https://a.test/x?token=…&page=2', status: 201, ms: 13, size: 5, at: 10 })
  const wrong = [{ id: '' }, { id: 'x'.repeat(41) }, { url: 'data:text/plain,hi' }, { at: 'now' }, { at: NaN }].map(w => ({ ...good, ...w }))
  for (const bad of [null, 'x', {}, ...wrong]) expect(callOf(bad)).toBeNull()
  expect(callOf({ ...good, method: '<b>', status: 7, ms: -1, size: Infinity, error: 5 }))
    .toEqual({ id: 'a', method: null, url: 'https://a.test/x?token=…&page=2', status: null, ms: null, size: null, at: 10 })
  expect(callOf({ ...good, error: 'e'.repeat(900) })!.error).toHaveLength(300)
})

test('more about a call goes to it, and the list has an end', () => {
  const a = call('/a', { size: null })
  expect(addCalls([a], [{ ...a, size: 42, ms: 7, status: null }])).toEqual([{ ...a, size: 42, ms: 7 }])
  // The browser told of it first, and the page then says what it was.
  expect(addCalls([{ ...a, method: null, status: null, size: 42 }], [{ ...a, size: null }])).toEqual([{ ...a, size: 42 }])
  const list = addCalls([a], Array.from({ length: MAX_CALLS }, (_, i) => call(`/${i}`)))
  expect(list).toHaveLength(MAX_CALLS)
  expect(list).not.toContain(a)
})

test('one thing or another is the same endpoint', () => {
  const ids = ['7', '3f2b8c1e-4a5d-4c6b-9e7f-0a1b2c3d4e5f', '65a1f0c2b3d4e5f607182930', '01JGZ8Q5V7K3M9N2P4R6S8T0WX']
  for (const id of ids) expect(endpointOf(`https://a.test/users/${id}/orders?page=2`)).toBe('/users/:id/orders')
  for (const name of ['me', 'v2', 'deadbeefcafe', 'recommended-for-your-account']) expect(endpointOf(`https://a.test/${name}`)).toBe(`/${name}`)
})

test('the same read again is repeated; a POST to one address isn’t', () => {
  const list = [call('/me'), call('/me'), call('/me?x=1'), call('/graphql', { method: 'POST' }), call('/graphql', { method: 'POST' }), call('/old', { method: null }), call('/old', { method: null })]
  expect([...repeatedIds(list)]).toEqual([list[1].id])
})

test('groups count, add up and sort', () => {
  const list = [call('/users/1', { ms: 100 }), call('/users/2', { ms: 300, status: 500 }), call('https://stats.test/hit', { ms: 900, size: null, status: null, error: 'Failed to fetch' })]
  expect(groupCalls(list, 'domain', 'count').map(g => [g.label, g.count, g.failed, g.ms, g.size])).toEqual([['api.shop.test', 2, 1, 200, 2000], ['stats.test', 1, 1, 900, null]])
  expect(groupCalls(list, 'domain', 'time')[0].label).toBe('stats.test')
  expect(groupCalls(list, 'endpoint', 'count')[0]).toMatchObject({ label: 'GET /users/:id', note: 'api.shop.test', count: 2 })
  expect(groupCalls(list, 'status', 'count').map(g => g.label).sort()).toEqual(['200', '500', 'No answer'])
  expect(groupCalls(list, 'none', 'newest').map(g => g.label)).toEqual(['GET /hit', 'GET /users/2', 'GET /users/1'])
  expect(totalsOf([])).toEqual({ count: 0, failed: 0, repeated: 0, ms: null, size: null, last: 0 })
})

test('a filter keeps what it says', () => {
  const list = [call('/a'), call('/a'), call('/slow', { ms: 1500 }), call('/bad', { status: 404 }), call('https://notshop.test/x')]
  const with_ = (show: Parameters<typeof filterCalls>[1]['show'], find = '') => filterCalls(list, { show, find, site: 'www.shop.test' }).map(c => list.indexOf(c))
  expect([with_('all'), with_('failed'), with_('slow'), with_('repeated'), with_('site'), with_('others')]).toEqual([[0, 1, 2, 3, 4], [3], [2], [1], [0, 1, 2, 3], [4]])
  expect([with_('all', 'BAD'), with_('all', '404'), with_('failed', 'slow')]).toEqual([[3], [3], []])
})

test('a task says what was called, and a page can’t break out of it', () => {
  const groups = groupCalls([call('/users/1'), call('/users/1'), call('/x`\n# Heading', { status: 500 })], 'endpoint', 'count')
  const text = callsText(groups, 'https://shop.test/?token=abc')
  expect(text).toContain('Page: <https://shop.test/?token=…>')
  expect(text).toContain('- [ ] `GET /users/:id (api.shop.test)`: 2 calls, same call 2 times, 100 ms on average')
  expect(text).toContain('- `GET https://api.shop.test/users/1 answered 200` 2 times')
  expect(text).not.toMatch(/^# Heading/m)
  expect(callsText([groups[0]], 'https://shop.test/')).not.toContain('[ ]')
  expect(callsText(groupCalls(Array.from({ length: 14 }, (_, i) => call(`/${i}`)), 'domain', 'count'), 'https://shop.test/')).toContain('- and 4 more')
})
