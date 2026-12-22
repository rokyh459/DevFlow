import crypto from 'node:crypto'

/**
 * An S3 client for MinIO, RustFS, Amazon S3, Cloudflare R2 and others that speak the same: requests signed with
 * Signature Version 4 over fetch, answers read from their XML. A server's `user` is the access key, `password` the
 * secret key and `database` the region.
 */

const sha = data => crypto.createHash('sha256').update(data).digest('hex')
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest()
/** RFC 3986, as the signature wants it: encodeURIComponent leaves !'()* alone. */
const enc = s => encodeURIComponent(s).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
const encPath = key => String(key).split('/').map(enc).join('/')

const regionOf = s => s.database || 'us-east-1'
export function endpointOf(s) {
  const secure = !!s.tls
  return `${secure ? 'https' : 'http'}://${s.host}${s.port && s.port !== (secure ? 443 : 80) ? `:${s.port}` : ''}`
}
/** Where a bucket and key are: in the path everywhere but on Amazon, which wants the bucket in the host name. */
function place(s, bucket, key) {
  const base = new URL(endpointOf(s))
  const virtual = bucket && /\.amazonaws\.com$/i.test(s.host) && !bucket.includes('.')
  return { host: virtual ? `${bucket}.${base.host}` : base.host, protocol: base.protocol, path: `/${[...(bucket && !virtual ? [enc(bucket)] : []), ...(key ? [encPath(key)] : [])].join('/')}` }
}
const queryOf = q => Object.entries(q).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [enc(k), enc(String(v))]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join('&')
const stamp = date => date.toISOString().replace(/[-:]|\.\d{3}/g, '')

function signature(s, { method, path, query, headers, signed, payload, at }) {
  const day = at.slice(0, 8), scope = `${day}/${regionOf(s)}/s3/aws4_request`
  const canonical = [method, path, query, ...signed.map(h => `${h}:${String(headers[h]).trim().replace(/\s+/g, ' ')}`), '', signed.join(';'), payload].join('\n')
  const key = ['aws4_request'].reduce(hmac, hmac(hmac(hmac(`AWS4${s.password ?? ''}`, day), regionOf(s)), 's3'))
  return hmac(key, ['AWS4-HMAC-SHA256', at, scope, sha(canonical)].join('\n')).toString('hex')
}

/** A link that works without the keys until it expires. */
export function presign(s, { bucket, key, method = 'GET', expires = 3600, name, now = new Date() }) {
  const { host, protocol, path } = place(s, bucket, key)
  const at = stamp(now)
  const query = queryOf({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `${s.user}/${at.slice(0, 8)}/${regionOf(s)}/s3/aws4_request`, 'X-Amz-Date': at,
    'X-Amz-Expires': Math.min(604_800, Math.max(1, Math.round(expires))), 'X-Amz-SignedHeaders': 'host',
    ...(name ? { 'response-content-disposition': `attachment; filename*=UTF-8''${enc(name)}` } : {}),
  })
  return `${protocol}//${host}${path}?${query}&X-Amz-Signature=${signature(s, { method, path, query, headers: { host }, signed: ['host'], payload: 'UNSIGNED-PAYLOAD', at })}`
}

