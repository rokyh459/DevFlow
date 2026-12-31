import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addSent, changeApi, HISTORY_KEY, loadApi, loadHistory, SETTINGS_KEY, variablesOf } from '@devflow/core/api/client'
import { fromCurl, fromOpenApi } from '@devflow/core/api/import'
import { blankRequest, hideSecrets, toCurl, toWire } from '@devflow/core/api/request'
import { AGENT_TYPES } from '@devflow/core/model/schemas'

const pair = (name: string, value: string, on = true) => ({ name, value, on })

describe('sending a request', () => {
  it('fills in variables, also those inside others, and names the missing ones', () => {
    const vars = [{ name: 'host', value: 'localhost:3000' }, { name: 'base_url', value: 'http://{{host}}/v1' }, { name: 'loop', value: '{{loop}}' }]
    const r = { ...blankRequest(), method: 'POST' as const, url: '{{base_url}}/orders/{{ id }}', headers: [pair('X-Off', '1', false), pair('X-Host', '{{host}}')], bodyKind: 'json' as const, body: '{"a":"{{loop}}"}' }
    const { wire, missing } = toWire(r, vars)
    expect(wire.url).toBe('http://localhost:3000/v1/orders/{{ id }}')
    expect(missing).toEqual(['id', 'loop'])
    expect(wire.headers).toEqual([['X-Host', 'localhost:3000'], ['Content-Type', 'application/json']])
  })
  it('knows a short address, signs in, and sends no body with GET', () => {
    expect(toWire({ ...blankRequest(), url: 'localhost:3000/x' }, []).wire.url).toBe('http://localhost:3000/x')
    expect(toWire({ ...blankRequest(), url: 'api.shop.test', bodyKind: 'text', body: 'x' }, []).wire).toEqual({ method: 'GET', url: 'https://api.shop.test', headers: [] })
    expect(toWire({ ...blankRequest(), url: 'x', auth: { kind: 'basic', user: 'é', secret: 'p' } }, []).wire.headers).toEqual([['Authorization', 'Basic w6k6cA==']])
    expect(toWire({ ...blankRequest(), method: 'POST', url: 'x', bodyKind: 'form', form: [pair('a b', '1&2')] }, []).wire.body).toBe('a+b=1%262')
  })
})

describe('saving a request', () => {
  it('takes out what is secret and leaves its name', () => {
    const r = { ...blankRequest(), title: 'List orders', url: 'https://me:pw@shop.test/x?api_key=k%201&page=2', headers: [pair('Authorization', 'Bearer abc'), pair('X-Api-Key', '{{key}}'), pair('Accept', 'text/csv')], form: [pair('password', 'abc')], auth: { kind: 'basic' as const, user: 'me', secret: 'hush' } }
    const { request, secrets } = hideSecrets(r, [])
    const text = JSON.stringify(request)
    for (const s of ['abc', 'hush', ':pw@', 'k%201', 'k 1']) expect(text).not.toContain(s)
    expect(request.headers).toEqual([pair('Authorization', 'Bearer {{list_orders_authorization}}'), pair('X-Api-Key', '{{key}}'), pair('Accept', 'text/csv')])
    expect(request.form[0].value).toBe('{{list_orders_authorization}}') // the same value is one variable
    expect(request.url).toContain('page=2')
    expect(secrets.every(s => s.secret)).toBe(true)
    expect(secrets.map(s => s.value).sort()).toEqual(['abc', 'hush', 'k 1', 'pw'])
    expect(toWire(request, secrets).wire.headers).toEqual(toWire(r, []).wire.headers)
  })
  it('never takes a name that is there already, and changes nothing the second time', () => {
    const r = { ...blankRequest(), title: 'A', auth: { kind: 'bearer' as const, user: '', secret: 'new' } }
    const first = hideSecrets(r, [{ name: 'a_token', value: 'old', secret: true }])
    expect(first.secrets).toEqual([{ name: 'a_token_2', value: 'new', secret: true }])
    expect(hideSecrets(first.request, first.secrets)).toEqual({ request: first.request, secrets: [] })
    expect(hideSecrets({ ...r, auth: { kind: 'none', user: '', secret: 'left over' } }, []).request.auth.secret).toBe('')
  })
  it('is nothing agents can read', () => expect(AGENT_TYPES).not.toContain('request'))
})

