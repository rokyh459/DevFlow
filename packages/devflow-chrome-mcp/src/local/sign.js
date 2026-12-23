import crypto from 'node:crypto'

/** Sign-ins that need the finished request: digest answers what the server asks, AWS signs every byte. */
const hash = (algorithm, text) => crypto.createHash(algorithm).update(text).digest('hex')

/** The Authorization header for a server that asked for digest, or null when it didn't. */
export function digest(challenge, { method, url, user, secret, cnonce = crypto.randomBytes(8).toString('hex') }) {
  const at = /(?:^|,\s*)digest\s+/i.exec(challenge ?? '')
  if (!at) return null
  const ask = {}
  for (const [, k, quoted, plain] of challenge.slice(at.index + at[0].length).matchAll(/([\w-]+)=(?:"((?:[^"\\]|\\.)*)"|([^\s,]+))/g)) ask[k.toLowerCase()] ??= quoted ?? plain
  const name = (ask.algorithm ?? 'MD5').toUpperCase(), algorithm = { MD5: 'md5', 'SHA-256': 'sha256', 'SHA-512-256': 'sha512-256' }[name.replace(/-SESS$/, '')]
  if (!algorithm || ask.nonce === undefined) return null
  const h = text => hash(algorithm, text), uri = url.pathname + url.search, qop = ask.qop?.split(',').map(q => q.trim()).includes('auth') ? 'auth' : null, nc = '00000001'
  let one = h(`${user}:${ask.realm ?? ''}:${secret}`)
  if (name.endsWith('-SESS')) one = h(`${one}:${ask.nonce}:${cnonce}`)
  const two = h(`${method}:${uri}`), response = qop ? h(`${one}:${ask.nonce}:${nc}:${cnonce}:${qop}:${two}`) : h(`${one}:${ask.nonce}:${two}`)
  const q = v => `"${String(v).replace(/["\\]/g, '\\$&')}"`
  return `Digest username=${q(user)}, realm=${q(ask.realm ?? '')}, nonce=${q(ask.nonce)}, uri=${q(uri)}, response="${response}"${ask.algorithm ? `, algorithm=${ask.algorithm}` : ''}${ask.opaque !== undefined ? `, opaque=${q(ask.opaque)}` : ''}${qop ? `, qop=${qop}, nc=${nc}, cnonce="${cnonce}"` : ''}`
}

/** The headers AWS wants on a request (Signature Version 4). */
export function aws({ method, url, body, key, secret, session, region, service, now = new Date() }) {
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, ''), day = stamp.slice(0, 8), sum = hash('sha256', body ?? '')
  const enc = t => encodeURIComponent(t).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  const plain = t => { try { return decodeURIComponent(t) } catch { return t } }
  const signed = { host: url.host, 'x-amz-date': stamp, ...(service === 's3' ? { 'x-amz-content-sha256': sum } : {}), ...(session ? { 'x-amz-security-token': session } : {}) }
  const names = Object.keys(signed).sort(), scope = `${day}/${region}/${service}/aws4_request`
  // Every service but S3 wants the path encoded once more.
  const path = url.pathname.split('/').map(p => (service === 's3' ? enc(plain(p)) : enc(enc(plain(p))))).join('/')
  const query = url.search.slice(1).split('&').filter(Boolean).map(p => { const at = p.indexOf('='); return [enc(plain(at < 0 ? p : p.slice(0, at))), enc(plain(at < 0 ? '' : p.slice(at + 1)))] }).sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0)).map(p => p.join('=')).join('&')
  const canonical = [method, path, query, ...names.map(n => `${n}:${signed[n]}`), '', names.join(';'), sum].join('\n')
  const mac = (k, t) => crypto.createHmac('sha256', k).update(t).digest()
  const signature = crypto.createHmac('sha256', mac(mac(mac(mac(`AWS4${secret}`, day), region), service), 'aws4_request')).update(['AWS4-HMAC-SHA256', stamp, scope, hash('sha256', canonical)].join('\n')).digest('hex')
  const { host: _, ...headers } = signed
  return { ...headers, Authorization: `AWS4-HMAC-SHA256 Credential=${key}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` }
}
