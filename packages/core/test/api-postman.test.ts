import { describe, expect, it, vi } from 'vitest'
import runtime from '@devflow/core/api/scriptRuntime.js?raw'
import { signJwt } from '@devflow/core/api/auth'
import { variablesOf, type ApiSettings } from '@devflow/core/api/client'
import { LANGUAGES, toCode } from '@devflow/core/api/codegen'
import { fromCurl } from '@devflow/core/api/import'
import { paramsOf, pathsOf, withParams } from '@devflow/core/api/params'
import { fromPostman, fromPostmanEnvironment, isEnvironment, isPostman, toPostman, toPostmanEnvironment } from '@devflow/core/api/postman'
import { authOf, blankRequest, draftOf, hideFolderSecrets, hideSecrets, toCurl, toWire } from '@devflow/core/api/request'
import { applyChanges } from '@devflow/core/api/run'
import type { ScriptInput, ScriptOutput } from '@devflow/core/api/script'
import { fill } from '@devflow/core/api/variables'

const pair = (name: string, value: string, on = true) => ({ name, value, on })

describe('the tables of an address', () => {
  it('are read from it and written back, with what is off kept', () => {
    const url = 'https://x.test/a?q=a%20b&{{key}}=1&page=2#top'
    const list = paramsOf(url, [])
    expect(list).toEqual([pair('q', 'a b'), pair('{{key}}', '1'), pair('page', '2')])
    expect(withParams(url, list)).toBe(url)
    const off = list.map((p, i) => (i === 1 ? { ...p, on: false } : p))
    expect(withParams(url, off)).toBe('https://x.test/a?q=a%20b&page=2#top')
    expect(paramsOf('https://x.test/a?q=c&page=2', off)).toEqual([pair('q', 'c'), pair('{{key}}', '1', false), pair('page', '2')])
    expect(withParams('x.test', [pair('a&b', '1&2=3'), pair('', '')])).toBe('x.test?a%26b=1%262=3')
    expect(paramsOf('x.test?a%26b=1%262=3', [])).toEqual([pair('a&b', '1&2=3')])
  })
  it('knows /:id, and not a port or a verb', () => {
    expect(pathsOf('http://localhost:3000/users/:id/posts/:post-id?x=/:no', [pair('id', '7')])).toEqual([pair('id', '7'), pair('post-id', '')])
    expect(pathsOf('{{base}}/docs/1:batchUpdate', [])).toEqual([])
    const r = { ...blankRequest(), url: 'http://a.test/u/:id/:b', paths: [pair('id', '{{me}}')] }
    expect(toWire(r, [{ name: 'me', value: 'a/b' }])).toMatchObject({ wire: { url: 'http://a.test/u/a%2Fb/:b' }, missing: [':b'] })
  })
})