describe('cURL', () => {
  it('reads what DevTools copies', () => {
    const r = fromCurl(`curl 'https://shop.test/api/orders?x=1' \\\n  -H 'accept: */*' \\\n  -H 'authorization: Bearer abc' \\\n  -b 'sid=1; b=2' \\\n  --data-raw $'{"name":"it\\'s \\u0021"}' \\\n  --compressed`)!
    expect(r).toMatchObject({ method: 'POST', url: 'https://shop.test/api/orders?x=1', auth: { kind: 'bearer', secret: 'abc' }, headers: [pair('accept', '*/*'), pair('Cookie', 'sid=1; b=2')], bodyKind: 'json', title: 'POST /api/orders' })
    expect(JSON.parse(r.body)).toEqual({ name: "it's !" })
  })
  it('reads forms, glued options, sign-ins and -G', () => {
    expect(fromCurl('curl -XPUT -u me:pw http://localhost:1/a -d a=1 -d "b=x y"')).toMatchObject({ method: 'PUT', auth: { kind: 'basic', user: 'me', secret: 'pw' }, bodyKind: 'form', form: [pair('a', '1'), pair('b', 'x y')] })
    expect(fromCurl('curl -G http://x.test --data-urlencode "q=a b" -o out.txt -sSL')).toMatchObject({ method: 'GET', url: 'http://x.test?q=a%20b' })
    expect(fromCurl('$ curl -I http://x.test')!.method).toBe('HEAD')
    expect(fromCurl('wget http://x.test')).toBeNull(); expect(fromCurl('curl -v')).toBeNull(); expect(fromCurl('')).toBeNull()
  })
  it('writes one that reads back the same', () => {
    const r = { ...blankRequest(), method: 'PATCH' as const, url: 'https://x.test/a', headers: [pair('X-A', "it's")], bodyKind: 'json' as const, body: '{\n  "a": 1\n}' }
    expect(fromCurl(toCurl(r))).toMatchObject({ method: 'PATCH', url: r.url, bodyKind: 'json', body: r.body })
  })
})

describe('OpenAPI', () => {
  const file = `openapi: 3.0.0
info: { title: Shop }
servers: [{ url: 'https://{env}.shop.test/v1/', variables: { env: { default: api } } }]
security: [{ jwt: [] }]
components:
  securitySchemes: { jwt: { type: http, scheme: bearer }, key: { type: apiKey, in: header, name: X-Key } }
  schemas:
    Order: { type: object, properties: { id: { type: string, readOnly: true }, count: { type: integer }, lines: { type: array, items: { $ref: '#/components/schemas/Order' } }, state: { enum: [new, paid] } } }
paths:
  /orders/{order-id}:
    parameters: [{ name: order-id, in: path, required: true, schema: { type: string } }, { name: full, in: query, required: true, schema: { type: boolean } }]
    get: { summary: Read an order, security: [{ key: [] }] }
    put: { requestBody: { content: { application/json: { schema: { $ref: '#/components/schemas/Order' } } } } }
`
  it('makes a request of every operation', () => {
    const api = fromOpenApi(file)
    expect(api).toMatchObject({ name: 'Shop', baseUrl: 'https://api.shop.test/v1', more: 0 })
    expect(api.requests.map(r => [r.method, r.title, r.url])).toEqual([['GET', 'Read an order', '{{base_url}}/orders/:order-id?full=false'], ['PUT', 'PUT /orders/{order-id}', '{{base_url}}/orders/:order-id?full=false']])
    expect(api.requests[0]).toMatchObject({ headers: [], auth: { kind: 'apikey', user: 'X-Key', secret: '{{api_key}}', more: { in: 'header' } }, paths: [pair('order-id', '')] })
    expect(api.requests[1].auth).toMatchObject({ kind: 'bearer', secret: '{{token}}' })
    expect(JSON.parse(api.requests[1].body)).toMatchObject({ count: 0, state: 'new' })
  })
  it('reads Swagger 2, and says in words what isn’t one', () => {
    expect(fromOpenApi(JSON.stringify({ swagger: '2.0', host: 'a.test', basePath: '/v2', paths: { '/x': { post: { parameters: [{ in: 'body', name: 'b', schema: { type: 'object', properties: { a: { type: 'string', example: 'z' } } } }] } } } }))).toMatchObject({ baseUrl: 'https://a.test/v2', requests: [{ bodyKind: 'json', body: '{\n  "a": "z"\n}' }] })
    expect(() => fromOpenApi('{')).toThrow(/readable/); expect(() => fromOpenApi('a: 1')).toThrow(/OpenAPI/); expect(() => fromOpenApi('{"openapi":"3","paths":{}}')).toThrow(/no requests/)
  })
})

describe('what stays on this computer', () => {
  const kept: Record<string, unknown> = {}
  beforeEach(() => {
    for (const k of Object.keys(kept)) delete kept[k]
    const area = { get: async (k: string) => ({ [k]: kept[k] }), set: async (v: object) => { Object.assign(kept, v) }, remove: async (k: string | string[]) => { for (const x of [k].flat()) delete kept[x] } }
    vi.stubGlobal('chrome', { storage: { local: area, session: { get: async () => ({ devflow_db_key: btoa('k'.repeat(32)) }), set: async () => {} } }, runtime: { id: 'x', sendMessage: async () => ({}) } })
  })
  it('is sealed, variables and history both', async () => {
    await changeApi(s => ({ shared: [{ name: 'a', value: 'everywhere' }, { name: 'b', value: 'hidden-value', secret: true }], environments: [{ id: 'e', name: 'Local', vars: [{ name: 'a', value: 'here' }] }], active: 'e' }))
    await addSent({ request: { ...blankRequest(), url: 'https://secret-host.test' }, requestId: null, status: 200, ms: 1, error: null })
    expect(typeof kept[SETTINGS_KEY]).toBe('string'); expect(typeof kept[HISTORY_KEY]).toBe('string')
    expect(JSON.stringify(kept)).not.toMatch(/hidden-value|secret-host|everywhere/)
    expect(variablesOf(await loadApi()).map(v => v.value)).toEqual(['here', 'hidden-value'])
    expect((await loadHistory())[0].request.url).toBe('https://secret-host.test')
  })
})
