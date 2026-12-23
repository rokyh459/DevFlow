import http from 'node:http'
import https from 'node:https'
import zlib from 'node:zlib'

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

function once(url, { method, headers, body, until }) {
  return new Promise((resolve, reject) => {
    const started = performance.now(), left = until - Date.now(), secure = url.protocol === 'https:'
    let answered = null, timer = null
    const req = (secure ? https : http).request(url, {
      method, headers, agent: false,
      // A server on this computer signs its own certificate, and nobody is in between.
      ...(secure && loopback(url.hostname) ? { rejectUnauthorized: false } : {}),
    }, res => {
      const first = performance.now() - started, chunks = []
      let size = 0, cut = null
      const flat = res.rawHeaders.reduce((all, v, i, raw) => (i % 2 ? all : [...all, [v, raw[i + 1]]]), [])
      const done = () => {
        clearTimeout(timer)
        resolve({ status: res.statusCode, statusText: res.statusMessage, headers: flat, data: Buffer.concat(chunks), cut, first, ms: performance.now() - started })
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
    // What came until then is shown: a stream of events never ends by itself.
    timer = setTimeout(() => { if (answered) answered('time'); else req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })) }, Math.max(1, left))
    req.on('error', e => { clearTimeout(timer); reject(new Error(WHY[e.code]?.(url.host) ?? e.message)) })
    req.end(body)
  })
}

const utf8 = new TextDecoder('utf-8', { fatal: true })
export async function sendHttp({ method = 'GET', url, headers = [], body, timeout = 30_000 }) {
  let at
  try { at = new URL(url) } catch { throw new Error('This isn’t a full address. It starts with http:// or https://.') }
  if (!/^https?:$/.test(at.protocol)) throw new Error('Only http:// and https:// addresses can be called.')
  if (!METHODS.includes(method)) throw new Error(`${method} isn’t a method that can be used here.`)
  let list = headers.map(([k, v]) => [String(k), String(v)]), data = body == null || method === 'GET' || method === 'HEAD' ? undefined : Buffer.from(String(body), 'utf8')
  const has = name => list.some(([k]) => k.toLowerCase() === name)
  if (!has('user-agent')) list.push(['User-Agent', 'DevFlow'])
  if (!has('accept')) list.push(['Accept', '*/*'])
  if (!has('accept-encoding')) list.push(['Accept-Encoding', 'gzip, deflate, br'])
  const until = Date.now() + Math.min(Math.max(Number(timeout) || 30_000, 1000), 100_000), redirects = []
  for (;;) {
    // Its length is worked out here, or a wrong one would leave the server waiting.
    const out = {}
    for (const [k, v] of list) if (!/^(content-length|transfer-encoding)$/i.test(k)) { const was = Object.keys(out).find(o => o.toLowerCase() === k.toLowerCase()); if (was) out[was] = [out[was], v].flat(); else out[k] = v }
    if (data) out['Content-Length'] = data.length
    const r = await once(at, { method, headers: out, body: data, until })
    const to = [301, 302, 303, 307, 308].includes(r.status) && r.headers.find(([k]) => k.toLowerCase() === 'location')?.[1]
    if (to) {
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
    return { status: r.status, statusText: r.statusText, headers: r.headers, size: r.data.length, ms: Math.round(r.ms), first: Math.round(r.first), url: at.href, redirects, cut: r.cut, ...(text === null ? { base64: r.data.toString('base64') } : { text }) }
  }
}