describe('sign-ins and bodies', () => {
  const at = (p: object) => toWire({ ...blankRequest(), method: 'POST', url: 'http://a.test/x', ...p }, [{ name: 'k', value: 'v 1' }]).wire
  it('puts a key where it belongs, and leaves digest and AWS to the helper', () => {
    expect(at({ auth: { kind: 'apikey', user: 'X-Key', secret: '{{k}}' } }).headers).toEqual([['X-Key', 'v 1']])
    expect(at({ url: 'http://a.test/x?a=1#h', auth: { kind: 'apikey', user: 'key', secret: '{{k}}', more: { in: 'query' } } }).url).toBe('http://a.test/x?a=1&key=v%201#h')
    expect(at({ auth: { kind: 'aws', user: 'AK', secret: 's', more: { service: 's3' } } }).sign).toEqual({ kind: 'aws', key: 'AK', secret: 's', region: 'us-east-1', service: 's3', session: '' })
  })
  it('takes the sign-in of the nearest folder that has one', () => {
    const basic = { kind: 'basic' as const, user: 'a', secret: 'b' }, up = { kind: 'inherit' as const, user: '', secret: '' }
    expect(authOf(up, [{ auth: up }, { auth: basic }])).toBe(basic); expect(authOf(up, []).kind).toBe('none'); expect(authOf({ ...basic, kind: 'none' }, [{ auth: basic }]).kind).toBe('none')
  })
  it('sends forms with files, GraphQL and its own settings', () => {
    const file = { id: '1', name: 'a.png', size: 3, type: 'image/png' }
    expect(at({ bodyKind: 'multipart', form: [pair('n', '{{k}}'), { ...pair('f', ''), file }, pair('off', '1', false)] })).toMatchObject({ parts: [{ name: 'n', value: 'v 1' }, { name: 'f', file, type: 'image/png' }] })
    expect(at({ bodyKind: 'file', file })).toMatchObject({ file, headers: [['Content-Type', 'image/png']] })
    expect(JSON.parse(at({ bodyKind: 'graphql', body: '{ a }', graphql: '{"id": "{{k}}"}' }).body!)).toEqual({ query: '{ a }', variables: { id: 'v 1' } })
    expect(at({ settings: { timeout: 5, follow: false, verify: false, cookies: true } })).toMatchObject({ timeout: 5000, follow: false, verify: false })
  })
  it('signs a JWT as jwt.io does', async () => {
    expect(await signJwt('HS256', 'your-256-bit-secret', '{"sub":"1234567890","name":"John Doe","iat":1516239022}')).toBe('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c')
    await expect(signJwt('HS256', 'x', '{')).rejects.toThrow(/payload/)
  })
  it('hides what else is secret: OAuth passwords, keys that are off, a folder’s variables', () => {
    const { request, secrets } = hideSecrets({ ...blankRequest(), title: 'A', params: [pair('api_key', 'k-1', false)], auth: { kind: 'oauth2', user: 'id', secret: 'k-2', more: { password: 'k-3', scope: 'read' } } }, [])
    expect(JSON.stringify(request)).not.toMatch(/k-\d/); expect(secrets).toHaveLength(3); expect(request.auth.more!.scope).toBe('read')
    const c = hideFolderSecrets({ title: 'Shop', auth: { kind: 'bearer', user: '', secret: 'four' }, vars: [{ name: 'token', value: 'five' }, { name: 'host', value: 'a.test' }] }, [])
    expect(JSON.stringify(c.folder)).not.toMatch(/four|five/); expect(c.folder.vars[1].value).toBe('a.test')
    // The variable of the folder and the one with its value can't have one name, or it would stand for itself.
    expect(fill('{{token}}', [...c.folder.vars, ...c.secrets])).toBe('five')
  })
  it('still opens what was saved before', () => expect(draftOf({ title: 'Old', url: 'x', auth: { kind: 'none', user: '', secret: '' } })).toMatchObject({ params: [], bodyKind: 'none', settings: { follow: true }, collectionId: null }))
})

describe('variables', () => {
  it('come from the environment, then the nearest folder, then everywhere', () => {
    const v = (name: string, value: string) => ({ name, value })
    const s: ApiSettings = { shared: [v('a', 'all'), v('d', 'all')], environments: [{ id: 'e', name: 'E', vars: [v('a', 'env')] }], active: 'e', folders: { out: [v('c', 'script')] } }
    const all = variablesOf(s, [{ id: 'in', vars: [v('b', 'in')] }, { id: 'out', vars: [v('a', 'out'), v('b', 'out'), v('c', 'out')] }])
    expect(Object.fromEntries(all.map(x => [x.name, x.value]))).toEqual({ a: 'env', b: 'in', c: 'script', d: 'all' })
    const next = applyChanges(s, [{ scope: 'environment', name: 'token', value: 't' }, { scope: 'collection', name: 'c', value: null }, { scope: 'globals', name: 'd', value: 'new' }], 'out')
    expect(next.environments[0].vars[1]).toEqual({ name: 'token', value: 't', secret: true }); expect(next.folders!.out).toEqual([]); expect(next.shared[1].value).toBe('new')
  })
  it('are made up with Postman’s names', () => {
    expect(fill('{{$guid}}', [])).toMatch(/^[\da-f-]{36}$/); expect(fill('{{ $randomEmail }}', [])).toMatch(/@example\.com$/)
    const missing = new Set<string>(); fill('{{$nope}}', [], missing); expect([...missing]).toEqual(['$nope'])
  })
})

