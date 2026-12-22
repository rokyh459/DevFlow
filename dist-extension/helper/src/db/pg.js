import crypto from 'node:crypto'
import { Wire, dial } from './wire.js'

/**
 * A PostgreSQL client, just enough for DevFlow's Databases page: protocol 3.0, sign-in with a plain, MD5 or
 * SCRAM-SHA-256 password (the default since PostgreSQL 14), then the simple query protocol, which runs several
 * statements and gives every value as text. TLS when the connection asks for it.
 */

const NUMBER_TYPES = new Set([20, 21, 23, 26, 700, 701, 790, 1700])
const DATE_TYPES = new Set([1082, 1083, 1114, 1184, 1186, 1266])
const JSON_TYPES = new Set([114, 3802])

/** One message: a type byte, then a length that counts itself. */
function parseMessage(buffer) {
  if (buffer.length < 5) return null
  const length = buffer.readUInt32BE(1)
  if (buffer.length < 1 + length) return null
  return { message: { type: String.fromCharCode(buffer[0]), body: buffer.subarray(5, 1 + length) }, used: 1 + length }
}

function message(type, ...parts) {
  const body = Buffer.concat(parts.map(p => (typeof p === 'string' ? Buffer.from(p, 'utf8') : p)))
  const head = Buffer.alloc(type ? 5 : 4)
  if (type) { head.write(type, 0, 'latin1'); head.writeUInt32BE(body.length + 4, 1) } else head.writeUInt32BE(body.length + 4, 0)
  return Buffer.concat([head, body])
}
const int32 = n => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b }

/** An ErrorResponse's fields: S severity, C code, M message, D detail, H hint, P position. */
function serverError(body) {
  const fields = {}
  let at = 0
  while (at < body.length && body[at] !== 0) {
    const key = String.fromCharCode(body[at])
    const end = body.indexOf(0, at + 1)
    fields[key] = body.subarray(at + 1, end).toString('utf8')
    at = end + 1
  }
  const error = new Error([fields.M, fields.D, fields.H && `Hint: ${fields.H}`].filter(Boolean).join(' '))
  error.code = fields.C
  error.position = fields.P ? Number(fields.P) : undefined
  return error
}

const hmac = (key, text) => crypto.createHmac('sha256', key).update(text).digest()

export class Postgres {
  static async connect({ host, port, user, password, database, tls }) {
    const conn = new Postgres(new Wire(await dial(host, port)))
    conn.at = { host, port, tls }
    try { if (tls) await conn.encrypt(); await conn.startup(user || 'postgres', password ?? '', database || user || 'postgres') } catch (error) { conn.close(); throw error }
    return conn
  }

  constructor(wire) { this.wire = wire; this.version = ''; this.params = {} }

  async encrypt() {
    this.wire.write(message(null, int32(80877103)))
    const answer = await this.wire.take(b => (b.length ? { message: b[0], used: 1 } : null))
    if (answer !== 0x53) throw new Error('This server does not offer encrypted connections. Turn TLS off to connect to it.')
    await this.wire.secure(this.at.host, this.at.tls)
  }

  /** Stops what is running on this connection, over a second one, as the protocol asks. */
  async cancel() {
    if (!this.secret) return
    const other = new Postgres(new Wire(await dial(this.at.host, this.at.port)))
    other.at = this.at
    try { if (this.at.tls) await other.encrypt(); other.wire.write(message(null, int32(80877102), this.secret)) } finally { setTimeout(() => other.wire.close(), 500).unref() }
  }

  next() { return this.wire.take(parseMessage) }

