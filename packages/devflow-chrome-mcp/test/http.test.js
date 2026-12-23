import assert from 'node:assert/strict'
import http from 'node:http'
import { after, before, test } from 'node:test'
import zlib from 'node:zlib'
import { cookiesFor, takeCookies } from '../src/local/cookies.js'
import { sendHttp } from '../src/local/http.js'
import { aws, digest } from '../src/local/sign.js'

let one, two, a, b
const listen = handler => new Promise(ok => { const s = http.createServer(handler).listen(0, '127.0.0.1', () => ok(s)) })
before(async () => {
  two = await listen((q, r) => r.end(JSON.stringify(q.headers))); b = `http://127.0.0.1:${two.address().port}`
  one = await listen(async (q, r) => {
    let body = ''; for await (const c of q) body += c
    const at = new URL(q.url, 'http://x')
    if (at.pathname === '/echo') { r.setHeader('Set-Cookie', ['a=1', 'b=2']); r.statusCode = 201; return r.end(JSON.stringify({ method: q.method, query: at.search, headers: q.headers, body })) }
    if (at.pathname === '/login') { r.writeHead(302, { Location: '/echo', 'Set-Cookie': 'session=s1; Path=/; HttpOnly' }); return r.end() }
    if (at.pathname === '/digest' && !q.headers.authorization) { r.writeHead(401, { 'WWW-Authenticate': 'Digest realm="shop", nonce="n1", qop="auth", opaque="o"' }); return r.end() }
    if (at.pathname === '/digest') return r.end(q.headers.authorization)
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

test('files, bytes and a form with both go out as they are', async () => {
  const png = Buffer.from([0x89, 0, 0xff]).toString('base64')
  const form = json(await sendHttp({ method: 'POST', url: `${a}/echo`, headers: [['Content-Type', 'multipart/form-data']], parts: [{ name: 'a"b', value: 'é' }, { name: 'photo', file: 'x.txt', type: 'text/plain', data: Buffer.from('hello').toString('base64') }] }))
  const mark = /boundary=(.+)$/.exec(form.headers['content-type'])[1]
  assert.equal(form.body, `--${mark}\r\nContent-Disposition: form-data; name="a%22b"\r\n\r\né\r\n--${mark}\r\nContent-Disposition: form-data; name="photo"; filename="x.txt"\r\nContent-Type: text/plain\r\n\r\nhello\r\n--${mark}--\r\n`)
  assert.equal(json(await sendHttp({ method: 'PUT', url: `${a}/echo`, data: png })).headers['content-length'], '3')
})
test('a redirect can be looked at, and cookies are taken along', async () => {
  const stay = await sendHttp({ url: `${a}/login`, follow: false, cookies: [] })
  assert.equal(stay.status, 302); assert.equal(stay.cookies[0].value, 's1'); assert.equal(stay.cookies[0].httpOnly, true)
  const went = await sendHttp({ url: `${a}/login`, headers: [['Cookie', 'own=1']], cookies: [] })
  assert.equal(json(went).headers.cookie, 'own=1; session=s1'); assert.deepEqual(went.cookies.map(c => c.name).sort(), ['a', 'b', 'session'])
  assert.equal((await sendHttp({ url: `${a}/echo` })).cookies, undefined)
  assert.ok(went.timing.connect >= 0 && went.timing.first <= went.timing.end)
})
test('cookies go only where they belong', () => {
  const at = new URL('https://api.shop.test/v1/orders'), now = 1000
  const jar = takeCookies([], at, [['Set-Cookie', 'wide=1; Domain=shop.test; Path=/'], ['set-cookie', 'own=2; Secure'], ['Set-Cookie', 'bad=3; Domain=other.test'], ['Set-Cookie', 'all=4; Domain=test'], ['Set-Cookie', 'old=5; Max-Age=0'], ['Set-Cookie', 'soon=6; Max-Age=1; Path=/']], now)
  assert.deepEqual(jar.map(c => c.name), ['wide', 'own', 'soon'])
  assert.equal(cookiesFor(jar, at, now), 'own=2; wide=1; soon=6')
  assert.equal(cookiesFor(jar, new URL('http://www.shop.test/'), now), 'wide=1'); assert.equal(cookiesFor(jar, new URL('https://notshop.test/'), now), '')
  assert.equal(cookiesFor(jar, new URL('https://api.shop.test/v1x'), 5000), 'wide=1')
  assert.deepEqual(takeCookies(jar, at, [['Set-Cookie', 'own=; Expires=Thu, 01 Jan 1970 00:00:00 GMT']], now).map(c => c.name), ['wide', 'soon'])
})
test('digest and AWS sign-ins are worked out as the standards say', async () => {
  // The example of RFC 2617.
  const given = digest('Digest realm="testrealm@host.com", qop="auth,auth-int", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", opaque="5ccc069c403ebaf9f0171e9517f40e41"', { method: 'GET', url: new URL('http://www.nowhere.org/dir/index.html'), user: 'Mufasa', secret: 'Circle Of Life', cnonce: '0a4f113b' })
  assert.match(given, /response="6629fae49393a05397450978507c4ef1"/)
  assert.equal(digest('Basic realm="x"', { method: 'GET', url: new URL(a), user: '', secret: '' }), null)
  assert.match((await sendHttp({ url: `${a}/digest?x=1`, sign: { kind: 'digest', user: 'me', secret: 'pw' } })).text, /^Digest username="me", realm="shop".*uri="\/digest\?x=1"/)
  // get-vanilla-query-order-key-case of AWS's own test suite.
  const signed = aws({ method: 'GET', url: new URL('https://example.amazonaws.com/?Param2=value2&Param1=value1'), key: 'AKIDEXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY', region: 'us-east-1', service: 'service', now: new Date('2015-08-30T12:36:00Z') })
  assert.match(signed.Authorization, /Signature=b97d918cfa904a5beff61c982a1b6f458b799221646efd99d3219ec94cdf2500$/)
})