/** The worker's side for real, with a stand-in for the worker. */
function run(code: string, more: Partial<ScriptInput> = {}, answer: (q: any) => any = () => ({})): Promise<ScriptOutput & { logs: string[] }> {
  return new Promise(done => {
    const logs: string[] = [], self: any = { setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) }
    self.postMessage = (m: any) => { if (m.type === 'log') logs.push(m.text); else if (m.type === 'send') setTimeout(() => self.onmessage({ data: { id: m.id, answer: answer(m.request) } }), 1); else done({ ...m, logs }) }
    new Function('self', runtime)(self)
    self.onmessage({ data: { code, about: { eventName: 'test', iteration: 0, iterationCount: 1, requestName: 'R', requestId: '1' }, vars: { environment: { host: 'a.test' }, environmentName: 'Local', globals: {}, collection: { c: '1' }, data: { row: '3' }, local: {} }, request: { method: 'GET', url: 'http://{{host}}/x', headers: [], body: '' }, cookies: { sid: 's' }, ...more } })
  })
}
const response = { status: 201, statusText: 'Created', headers: [['Content-Type', 'application/json']] as [string, string][], ms: 40, size: 20, text: '{"id":7,"tags":["a","b"],"user":{"name":"Ada"}}' }

describe('scripts', () => {
  it('runs the tests people write in Postman', async () => {
    const r = await run(`
      const body = pm.response.json()
      pm.test('status', () => { pm.response.to.have.status(201); pm.expect(pm.response.code).to.be.oneOf([200, 201]) })
      pm.test('body', () => {
        pm.expect(body).to.be.an('object').that.has.property('id', 7)
        pm.expect(body.tags).to.be.an('array').and.to.have.lengthOf(2); pm.expect(body.tags).to.have.length.above(1); pm.expect(body.tags).to.include('a').and.not.include('z')
        pm.expect(body.user).to.eql({ name: 'Ada' }); pm.expect(body).to.have.nested.property('user.name', 'Ada'); pm.expect(body.id).to.be.a('number'); pm.expect('').to.be.empty; pm.expect(() => { throw new Error('no') }).to.throw('no')
        pm.expect(pm.response.responseTime).to.be.below(200); pm.expect(pm.response.headers.get('content-type')).to.include('json'); pm.response.to.have.jsonBody('user.name', 'Ada'); pm.response.to.not.be.error
      })
      pm.test('wrong', () => pm.expect(body.id).to.equal(8))
      pm.test('waits', async () => { await new Promise(ok => setTimeout(ok, 5)); pm.expect(1).to.equal(2, 'x') })
      pm.test('calls back', done => setTimeout(done, 1))
      tests['old way'] = responseCode.code === 201
      pm.environment.set('token', body.id); pm.collectionVariables.unset('c')
      console.log('id', body)
      pm.execution.setNextRequest(null)`, { response })
    expect(r.error).toBeNull()
    expect(r.tests.map(t => [t.name, t.ok])).toEqual([['status', true], ['body', true], ['wrong', false], ['waits', false], ['calls back', true], ['old way', true]])
    expect(r.tests[2].error).toBe('expected 7 to equal 8')
    expect(r.changes).toEqual([{ scope: 'environment', name: 'token', value: '7' }, { scope: 'collection', name: 'c', value: null }]); expect(r.next).toBeNull(); expect(r.logs[0]).toContain('"name": "Ada"')
  })
  it('says “not” when it means not', async () => {
    const r = await run(`for (const [n, f] of Object.entries({ a: () => pm.expect(1).to.not.equal(1), b: () => pm.expect([1]).to.not.include(1), c: () => pm.expect(null).to.not.be.null, d: () => pm.expect({ a: 1 }).to.not.have.property('a'), e: () => pm.expect('x').to.be.a('number') })) pm.test(n, f)`)
    expect(r.tests.map(t => t.ok)).toEqual([false, false, false, false, false])
  })
  it('changes the request before it goes, and sends its own', async () => {
    const seen = vi.fn(() => response)
    const r = await run(`
      pm.request.headers.upsert({ key: 'X-Sign', value: pm.variables.replaceIn('{{host}}-{{row}}') }); pm.request.url = pm.request.url + '?n=1'; pm.variables.set('mine', 5)
      const a = await pm.sendRequest({ url: 'http://{{host}}/login', method: 'POST', header: { 'Content-Type': 'application/json' }, body: { mode: 'raw', raw: '{"a":1}' } })
      pm.sendRequest('http://b.test', (e, res) => { pm.globals.set('later', res.code) })
      pm.globals.set('id', a.json().id)`, {}, seen)
    expect(r.request).toMatchObject({ url: 'http://{{host}}/x?n=1', headers: [['X-Sign', 'a.test-3']] }); expect(r.local).toEqual({ mine: '5' })
    expect(seen).toHaveBeenNthCalledWith(1, { method: 'POST', url: 'http://a.test/login', headers: [['Content-Type', 'application/json']], body: '{"a":1}' })
    expect(r.changes.map(c => [c.name, c.value])).toEqual(expect.arrayContaining([['id', '7'], ['later', '201']]))
  })
  it('says what went wrong', async () => {
    expect((await run('nope()')).error).toMatch(/nope is not defined/); expect((await run('const = 1')).error).toMatch(/SyntaxError/); expect((await run("require('crypto-js')")).error).toMatch(/isn’t available/)
    expect((await run('pm.execution.skipRequest()')).skipped).toBe(true); expect((await run('pm.sendRequest("x", () => { throw new Error("late") })', {}, () => response)).error).toMatch(/late/)
  })
})

