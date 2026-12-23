import assert from 'node:assert/strict'
import http from 'node:http'
import { after, before, test } from 'node:test'
import zlib from 'node:zlib'
import { sendHttp } from '../src/local/http.js'

let one, two, a, b
const listen = handler => new Promise(ok => { const s = http.createServer(handler).listen(0, '127.0.0.1', () => ok(s)) })
before(async () => {
  two = await listen((q, r) => r.end(JSON.stringify(q.headers))); b = `http://127.0.0.1:${two.address().port}`
  one = await listen(async (q, r) => {
    let body = ''; for await (const c of q) body += c
    const at = new URL(q.url, 'http://x')
    if (at.pathname === '/echo') { r.setHeader('Set-Cookie', ['a=1', 'b=2']); r.statusCode = 201; return r.end(JSON.stringify({ method: q.method, query: at.search, headers: q.headers, body })) }
    if (at.pathname === '/zip') { r.setHeader('Content-Encoding', 'gzip'); return r.end(zlib.gzipSync('packed é')) }
    if (at.pathname === '/png') return r.end(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1]))
    if (at.pathname === '/see') { r.writeHead(303, { Location: '/echo' }); return r.end() }
    if (at.pathname === '/keep') { r.writeHead(307, { Location: '/echo' }); return r.end() }
    if (at.pathname === '/away') { r.writeHead(302, { Location: `${b}/` }); return r.end() }
    if (at.pathname === '/round') { r.writeHead(302, { Location: '/round' }); return r.end() }
    if (at.pathname === '/file') { r.writeHead(302, { Location: 'file:///etc/passwd' }); return r.end() }
    if (at.pathname === '/events') return r.write('data: one\n\n')
    if (at.pathname === '/big') return r.end('é'.repeat(3_000_000))
    /* /silent never answers */
  }); a = `http://127.0.0.1:${one.address().port}`
})
after(() => { for (const s of [one, two]) { s.closeAllConnections(); s.close() } })
const json = r => JSON.parse(r.text)

test('a request goes out as written, and the answer comes back whole', async () => {
  const r = await sendHttp({ method: 'POST', url: `${a}/echo?x=1`, headers: [['X-One', '1'], ['Origin', 'https://shop.test'], ['Content-Length', '999']], body: '{"é":1}' })
  assert.equal(r.status, 201); assert.deepEqual(r.headers.filter(([k]) => k === 'Set-Cookie').map(h => h[1]), ['a=1', 'b=2'])
  const got = json(r)
  assert.equal(got.method, 'POST'); assert.equal(got.query, '?x=1'); assert.equal(got.body, '{"é":1}'); assert.equal(got.headers.origin, 'https://shop.test'); assert.equal(got.headers['content-length'], '8')
})
test('packed, binary and too large answers', async () => {
  assert.equal((await sendHttp({ url: `${a}/zip` })).text, 'packed é')
  assert.equal((await sendHttp({ url: `${a}/png` })).base64, 'iVBORwAB')
  const big = await sendHttp({ url: `${a}/big` }); assert.equal(big.cut, 'size'); assert.equal(big.size, 5_000_000); assert.match(big.text, /^é+$/)
})
test('redirects are followed, without sign-ins for another site', async () => {
  const see = await sendHttp({ method: 'POST', url: `${a}/see`, body: 'x', headers: [['Content-Type', 'text/plain']] })
  assert.equal(json(see).method, 'GET'); assert.equal(json(see).body, ''); assert.equal(see.redirects.length, 1); assert.equal(see.url, `${a}/echo`)
  const keep = json(await sendHttp({ method: 'PUT', url: `${a}/keep`, body: 'x', headers: [['Authorization', 'Bearer t']] }))
  assert.equal(keep.method, 'PUT'); assert.equal(keep.body, 'x'); assert.equal(keep.headers.authorization, 'Bearer t')
  const away = json(await sendHttp({ url: `${a}/away`, headers: [['Authorization', 'Bearer t'], ['X-Api-Key', 'k'], ['X-Other', 'o']] }))
  assert.equal(away.authorization, undefined); assert.equal(away['x-api-key'], undefined); assert.equal(away['x-other'], 'o')
  await assert.rejects(sendHttp({ url: `${a}/round` }), /more than 10/); await assert.rejects(sendHttp({ url: `${a}/file` }), /can’t be called/)
})
test('what takes too long is shown as far as it came, or says so', async () => {
  const [events] = await Promise.all([sendHttp({ url: `${a}/events`, timeout: 1000 }), assert.rejects(sendHttp({ url: `${a}/silent`, timeout: 1000 }), /didn’t answer in time/)])
  assert.equal(events.cut, 'time'); assert.equal(events.text, 'data: one\n\n')
})
test('what can’t be called is refused in plain words', async () => {
  for (const [url, why] of [['shop', /full address/], ['file:///etc/passwd', /Only http/], ['http://127.0.0.1:1', /Nothing answers/]]) await assert.rejects(sendHttp({ url }), why)
  await assert.rejects(sendHttp({ url: a, method: 'CONNECT' }), /method/)
})
