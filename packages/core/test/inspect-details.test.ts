import { expect, test } from 'vitest'
import { addCalls, callOf, repeatedIds, type Call } from '@devflow/core/inspect/calls'
import { draftOfCall } from '@devflow/core/inspect/draft'
import { gotOf, hideIn, isSecret, sentOf } from '@devflow/core/inspect/hide'
import { markOf } from '@devflow/core/inspect/patterns'
import { reportText } from '@devflow/core/inspect/report'

let n = 0
const call = (path: string, more: Partial<Call> = {}): Call => ({ id: `d${++n}`, method: 'GET', url: `https://api.shop.test${path}`, status: 200, ms: 100, size: 2048, at: n * 10, ...more })
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl'

test('a name that signs somebody in is known, and one that only looks like it is left', () => {
  const secret = ['password', 'newPassword', 'access_token', 'accessToken', 'accesstoken', 'X-API-Key', 'apiKey', 'client_secret', 'Authorization', 'Cookie', 'X-CSRF-Token', 'sessionId', 'cardNumber', 'cvc']
  for (const name of secret) expect(isSecret(name), name).toBe(true)
  for (const name of ['author', 'max_tokens', 'keyword', 'design', 'postcode', 'key', 'passenger', 'pinned', 'session', 'Accept-Encoding']) expect(isSecret(name), name).toBe(false)
})

test('secrets go from a body of any kind', () => {
  const body = { user: { name: 'Ana', password: 'x' }, pin: 1234, codes: [`Bearer ${TOKEN}`], tokens: 5 }
  expect(JSON.parse(hideIn(JSON.stringify(body))!)).toEqual({ user: { name: 'Ana', password: '{{password}}' }, pin: '{{pin}}', codes: ['Bearer {{token}}'], tokens: 5 })
  expect(hideIn('name=Ana&password=hunter2&x=1')).toBe('name=Ana&password={{password}}&x=1')
  expect([hideIn('  '), hideIn('hello there'), hideIn('{"password": "cut off'), hideIn(`see ${TOKEN}`)]).toEqual(['', 'hello there', null, 'see {{token}}'])
})

test('headers keep how they sign in, and what a page makes up is dropped', () => {
  const headers = [['authorization', `Bearer ${TOKEN}`], ['x-api-key', 'abc'], ['x-page', '2'], ['bad name', 'x'], 'x', ['a', 5]]
  expect(sentOf({ headers, body: 'a' })).toEqual({ headers: [['authorization', 'Bearer {{token}}'], ['x-api-key', '{{x-api-key}}'], ['x-page', '2']], body: 'a' })
  expect(sentOf({ body: 'y'.repeat(20_001) })).toEqual({ headers: [], body: null })
  expect([sentOf(null), sentOf('x'), gotOf({}), gotOf({ type: 5 })]).toEqual([undefined, undefined, undefined, undefined])
  expect(gotOf({ type: 'application/json', body: '{"token":"abc"}' })!.body).toBe('{\n  "token": "{{token}}"\n}')
  expect(JSON.stringify(callOf({ id: 'a', url: 'https://a.test/', at: 1, sent: { headers: [['cookie', 'sid=abc']], body: '{"password":"hunter2"}' } }))).not.toMatch(/sid=abc|hunter2/)
})

test('the answer comes later, and only the newest are kept', () => {
  const a = call('/a'), got = { type: 'application/json', body: '{}' }
  expect(addCalls([{ ...a, sent: { headers: [], body: '' } }], [{ ...a, ms: null, size: null, got }])[0]).toMatchObject({ ms: 100, size: 2048, sent: { body: '' }, got })
  const list = addCalls([], Array.from({ length: 205 }, () => call('/x', { got })))
  expect(list.filter(c => c.got)).toHaveLength(200)
  expect(list[0].got).toBeUndefined()
})

test('a POST that sends the same again is repeated', () => {
  const post = (body: string | null) => call('/graphql', { method: 'POST', sent: { headers: [], body } }), list = [post('a'), post('b'), post('a'), post(null), post(null)]
  expect([...repeatedIds(list)]).toEqual([list[2].id])
})

test('what stands out in an endpoint is said', () => {
  const at = (path: string, times: number[]) => times.map(t => call(path, { at: t }))
  expect(markOf(at('/poll', [0, 5000, 10_100, 14_900]))).toBe('Every 5 s')
  expect(markOf([1, 2, 3, 4, 5].map(i => call(`/items/${i}`, { at: i * 20 })))).toBe('Once per item: 5 calls')
  expect(markOf([1, 2, 3, 4, 5].map(i => call(`/items/${i}`, { at: i * 9000 })))).toBeNull()
  expect(markOf(at('/me', [0, 10, 9000]))).toBe('Same call 3 times')
  expect(markOf([call('/me'), call('/other')])).toBeNull()
  expect(markOf([call('/me')])).toBeNull()
})

test('a call opens as a request that asks for its secrets', () => {
  const sent = sentOf({ headers: [['authorization', `Bearer ${TOKEN}`], ['content-type', 'application/json'], ['x-shop', '1']], body: '{"password":"x","n":1}' })
  expect(draftOfCall(call('/pay?token=…&page=2', { method: 'POST', sent }))).toMatchObject({
    title: '/pay', method: 'POST', url: 'https://api.shop.test/pay?token={{token}}&page=2', auth: { kind: 'bearer', secret: '{{token}}' },
    headers: [{ name: 'x-shop', value: '1', on: true }], bodyKind: 'json', body: '{\n  "password": "{{password}}",\n  "n": 1\n}',
  })
  const form = sentOf({ headers: [['content-type', 'application/x-www-form-urlencoded']], body: 'a=1&b=two+words' })
  expect(draftOfCall(call('/f', { method: 'POST', sent: form }))).toMatchObject({ bodyKind: 'form', form: [{ name: 'a', value: '1' }, { name: 'b', value: 'two words' }] })
  expect(draftOfCall(call('/old', { method: null }))).toMatchObject({ method: 'GET', bodyKind: 'none', auth: { kind: 'none' } })
})

test('a report has the numbers, what to look at, and tables a page can’t break', () => {
  const text = reportText([call('/me'), call('/me'), call('/a|b', { status: 500 })], { page: 'https://shop.test/?token=x', on: '29 December 2026' })
  expect(text).toContain('| 3 | 1 | 1 | 100 ms | 6 KB |')
  expect(text).toContain('## Worth a look')
  expect(text).toContain('same call 2 times')
  expect(text).toContain('| `GET /a\\|b` | 1 | 1 | 100 ms | 2 KB |')
  expect(text).not.toContain('token=x')
})
