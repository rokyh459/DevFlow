import { Wire, dial, dialTls } from './wire.js'

/**
 * A Redis client (Valkey, KeyDB and Dragonfly speak the same): RESP2, sent as a pipeline. Replies become plain values:
 * text, a number, null, an array, or { error } so that one failed command doesn't hide the answers of the others.
 */

/** One whole reply at the start of `buffer`, or null while part of it is missing. */
export function parseReply(buffer) {
  let at = 0
  const missing = Symbol('missing')
  const read = () => {
    const end = buffer.indexOf('\r\n', at)
    if (end < 0) return missing
    const kind = buffer[at], text = buffer.toString('utf8', at + 1, end)
    at = end + 2
    if (kind === 0x2b) return text
    if (kind === 0x2d) return { error: text }
    if (kind === 0x3a) return Number(text)
    const length = Number(text)
    if (kind === 0x24) {
      if (length < 0) return null
      if (buffer.length < at + length + 2) return missing
      const value = buffer.toString('utf8', at, at + length)
      at += length + 2
      return value
    }
    if (kind === 0x2a) {
      if (length < 0) return null
      const items = []
      for (let i = 0; i < length; i++) { const v = read(); if (v === missing) return missing; items.push(v) }
      return items
    }
    throw new Error('This server does not speak the Redis protocol.')
  }
  if (!buffer.length) return null
  const message = read()
  return message === missing ? null : { message, used: at }
}

export function encodeCommand(args) {
  const parts = [Buffer.from(`*${args.length}\r\n`)]
  for (const a of args) { const b = Buffer.from(String(a), 'utf8'); parts.push(Buffer.from(`$${b.length}\r\n`), b, Buffer.from('\r\n')) }
  return Buffer.concat(parts)
}

export async function connect({ host, port, user, password, database, tls }) {
  const wire = new Wire(tls ? await dialTls(host, port, tls) : await dial(host, port))
  const all = async commands => {
    wire.write(Buffer.concat(commands.map(encodeCommand)))
    const replies = []
    for (let i = 0; i < commands.length; i++) replies.push(await wire.take(parseReply))
    return replies
  }
  const one = async (...args) => { const [r] = await all([args]); if (r?.error) throw new Error(r.error); return r }
  try {
    if (password) await one('AUTH', ...(user && user !== 'default' ? [user] : []), password)
    const info = String(await one('INFO', 'server').catch(e => { if (/NOAUTH/.test(e.message)) throw new Error('This server needs a password.'); throw e }))
    if (Number(database)) await one('SELECT', Number(database))
    const field = name => new RegExp(`^${name}:(.*)$`, 'm').exec(info)?.[1].trim()
    return { version: field('valkey_version') ? `Valkey ${field('valkey_version')}` : field('dragonfly_version') ?? field('redis_version') ?? '', all, one, get closed() { return wire.closed }, close: () => wire.close() }
  } catch (error) { wire.close(); throw error }
}

/* ── What the Caches page asks for ── */

const pairs = list => { const out = []; for (let i = 0; i < list.length; i += 2) out.push([list[i], list[i + 1]]); return out }
const fail = r => { if (r?.error) throw new Error(r.error); return r }
/** These hold the connection open and never answer, so they'd block everything after them. */
const ENDLESS = new Set(['SUBSCRIBE', 'PSUBSCRIBE', 'SSUBSCRIBE', 'MONITOR', 'SYNC', 'PSYNC', 'HELLO', 'RESET', 'QUIT', 'SELECT', 'CLIENT|REPLY'])
const PAGE = 200

