import { describe, expect, it } from 'vitest'
import { cookiesFor, type Cookie } from '@devflow/core/api/client'
import { countFolders, detect, hasScripts } from '@devflow/core/api/detect'
import { pairsFrom } from '@devflow/core/api/params'
import { countRequests } from '@devflow/core/api/postman'

const flat = (text: string) => pairsFrom(text)?.map(p => [p.name, p.value, p.on])

describe('pasting names and values', () => {
  it('reads headers, .env lines, a query and JSON', () => {
    expect(flat(':authority: shop.test\nAccept: */*\nReferer: http://x.test/a=1\n//X-Off: 1')).toEqual([['Accept', '*/*', true], ['Referer', 'http://x.test/a=1', true], ['X-Off', '1', false]])
    expect(flat('# the server\nexport BASE_URL="http://localhost:3000"\nTOKEN=a:b=c\nEMPTY=')).toEqual([['BASE_URL', 'http://localhost:3000', true], ['TOKEN', 'a:b=c', true], ['EMPTY', '', true]])
    expect(flat('?a=1&q=red%20shoes&flag')).toEqual([['a', '1', true], ['q', 'red shoes', true], ['flag', '', true]])
    expect(flat('{"a": 1, "b": "x"}')).toEqual([['a', '1', true], ['b', 'x', true]])
  })
  it('leaves a plain name, an address and a variable alone', () => { for (const t of ['Accept', 'two words', 'http://x.test/a', '{{name}}', '', '{"a":']) expect(pairsFrom(t)).toBeNull() })
})

describe('what is imported', () => {
  const openapi = 'openapi: 3.0.0\ninfo: { title: Shop }\nservers: [{ url: /v1 }]\npaths:\n  /a: { get: { tags: [One] }, post: { tags: [Two] } }\n  /b: { get: {} }'
  it('knows each kind', () => {
    expect(detect('curl http://x.test/a')).toMatchObject({ kind: 'request', request: { url: 'http://x.test/a' } })
    expect(detect(' http://localhost:3000/openapi.json ')).toEqual({ kind: 'address', url: 'http://localhost:3000/openapi.json' })
    expect(detect('{"name":"Local","values":[{"key":"a","value":"1"}]}')).toMatchObject({ kind: 'environment', environment: { name: 'Local', vars: [{ name: 'a', value: '1' }] } })
    expect(detect('PORT=1\nAPI_TOKEN=x', { name: '.env.staging' })).toMatchObject({ kind: 'environment', environment: { name: 'staging', vars: [{ name: 'PORT', value: '1' }, { name: 'API_TOKEN', value: 'x', secret: true }] } })
    const p = detect(JSON.stringify({ info: { name: 'Shop' }, item: [{ name: 'In', item: [{ name: 'a', request: { url: 'x' }, event: [{ listen: 'test', script: { exec: ['1'] } }] }] }] }))
    expect(p).toMatchObject({ kind: 'collection', from: 'Postman' })
    if (p.kind === 'collection') expect([countRequests(p.folder), countFolders(p.folder), hasScripts(p.folder)]).toEqual([1, 1, true])
  })
  it('takes a server without a host from where the file is', () => {
    const f = detect(openapi, { at: 'http://localhost:3000/docs/openapi.yaml' })
    expect(f).toMatchObject({ kind: 'collection', from: 'OpenAPI', folder: { title: 'Shop', vars: [{ name: 'base_url', value: 'http://localhost:3000/v1' }] } })
    if (f.kind === 'collection') expect([countRequests(f.folder), f.folder.folders.map(x => x.title), hasScripts(f.folder)]).toEqual([3, ['One', 'Two'], false])
  })
  it('says what is wrong', () => { expect(() => detect('curl -v')).toThrow(/no address/); expect(() => detect('{"a":')).toThrow(/can’t be read/); expect(() => detect('hello')).toThrow(/OpenAPI/) })
})

it('cookies go to their own site only', () => {
  const c = (p: Partial<Cookie>): Cookie => ({ name: 'a', value: '1', domain: 'shop.test', path: '/', expires: null, secure: false, httpOnly: false, hostOnly: true, ...p })
  const jar = [c({ name: 'own' }), c({ name: 'wide', hostOnly: false }), c({ name: 'old', expires: 1 }), c({ name: 'other', domain: 'x.test' })]
  expect(cookiesFor('http://shop.test/a', jar).map(x => x.name)).toEqual(['own', 'wide']); expect(cookiesFor('http://api.shop.test', jar).map(x => x.name)).toEqual(['wide']); expect(cookiesFor('nothing', jar)).toEqual([])
})
