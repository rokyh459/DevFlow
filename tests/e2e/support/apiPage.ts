import { createHash } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from './local'

/** The API page, with the real helper and a server that allows no other site to read it. */
let server: Server
export let at = ''
export let seen: { method: string; url: string; auth?: string; body: string; cookie?: string }[] = []
/** Starts the server and opens the API page before each test of a file. */
export function onApiPage() {
  test.beforeAll(async () => {
    server = createServer(async (q, r) => {
      let body = ''
      for await (const c of q) body += c
      seen.push({ method: q.method!, url: q.url!, auth: q.headers.authorization, body, cookie: q.headers.cookie })
      if (q.url === '/login') { r.setHeader('Set-Cookie', 'sid=c-1; Path=/'); r.setHeader('Content-Type', 'application/json'); return r.end(JSON.stringify({ token: 'hush-hush' })) }
      if (q.url === '/docs/openapi.json') { r.setHeader('Content-Type', 'application/json'); return r.end(JSON.stringify({ openapi: '3.0.0', info: { title: 'Shop API' }, servers: [{ url: '/v1' }], paths: { '/orders': { get: { summary: 'List orders' } } } })) }
      if (q.url === '/page') { r.setHeader('Content-Type', 'text/html'); return r.end('<h1>Welcome</h1><p>shop shop</p><script>document.body.innerHTML = "ran"</script>') }
      if (q.url === '/slow') await new Promise(ok => setTimeout(ok, 6000))
      r.setHeader('Content-Type', 'application/json')
      r.statusCode = q.headers.authorization === 'Bearer hush-hush' ? 201 : 401
      r.end(JSON.stringify(r.statusCode === 201 ? { order: { id: 7, lines: [{ sku: 'A-1', count: 2 }] } } : { error: 'Sign in first' }))
    })
    // Just enough of a WebSocket: short texts, said back.
    server.on('upgrade', (q, socket) => {
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash('sha1').update(`${q.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')}\r\n\r\n`)
      socket.on('error', () => {})
      socket.on('data', (d: Buffer) => { if ((d[0] & 15) !== 1) return socket.end(); const n = d[1] & 127, text = Buffer.from(`you said ${Buffer.from(d.subarray(6, 6 + n).map((b, i) => b ^ d[2 + (i % 4)]))}`); socket.write(Buffer.concat([Buffer.from([0x81, text.length]), text])) })
    })
    await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
    at = `127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  test.afterAll(() => { server.closeAllConnections(); server.close() })
  test.beforeEach(async ({ page }) => {
    seen = []
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Data' }).click()
    await page.getByRole('button', { name: 'API', exact: true }).click()
  })
}