describe('Postman’s files', () => {
  const doc = {
    info: { name: 'Shop', description: { content: 'All of it' }, schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}', type: 'string' }] }, variable: [{ key: 'base', value: 'https://a.test' }], event: [{ listen: 'test', script: { exec: ['pm.test("ok", () => {})', '// 2'] } }],
    item: [
      { name: 'Orders', item: [{ name: 'Read', request: { method: 'GET', url: { raw: '{{base}}/orders/:id?full=1', query: [{ key: 'full', value: '1' }, { key: 'page', value: '2', disabled: true, description: 'Which page' }], variable: [{ key: 'id', value: '7' }] }, header: [{ key: 'X-A', value: '1', disabled: true }] }, response: [{ name: 'Found', code: 200, header: [{ key: 'Content-Type', value: 'application/json' }], body: '{}' }] }] },
      { name: 'Sign in', protocolProfileBehavior: { followRedirects: false }, request: { method: 'POST', auth: { type: 'noauth' }, url: '{{base}}/login', body: { mode: 'raw', raw: '{"a":1}', options: { raw: { language: 'json' } } } } },
      { name: 'Photo', request: { method: 'POST', url: '{{base}}/p', auth: { type: 'hawk' }, body: { mode: 'formdata', formdata: [{ key: 'f', type: 'file', src: '/x.png' }] } } },
    ],
  }
  it('reads a collection, and says what it can’t take over', () => {
    expect(isPostman(doc)).toBe(true)
    const { folder, left } = fromPostman(doc)
    expect(folder).toMatchObject({ title: 'Shop', about: 'All of it', auth: { kind: 'bearer', secret: '{{token}}' }, vars: [{ name: 'base', value: 'https://a.test' }], post: 'pm.test("ok", () => {})\n// 2', folders: [{ title: 'Orders' }] })
    expect(folder.folders[0].requests[0]).toMatchObject({ url: '{{base}}/orders/:id?full=1', params: [pair('full', '1'), { ...pair('page', '2', false), note: 'Which page' }], paths: [pair('id', '7')], auth: { kind: 'inherit' }, examples: [{ name: 'Found', status: 200, body: '{}' }] })
    expect(folder.requests[0]).toMatchObject({ auth: { kind: 'none' }, bodyKind: 'json', settings: { follow: false } })
    expect(left).toEqual(['hawk sign-ins', 'files to send (choose them again)'])
  })
  it('writes one that reads back the same', () => {
    const { folder } = fromPostman(doc), again = fromPostman(JSON.parse(JSON.stringify(toPostman(folder))))
    expect(again.folder).toEqual(folder)
    const oauth = { ...folder, folders: [], requests: [{ ...folder.requests[0], auth: { kind: 'oauth2' as const, user: 'id', secret: '{{s}}', more: { grant: 'password', tokenUrl: 'https://a.test/t', authUrl: '', scope: 'x', username: 'u', password: '{{p}}', as: 'basic' } } }] }
    expect(fromPostman(toPostman(oauth)).folder.requests[0].auth).toEqual(oauth.requests[0].auth)
  })
  it('keeps folders and requests in the order they are in', () => {
    const item = [{ name: 'Sign in', request: { url: 'a' } }, { name: 'Orders', item: [] }, { name: 'Sign out', request: { url: 'b' } }]
    expect(toPostman(fromPostman({ info: { name: 'X' }, item }).folder).item.map((i: any) => i.name)).toEqual(['Sign in', 'Orders', 'Sign out'])
  })
  it('reads and writes environments, without their secrets', () => {
    const e = fromPostmanEnvironment({ name: 'Local', values: [{ key: 'a', value: '1', enabled: true }, { key: 'b', value: '2', type: 'secret' }, { key: 'c', value: '3', enabled: false }] })
    expect(e.vars).toEqual([{ name: 'a', value: '1' }, { name: 'b', value: '2', secret: true }]); expect(isEnvironment(toPostmanEnvironment(e))).toBe(true)
    expect(JSON.stringify(toPostmanEnvironment(e))).not.toContain('"2"')
  })
})