export const redisOps = {
  async 'redis.info'(conn) {
    const [info, databases, slow] = await conn.all([['INFO', 'everything'], ['CONFIG', 'GET', 'databases'], ['SLOWLOG', 'GET', '20']])
    const sections = {}
    let name = 'Server'
    for (const line of String(fail(info)).split(/\r?\n/)) {
      if (line.startsWith('# ')) { name = line.slice(2); continue }
      const i = line.indexOf(':')
      if (i > 0) (sections[name] ??= {})[line.slice(0, i)] = line.slice(i + 1)
    }
    const keys = Object.fromEntries(Object.entries(sections.Keyspace ?? {}).map(([k, v]) => [k.slice(2), Number(/keys=(\d+)/.exec(v)?.[1] ?? 0)]))
    return { sections, keys, databases: Number(databases?.[1]) || 16, slow: Array.isArray(slow) ? slow.map(([id, at, us, args]) => ({ id, at, us, command: (args ?? []).join(' ').slice(0, 300) })) : [] }
  },

  /** Keys that match, a page at a time. SCAN gives a few and a cursor, so it is asked until there is a page of them. */
  async 'redis.scan'(conn, { cursor = '0', match, type, limit = PAGE }) {
    const found = new Set()
    const started = Date.now()
    do {
      const [next, batch] = await conn.one('SCAN', cursor, ...(match ? ['MATCH', match] : []), 'COUNT', 1000, ...(type ? ['TYPE', type] : []))
      cursor = next
      for (const k of batch) found.add(k)
    } while (cursor !== '0' && found.size < limit && Date.now() - started < 5000)
    const names = [...found]
    const facts = names.length ? await conn.all(names.flatMap(k => [['TYPE', k], ['PTTL', k]])) : []
    return { cursor, keys: names.map((key, i) => ({ key, type: String(facts[i * 2]), ttl: Number(facts[i * 2 + 1]) })).filter(k => k.type !== 'none') }
  },

  async 'redis.value'(conn, { key, cursor = '0', offset = 0 }) {
    const [type, ttl, memory, encoding] = await conn.all([['TYPE', key], ['PTTL', key], ['MEMORY', 'USAGE', key], ['OBJECT', 'ENCODING', key]])
    const base = { type, ttl, memory: typeof memory === 'number' ? memory : null, encoding: typeof encoding === 'string' ? encoding : null }
    if (type === 'none') return { ...base, length: 0, items: [], next: null }
    if (type === 'string') {
      const length = await conn.one('STRLEN', key)
      return { ...base, length, text: length > 1_000_000 ? await conn.one('GETRANGE', key, 0, 999_999) : await conn.one('GET', key), cut: length > 1_000_000 }
    }
    if (type === 'list') {
      const [length, items] = await conn.all([['LLEN', key], ['LRANGE', key, offset, offset + PAGE - 1]])
      return { ...base, length, items: fail(items).map((v, i) => [String(offset + i), v]), next: offset + PAGE < length ? { offset: offset + PAGE } : null }
    }
    if (type === 'hash' || type === 'set') {
      const [length, scan] = await conn.all(type === 'hash' ? [['HLEN', key], ['HSCAN', key, cursor, 'COUNT', PAGE]] : [['SCARD', key], ['SSCAN', key, cursor, 'COUNT', PAGE]])
      const [next, items] = fail(scan)
      return { ...base, length, items: type === 'hash' ? pairs(items) : items.map(v => [v, v]), next: next === '0' ? null : { cursor: next } }
    }
    if (type === 'zset') {
      const [length, items] = await conn.all([['ZCARD', key], ['ZRANGE', key, offset, offset + PAGE - 1, 'WITHSCORES']])
      return { ...base, length, items: pairs(fail(items)), next: offset + PAGE < length ? { offset: offset + PAGE } : null }
    }
    if (type === 'stream') {
      const [length, items] = await conn.all([['XLEN', key], ['XREVRANGE', key, '+', '-', 'COUNT', PAGE]])
      return { ...base, length, items: fail(items).map(([id, fields]) => [id, JSON.stringify(Object.fromEntries(pairs(fields)))]), next: null }
    }
    return { ...base, length: null, items: [], next: null }
  },

  /** Commands as lists of arguments: a change made on the page, or what is typed in the console. */
  async 'redis.commands'(conn, { commands, server }) {
    if (!Array.isArray(commands) || !commands.length || commands.some(c => !Array.isArray(c) || !c.length)) throw new Error('Write a command first.')
    for (const c of commands) if (ENDLESS.has(String(c[0]).toUpperCase())) throw new Error(`${String(c[0]).toUpperCase()} can't run here: it changes or holds the connection the page uses.`)
    if (server.readOnly) {
      for (const c of commands) {
        const [about] = await conn.one('COMMAND', 'INFO', c[0])
        const flags = about?.[2]?.map(String) ?? []
        if (flags.some(f => /write|admin|noscript/.test(f)) || !flags.length) throw new Error(`This connection is read-only, and ${String(c[0]).toUpperCase()} can change the server.`)
      }
    }
    return { replies: await conn.all(commands) }
  },
}
