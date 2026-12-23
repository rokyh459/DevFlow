import crypto from 'node:crypto'
import http from 'node:http'
import https from 'node:https'
import zlib from 'node:zlib'
import { cookiesFor, takeCookies } from './cookies.js'
import { aws, digest } from './sign.js'

/**
 * Sends one HTTP request for the API page and tells what came back. From here and not from the page, so the server's CORS
 * rules don't decide what can be seen, and every header goes out as it was written.
 */
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']
const MAX_BODY = 5_000_000, MAX_REDIRECTS = 10
const loopback = host => /^(localhost|.+\.localhost|127(\.\d+){3}|\[?::1\]?)$/i.test(host)
/** Not passed on to another site when a server sends the request there. */
const PRIVATE = /^(authorization|cookie|proxy-authorization)$|token|secret|api-?key/i
const WHY = {
  ECONNREFUSED: h => `Nothing answers at ${h}. Is the server running?`, ENOTFOUND: h => `There is no server called ${h}.`, EAI_AGAIN: h => `${h} can’t be looked up. Is this computer online?`,
  ECONNRESET: h => `${h} closed the connection without answering.`, ETIMEDOUT: h => `${h} didn’t answer in time.`, EHOSTUNREACH: h => `${h} can’t be reached from this computer.`,
  CERT_HAS_EXPIRED: h => `The certificate of ${h} has expired.`, DEPTH_ZERO_SELF_SIGNED_CERT: h => `${h} has a certificate it signed itself, so it can’t be trusted.`, SELF_SIGNED_CERT_IN_CHAIN: h => `${h} has a certificate that can’t be trusted.`,
}

function once(url, { method, headers, body, until, verify }) {
  return new Promise((resolve, reject) => {
    const started = performance.now(), left = until - Date.now(), secure = url.protocol === 'https:'
    let answered = null, timer = null
    const at = { dns: null, connect: null, tls: null }, took = () => Math.round((performance.now() - started) * 10) / 10
    const req = (secure ? https : http).request(url, {
      method, headers, agent: false,
      // A server on this computer signs its own certificate, and nobody is in between. For another, the person can say so.
      ...(secure && (loopback(url.hostname) || verify === false) ? { rejectUnauthorized: false } : {}),
    }, res => {
      const first = performance.now() - started, chunks = []
      let size = 0, cut = null
      const flat = res.rawHeaders.reduce((all, v, i, raw) => (i % 2 ? all : [...all, [v, raw[i + 1]]]), [])
      const done = () => {
        clearTimeout(timer)
        resolve({ status: res.statusCode, statusText: res.statusMessage, headers: flat, data: Buffer.concat(chunks), cut, first, ms: performance.now() - started, at })
      }
      answered = why => { cut = why; done(); req.destroy() }
      const coding = String(res.headers['content-encoding'] ?? '').trim().toLowerCase()
      const opened = method === 'HEAD' ? null : { gzip: () => zlib.createGunzip(), 'x-gzip': () => zlib.createGunzip(), deflate: () => zlib.createInflate(), br: () => zlib.createBrotliDecompress() }[coding]?.()
      const stream = opened ? res.pipe(opened) : res
      stream.on('data', c => {
        if (cut) return
        if (size + c.length > MAX_BODY) { chunks.push(c.subarray(0, MAX_BODY - size)); size = MAX_BODY; return answered('size') }
        chunks.push(c); size += c.length
      })
      stream.on('end', () => { if (!cut) done() })
      const broke = () => { if (!cut) { cut = 'broken'; done() } }
      stream.on('error', broke); res.on('error', broke); res.on('aborted', broke)
    })
    req.on('socket', s => { s.once('lookup', () => { at.dns = took() }); s.once('connect', () => { at.connect = took() }); s.once('secureConnect', () => { at.tls = took() }) })
    // What came until then is shown: a stream of events never ends by itself.
    timer = setTimeout(() => { if (answered) answered('time'); else req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })) }, Math.max(1, left))
    req.on('error', e => { clearTimeout(timer); reject(new Error(WHY[e.code]?.(url.host) ?? e.message)) })
    req.end(body)
  })
}