describe('the request as code', () => {
  const file = { id: '1', name: 'a.png', size: 3, type: 'image/png' }
  it('is written in every language, with the values in it', () => {
    for (const r of [{ bodyKind: 'json' as const, body: '{"a":"it\'s"}' }, { bodyKind: 'multipart' as const, form: [pair('n', 'v'), { ...pair('f', ''), file }] }, { bodyKind: 'file' as const, file }, {}])
      for (const l of LANGUAGES) { const code = toCode(l.value, { ...blankRequest(), method: 'POST', url: 'http://{{h}}/x', ...r }, [{ name: 'h', value: 'a.test' }], { kind: 'bearer', user: '', secret: 'tok' }); expect(code, l.value).toContain(l.value === 'http' ? '/x' : 'http://a.test/x'); expect(code, l.value).toContain('Bearer tok'); expect(code).not.toContain('undefined') }
  })
  it('writes and reads cURL with a form and digest', () => {
    const r = { ...blankRequest(), method: 'POST' as const, url: 'http://a.test/x', bodyKind: 'multipart' as const, form: [pair('n', 'v'), { ...pair('f', ''), file }], auth: { kind: 'digest' as const, user: 'me', secret: 'pw' } }
    expect(toCurl(r)).toContain("-F 'f=@a.png'")
    expect(fromCurl(toCurl(r))).toMatchObject({ bodyKind: 'multipart', form: [pair('n', 'v'), pair('f', '')], auth: { kind: 'digest', user: 'me', secret: 'pw' } })
  })
})

describe('a run’s data', () => {
  it('is read from CSV and JSON', async () => {
    const { readRows } = await import('@devflow/core/api/data')
    expect(readRows('\uFEFFname,note\r\nAda,"a, ""b""\nc"\r\nLin,\r\n')).toEqual([{ name: 'Ada', note: 'a, "b"\nc' }, { name: 'Lin', note: '' }])
    expect(readRows('[{"a":1,"b":{"c":2}}]')).toEqual([{ a: '1', b: '{"c":2}' }])
    expect(() => readRows('a,b')).toThrow(/no rows/); expect(() => readRows('{"a":1}')).toThrow(/list/)
  })
})