  async startup(user, password, database) {
    const pairs = { user, database, client_encoding: 'UTF8', application_name: 'DevFlow' }
    this.wire.write(message(null, int32(196608), ...Object.entries(pairs).map(([k, v]) => `${k}\0${v}\0`), '\0'))
    let scram = null
    for (;;) {
      const { type, body } = await this.next()
      if (type === 'E') throw serverError(body)
      if (type === 'S') { const [k, v] = body.toString('utf8').split('\0'); this.params[k] = v; if (k === 'server_version') this.version = v; continue }
      if (type === 'K') { this.secret = Buffer.from(body); continue }
      if (type === 'Z') return
      if (type !== 'R') continue
      const code = body.readUInt32BE(0)
      if (code === 0) continue
      if (code === 3) { this.wire.write(message('p', `${password}\0`)); continue }
      if (code === 5) {
        const inner = crypto.createHash('md5').update(password + user).digest('hex')
        const outer = crypto.createHash('md5').update(inner).update(body.subarray(4, 8)).digest('hex')
        this.wire.write(message('p', `md5${outer}\0`))
        continue
      }
      if (code === 10) {
        const mechanisms = body.subarray(4).toString('utf8').split('\0').filter(Boolean)
        if (!mechanisms.includes('SCRAM-SHA-256')) throw new Error(`This server signs in with ${mechanisms.join(', ')}, which DevFlow doesn't support.`)
        if (!password) throw new Error('This server needs a password.')
        const nonce = crypto.randomBytes(18).toString('base64')
        const first = `n=*,r=${nonce}`
        scram = { nonce, first }
        const data = Buffer.from(`n,,${first}`, 'utf8')
        this.wire.write(message('p', 'SCRAM-SHA-256\0', int32(data.length), data))
        continue
      }
      if (code === 11) {
        const server = body.subarray(4).toString('utf8')
        const f = Object.fromEntries(server.split(',').map(p => [p[0], p.slice(2)]))
        if (!f.r?.startsWith(scram.nonce)) throw new Error('The server answered the sign-in with the wrong nonce.')
        const salted = crypto.pbkdf2Sync(password.normalize('NFKC'), Buffer.from(f.s, 'base64'), Number(f.i), 32, 'sha256')
        const clientKey = hmac(salted, 'Client Key')
        const stored = crypto.createHash('sha256').update(clientKey).digest()
        const final = `c=biws,r=${f.r}`
        const said = `${scram.first},${server},${final}`
        const signature = hmac(stored, said)
        const proof = Buffer.from(clientKey.map((v, i) => v ^ signature[i]))
        scram.expect = hmac(hmac(salted, 'Server Key'), said).toString('base64')
        this.wire.write(message('p', `${final},p=${proof.toString('base64')}`))
        continue
      }
      if (code === 12) {
        const v = /v=([^,]+)/.exec(body.subarray(4).toString('utf8'))?.[1]
        if (v !== scram?.expect) throw new Error('The server could not prove it knows the password. DevFlow stopped signing in.')
        continue
      }
      throw new Error(`This server asks for a kind of sign-in (${code}) DevFlow doesn't support.`)
    }
  }

  /**
   * Runs one or more statements. Each result: { columns: [{ name, type }], rows: (string|null)[][], affected, command }.
   * Past `maxRows` a result's rows are counted but not kept (`truncated`).
   */
  async query(sql, { maxRows = 1000 } = {}) {
    this.wire.write(message('Q', `${sql}\0`))
    const results = []
    let current = null, failure = null
    for (;;) {
      const { type, body } = await this.next()
      if (type === 'T') {
        const count = body.readUInt16BE(0)
        const columns = []
        let at = 2
        for (let i = 0; i < count; i++) {
          const end = body.indexOf(0, at)
          const name = body.subarray(at, end).toString('utf8')
          at = end + 1
          const oid = body.readUInt32BE(at + 6)
          at += 18
          columns.push({ name, type: NUMBER_TYPES.has(oid) ? 'number' : DATE_TYPES.has(oid) ? 'date' : JSON_TYPES.has(oid) ? 'json' : oid === 16 ? 'bool' : oid === 17 ? 'binary' : 'text' })
        }
        current = { columns, rows: [], total: 0 }
      } else if (type === 'D') {
        current.total++
        if (current.rows.length >= maxRows) continue
        const count = body.readUInt16BE(0)
        const row = []
        let at = 2
        for (let i = 0; i < count; i++) {
          const length = body.readInt32BE(at)
          at += 4
          if (length < 0) { row.push(null); continue }
          row.push(body.subarray(at, at + length).toString('utf8'))
          at += length
        }
        current.rows.push(row)
      } else if (type === 'C') {
        const tag = body.subarray(0, body.length - 1).toString('utf8')
        const n = /(\d+)$/.exec(tag)
        const command = tag.split(' ')[0]
        if (current) results.push({ ...current, truncated: current.total > current.rows.length, command, affected: n ? Number(n[1]) : null })
        else results.push({ columns: [], rows: null, command, affected: n && command !== 'SELECT' ? Number(n[1]) : null })
        current = null
      } else if (type === 'G') {
        this.wire.write(message('f', 'COPY from the client is not supported here. Use Restore for a backup made with COPY.\0'))
      } else if (type === 'I') {
        current = null
      } else if (type === 'E') {
        failure = serverError(body)
      } else if (type === 'S') {
        const [k, v] = body.toString('utf8').split('\0'); this.params[k] = v
      } else if (type === 'Z') {
        if (failure) { failure.results = results; throw failure }
        return results
      }
    }
  }

  get closed() { return this.wire.closed }
  close() {
    try { if (!this.wire.closed) this.wire.write(message('X')) } catch { /* gone already */ }
    this.wire.close()
  }
}

/** Quoting for statements DevFlow writes itself (standard_conforming_strings is on, as it has been since 9.1). */
export const pgName = name => `"${String(name).replace(/"/g, '""')}"`
export const pgValue = value => (value === null || value === undefined ? 'NULL' : `'${String(value).replace(/'/g, "''")}'`)