/** Fields and files as one body, as a form with files sends them. */
function multipart(parts) {
  const mark = `----DevFlow${crypto.randomBytes(12).toString('hex')}`, name = t => String(t).replace(/"/g, '%22').replace(/\r?\n/g, '%0D%0A'), out = []
  for (const p of parts) {
    const type = p.type || (p.file ? 'application/octet-stream' : '')
    out.push(Buffer.from(`--${mark}\r\nContent-Disposition: form-data; name="${name(p.name)}"${p.file ? `; filename="${name(p.file)}"` : ''}\r\n${type ? `Content-Type: ${String(type).replace(/[\r\n]/g, '')}\r\n` : ''}\r\n`), p.file ? Buffer.from(p.data ?? '', 'base64') : Buffer.from(String(p.value ?? '')), Buffer.from('\r\n'))
  }
  return { data: Buffer.concat([...out, Buffer.from(`--${mark}--\r\n`)]), type: `multipart/form-data; boundary=${mark}` }
}

const utf8 = new TextDecoder('utf-8', { fatal: true })
/**
 * `body` is text, `data` bytes in base64, `parts` a form with files. `follow: false` stops at a redirect, `verify: false` takes any
 * certificate. `cookies`: the jar to send from; it comes back with what the servers added. `sign`: digest or aws.
 */
export async function sendHttp({ method = 'GET', url, headers = [], body, data: bytes, parts, timeout = 30_000, follow = true, verify = true, cookies, sign }) {
  let at
  try { at = new URL(url) } catch { throw new Error('This isn’t a full address. It starts with http:// or https://.') }
  if (!/^https?:$/.test(at.protocol)) throw new Error('Only http:// and https:// addresses can be called.')
  if (!METHODS.includes(method)) throw new Error(`${method} isn’t a method that can be used here.`)
  let list = headers.map(([k, v]) => [String(k), String(v)]), data = method === 'GET' || method === 'HEAD' ? undefined : bytes != null ? Buffer.from(String(bytes), 'base64') : body != null ? Buffer.from(String(body), 'utf8') : undefined
  if (parts && method !== 'GET' && method !== 'HEAD') {
    const form = multipart(parts)
    data = form.data
    // Its boundary is only known here.
    list = [...list.filter(([k]) => k.toLowerCase() !== 'content-type'), ['Content-Type', form.type]]
  }
  const has = name => list.some(([k]) => k.toLowerCase() === name)
  if (!has('user-agent')) list.push(['User-Agent', 'DevFlow'])
  if (!has('accept')) list.push(['Accept', '*/*'])
  if (!has('accept-encoding')) list.push(['Accept-Encoding', 'gzip, deflate, br'])
  const until = Date.now() + Math.min(Math.max(Number(timeout) || 30_000, 1000), 600_000), redirects = [], home = at.origin
  let jar = cookies, asked = false
  for (;;) {
    // Its length is worked out here, or a wrong one would leave the server waiting.
    const out = {}
    for (const [k, v] of list) if (!/^(content-length|transfer-encoding)$/i.test(k)) { const was = Object.keys(out).find(o => o.toLowerCase() === k.toLowerCase()); if (was) out[was] = [out[was], v].flat(); else out[k] = v }
    if (data) out['Content-Length'] = data.length
    const own = jar && cookiesFor(jar, at)
    if (own) { const was = Object.keys(out).find(o => o.toLowerCase() === 'cookie'); out[was ?? 'Cookie'] = was ? `${[out[was]].flat().join('; ')}; ${own}` : own }
    // A sign-in is for the server it was meant for, not for one the request is sent on to.
    if (sign?.kind === 'aws' && at.origin === home) { for (const [k, v] of Object.entries(aws({ ...sign, method, url: at, body: data }))) { for (const o of Object.keys(out)) if (o.toLowerCase() === k.toLowerCase()) delete out[o]; out[k] = v } }
    if (asked) out.Authorization = asked
    const r = await once(at, { method, headers: out, body: data, until, verify })
    if (jar) jar = takeCookies(jar, at, r.headers)
    if (sign?.kind === 'digest' && r.status === 401 && !asked && at.origin === home) {
      asked = digest(r.headers.filter(([k]) => k.toLowerCase() === 'www-authenticate').map(h => h[1]).find(v => /digest/i.test(v)), { ...sign, method, url: at })
      if (asked) continue
    }
    asked = false
    const to = [301, 302, 303, 307, 308].includes(r.status) && r.headers.find(([k]) => k.toLowerCase() === 'location')?.[1]
    if (to && follow) {
      if (redirects.length >= MAX_REDIRECTS) throw new Error(`It was sent on more than ${MAX_REDIRECTS} times.`)
      const next = new URL(to, at)
      if (!/^https?:$/.test(next.protocol)) throw new Error(`It was sent on to ${next.protocol}, which can’t be called.`)
      redirects.push({ status: r.status, url: at.href })
      if (next.origin !== at.origin) list = list.filter(([k]) => !PRIVATE.test(k) && !/^host$/i.test(k))
      if (r.status === 303 || (method === 'POST' && r.status < 303)) { if (method !== 'HEAD') method = 'GET'; data = undefined; list = list.filter(([k]) => !/^content-/i.test(k)) }
      at = next
      continue
    }
    let text = null
    // Cut in the middle of a letter, the last few bytes don't count.
    for (let n = 0; text === null && n <= (r.cut ? 3 : 0); n++) try { text = utf8.decode(r.data.subarray(0, r.data.length - n)) } catch { /* not text */ }
    if (text?.includes('\0')) text = null
    return { status: r.status, statusText: r.statusText, headers: r.headers, size: r.data.length, ms: Math.round(r.ms), first: Math.round(r.first), url: at.href, redirects, cut: r.cut, timing: { dns: r.at.dns, connect: r.at.connect, tls: r.at.tls, first: Math.round(r.first * 10) / 10, end: Math.round(r.ms * 10) / 10 }, ...(jar ? { cookies: jar } : {}), ...(text === null ? { base64: r.data.toString('base64') } : { text }) }
  }
}