const ENTITIES = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }
const plain = s => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : ENTITIES[name] ?? all))
const blocks = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))].map(m => m[1])
const text = (xml, tag) => { const b = blocks(xml, tag)[0]; return b === undefined ? null : plain(b) }
const xmlText = s => String(s).replace(/[<>&'"]/g, c => `&${Object.keys(ENTITIES).find(k => ENTITIES[k] === c)};`)

async function call(s, method, { bucket, key, query = {}, headers = {}, body, ms = 60_000 } = {}) {
  const { host, protocol, path } = place(s, bucket, key)
  const at = stamp(new Date()), payload = sha(body ?? '')
  const all = { ...Object.fromEntries(Object.entries(headers).filter(([, v]) => v).map(([k, v]) => [k.toLowerCase(), v])), host, 'x-amz-content-sha256': payload, 'x-amz-date': at }
  const signed = Object.keys(all).sort(), q = queryOf(query)
  if (s.user) all.authorization = `AWS4-HMAC-SHA256 Credential=${s.user}/${at.slice(0, 8)}/${regionOf(s)}/s3/aws4_request, SignedHeaders=${signed.join(';')}, Signature=${signature(s, { method, path, query: q, headers: all, signed, payload, at })}`
  delete all.host
  let answer
  try { answer = await fetch(`${protocol}//${host}${path}${q ? `?${q}` : ''}`, { method, headers: all, body, redirect: 'manual', signal: AbortSignal.timeout(ms) }) } catch (error) {
    const code = error.cause?.code
    throw new Error(code === 'ECONNREFUSED' ? `Nothing is listening on ${host}. Is the server running?` : code === 'ENOTFOUND' ? `The host ${host} could not be found.`
      : error.name === 'TimeoutError' ? `No answer from ${host} within ${ms / 1000} seconds.` : `Can't reach ${host}: ${error.cause?.message ?? error.message}`)
  }
  if (answer.ok) return answer
  const xml = await answer.text().catch(() => '')
  const code = text(xml, 'Code') ?? ({ 301: 'PermanentRedirect', 403: 'AccessDenied', 404: 'NotFound' }[answer.status] ?? String(answer.status))
  const said = { InvalidAccessKeyId: 'The access key is not known to this server.', SignatureDoesNotMatch: 'The secret key is wrong.', PermanentRedirect: `This bucket is in another region${text(xml, 'Region') ? ` (${text(xml, 'Region')})` : ''}. Set the region in the connection.` }[code]
  throw Object.assign(new Error(said ?? text(xml, 'Message') ?? `The server answered ${answer.status} (${code}).`), { code, status: answer.status })
}

const xmlBody = body => ({ body, headers: { 'content-type': 'application/xml', 'content-md5': crypto.createHash('md5').update(body).digest('base64') } })
const PREVIEW = 5_000_000
const PREVIEW_MOST = 50 * 1024 * 1024 // when the page asks for it
const COPY_MAX = 5 * 1024 ** 3

async function* listAll(server, bucket, prefix) {
  let token
  do {
    const xml = await (await call(server, 'GET', { bucket, query: { 'list-type': 2, prefix, 'encoding-type': 'url', 'continuation-token': token } })).text()
    yield blocks(xml, 'Contents').map(c => ({ key: decode(text(c, 'Key')), size: Number(text(c, 'Size')) }))
    token = text(xml, 'IsTruncated') === 'true' ? text(xml, 'NextContinuationToken') : null
  } while (token)
}
const decode = s => decodeURIComponent((s ?? '').replace(/\+/g, ' '))

async function removeKeys(server, bucket, keys) {
  let deleted = 0
  for (let i = 0; i < keys.length; i += 1000) {
    const part = keys.slice(i, i + 1000)
    const xml = await (await call(server, 'POST', { bucket, query: { delete: '' }, ...xmlBody(`<Delete><Quiet>true</Quiet>${part.map(k => `<Object><Key>${xmlText(k)}</Key></Object>`).join('')}</Delete>`) })).text()
    const errors = blocks(xml, 'Error')
    if (errors.length) throw new Error(`${errors.length} of ${keys.length} could not be deleted. ${text(errors[0], 'Key')}: ${text(errors[0], 'Message')}`)
    deleted += part.length
  }
  return deleted
}
const MAGIC = [['89504e47', 'image/png'], ['ffd8ff', 'image/jpeg'], ['47494638', 'image/gif'], ['25504446', 'application/pdf'], ['504b0304', 'application/zip'], ['1f8b', 'application/gzip'], ['494433', 'audio/mpeg'], ['1a45dfa3', 'video/webm'], ['53514c69746520666f726d6174', 'application/vnd.sqlite3']]
export function sniff(bytes) {
  const hex = bytes.toString('hex'), at = (from, to) => bytes.toString('latin1', from, to)
  if (at(0, 4) === 'RIFF' && at(8, 12) === 'WEBP') return 'image/webp'
  if (at(4, 8) === 'ftyp') return at(8, 12) === 'avif' ? 'image/avif' : /^hei/.test(at(8, 12)) ? 'image/heic' : 'video/mp4'
  return MAGIC.find(([m]) => hex.startsWith(m))?.[1]
}
const copy = (server, bucket, from, to) => call(server, 'PUT', { bucket, key: to, headers: { 'x-amz-copy-source': `/${enc(bucket)}/${encPath(from)}` }, ms: 300_000 })

export const s3Ops = {
  async test({ server }) {
    const answer = await call(server, server.bucket ? 'HEAD' : 'GET', { bucket: server.bucket || undefined, ms: 10_000 })
    return { version: (answer.headers.get('server') ?? '').replace(/^AmazonS3$/, 'Amazon S3') }
  },
  async 's3.buckets'({ server }) {
    if (server.bucket) return { buckets: [{ name: server.bucket, createdAt: null }] }
    const xml = await (await call(server, 'GET')).text()
    return { buckets: blocks(xml, 'Bucket').map(b => ({ name: text(b, 'Name'), createdAt: text(b, 'CreationDate') })) }
  },
  async 's3.createBucket'({ server, bucket }) {
    const region = regionOf(server)
    await call(server, 'PUT', { bucket, ...(region === 'us-east-1' ? {} : xmlBody(`<CreateBucketConfiguration><LocationConstraint>${xmlText(region)}</LocationConstraint></CreateBucketConfiguration>`)) })
    return { bucket }
  },
  /** S3 deletes only empty buckets. `empty` deletes what is in it first. */
  async 's3.deleteBucket'({ server, bucket, empty }) {
    if (empty) for await (const page of listAll(server, bucket)) await removeKeys(server, bucket, page.map(o => o.key))
    await call(server, 'DELETE', { bucket })
    return { bucket }
  },
  async 's3.list'({ server, bucket, prefix = '', token, search }) {
    const xml = await (await call(server, 'GET', { bucket, query: { 'list-type': 2, prefix: prefix + (search ?? ''), delimiter: '/', 'max-keys': 500, 'encoding-type': 'url', 'continuation-token': token || undefined } })).text()
    return {
      folders: blocks(xml, 'CommonPrefixes').map(p => decode(text(p, 'Prefix'))),
      objects: blocks(xml, 'Contents').map(c => ({ key: decode(text(c, 'Key')), size: Number(text(c, 'Size')), modifiedAt: text(c, 'LastModified'), etag: (text(c, 'ETag') ?? '').replace(/"/g, ''), storage: text(c, 'StorageClass') })).filter(o => o.key !== prefix),
      next: text(xml, 'IsTruncated') === 'true' ? text(xml, 'NextContinuationToken') : null,
    }
  },
  /** How much is in a bucket or folder. Counting stops at 100,000 objects. */
  async 's3.usage'({ server, bucket, prefix }) {
    let objects = 0, size = 0
    for await (const page of listAll(server, bucket, prefix)) { for (const o of page) { objects++; size += o.size } if (objects >= 100_000) return { objects, size, more: true } }
    return { objects, size, more: false }
  },
  async 's3.head'({ server, bucket, key }) {
    const h = (await call(server, 'HEAD', { bucket, key })).headers
    return { type: h.get('content-type'), size: Number(h.get('content-length')), modifiedAt: h.get('last-modified'), etag: (h.get('etag') ?? '').replace(/"/g, ''), cache: h.get('cache-control'), encoding: h.get('content-encoding'), version: h.get('x-amz-version-id'), meta: Object.fromEntries([...h].filter(([k]) => k.startsWith('x-amz-meta-')).map(([k, v]) => [k.slice(11), v])) }
  },
  /** What files are whose names don't say: as they were uploaded, or else as their first bytes tell. */
  async 's3.types'({ server, bucket, keys }) {
    const list = keys.slice(0, 200), types = {}
    for (let i = 0; i < list.length; i += 8) await Promise.all(list.slice(i, i + 8).map(async key => {
      try {
        const answer = await call(server, 'GET', { bucket, key, headers: { range: 'bytes=0-63' }, ms: 15_000 })
        const said = answer.headers.get('content-type'), reader = answer.body?.getReader(), first = await reader?.read()
        await reader?.cancel() // a server that ignores the range sends the whole file
        types[key] = !said || /octet-stream/.test(said) ? sniff(Buffer.from(first?.value ?? [])) ?? said : said
      } catch { types[key] = null } // an empty file has no first bytes to ask for
    }))
    return { types }
  },
  /** An object's contents, to look at in the page. Big ones are opened with a link instead. */
  async 's3.read'({ server, bucket, key, max = PREVIEW, first }) {
    if (first) {
      // The beginning of a file of any size. A server that ignores the range sends all of it: only that much is read.
      const answer = await call(server, 'GET', { bucket, key, headers: { range: `bytes=0-${Math.min(first, PREVIEW) - 1}` } }), parts = []
      let size = 0
      for await (const part of answer.body) { parts.push(part); size += part.length; if (size >= first) break }
      return { type: answer.headers.get('content-type'), data: Buffer.concat(parts).subarray(0, first).toString('base64') }
    }
    const answer = await call(server, 'GET', { bucket, key })
    if (Number(answer.headers.get('content-length')) > Math.min(max, PREVIEW_MOST)) { await answer.body?.cancel(); throw new Error('Too big to show here. Download it instead.') }
    return { type: answer.headers.get('content-type'), data: Buffer.from(await answer.arrayBuffer()).toString('base64') }
  },
  's3.link': async ({ server, bucket, key, expires, download }) => ({ url: presign(server, { bucket, key, expires, name: download ? key.split('/').pop() : undefined }) }),
  async 's3.put'({ server, bucket, key, data = '', type }) {
    await call(server, 'PUT', { bucket, key, body: Buffer.from(data, 'base64'), headers: { 'content-type': type || 'application/octet-stream' }, ms: 120_000 })
    return { key }
  },
  /** A big file goes in parts, so a message never carries all of it and progress can be shown. */
  async 's3.uploadStart'({ server, bucket, key, type }) {
    return { upload: text(await (await call(server, 'POST', { bucket, key, query: { uploads: '' }, headers: { 'content-type': type || 'application/octet-stream' } })).text(), 'UploadId') }
  },
  async 's3.uploadPart'({ server, bucket, key, upload, part, data }) {
    const answer = await call(server, 'PUT', { bucket, key, query: { partNumber: part, uploadId: upload }, body: Buffer.from(data, 'base64'), ms: 120_000 })
    return { etag: answer.headers.get('etag') }
  },
  async 's3.uploadEnd'({ server, bucket, key, upload, etags }) {
    const body = `<CompleteMultipartUpload>${etags.map((e, i) => `<Part><PartNumber>${i + 1}</PartNumber><ETag>${xmlText(e)}</ETag></Part>`).join('')}</CompleteMultipartUpload>`
    const xml = await (await call(server, 'POST', { bucket, key, query: { uploadId: upload }, body, headers: { 'content-type': 'application/xml' }, ms: 120_000 })).text()
    // S3 can answer 200 and still say it failed.
    if (/<Error>/.test(xml)) throw new Error(text(xml, 'Message') ?? 'The upload could not be put together.')
    return { key }
  },
  async 's3.uploadStop'({ server, bucket, key, upload }) { await call(server, 'DELETE', { bucket, key, query: { uploadId: upload } }); return {} },
  /** Deletes objects, and everything under any name that ends in a slash. */
  async 's3.delete'({ server, bucket, keys }) {
    let deleted = await removeKeys(server, bucket, keys.filter(k => !k.endsWith('/')))
    for (const folder of keys.filter(k => k.endsWith('/'))) for await (const page of listAll(server, bucket, folder)) deleted += await removeKeys(server, bucket, page.map(o => o.key))
    return { deleted }
  },
  /** Copies an object or a folder; `move` deletes the original once every copy is there. */
  async 's3.copy'({ server, bucket, from, to, move }) {
    if (from === to || (from.endsWith('/') && to.startsWith(from))) throw new Error('Choose another name.')
    if (!from.endsWith('/')) { await copy(server, bucket, from, to); if (move) await removeKeys(server, bucket, [from]); return { copied: 1 } }
    const keys = []
    for await (const page of listAll(server, bucket, from)) { const big = page.find(o => o.size > COPY_MAX); if (big) throw new Error(`${big.key} is over 5 GB, which can't be copied in one request.`); keys.push(...page.map(o => o.key)) }
    for (let i = 0; i < keys.length; i += 8) await Promise.all(keys.slice(i, i + 8).map(k => copy(server, bucket, k, to + k.slice(from.length))))
    if (move) await removeKeys(server, bucket, keys)
    return { copied: keys.length }
  },
  /** Whether anyone may read the bucket's objects without the keys, as its policy says. */
  async 's3.access'({ server, bucket, open }) {
    if (open === undefined) {
      try {
        const { Statement = [] } = JSON.parse(await (await call(server, 'GET', { bucket, query: { policy: '' } })).text())
        const anyone = Statement.some(x => x.Effect === 'Allow' && (x.Principal === '*' || [x.Principal?.AWS].flat().includes('*')) && [x.Action].flat().some(a => ['s3:GetObject', 's3:*', '*'].includes(a)))
        return { open: anyone, custom: Statement.some(x => x.Sid !== 'DevFlowPublicRead') }
      } catch (error) { if (error.code === 'NoSuchBucketPolicy' || error.status === 404) return { open: false, custom: false }; throw error }
    }
    if (open) await call(server, 'PUT', { bucket, query: { policy: '' }, body: JSON.stringify({ Version: '2012-10-17', Statement: [{ Sid: 'DevFlowPublicRead', Effect: 'Allow', Principal: { AWS: ['*'] }, Action: ['s3:GetObject'], Resource: [`arn:aws:s3:::${bucket}/*`] }] }), headers: { 'content-type': 'application/json' } })
    else await call(server, 'DELETE', { bucket, query: { policy: '' } })
    return { open, custom: false }
  },
}
