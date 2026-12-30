import { createHash } from 'node:crypto'
import type { Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { contract, helloSchema, LIVE, PERSONAL_FIELDS, RECORDS, scopeOf, type ApiWorkspace, type Endpoint, type SyncType } from '@devflow/backend/api/contract'

/**
 * Plays DevFlow's server, in memory, to the contract (packages/backend/src/api/contract.ts): what the real one has to do is
 * what this does. `refuse` and `lose` play a server that says no, and an answer that never arrives.
 */
interface Thing { rev: string; seq: number; record: any; by: string; at: string }
interface Workspace { id: string; name: string; emoji: string | null; color: string | null; people: Map<string, ApiWorkspace['role']>; things: Map<string, Thing>; own: Map<string, Record<string, unknown>>; earlier: Map<string, Thing[]>; files: Map<string, Buffer>; answered: Map<string, unknown> }
interface Reply { status: number; json?: unknown; bytes?: Buffer }

export class FakeApi {
  codes = new Map<string, string>()
  tokens = new Map<string, { email: string; device: string }>()
  workspaces = new Map<string, Workspace>()
  calls: string[] = []
  refuse: ((type: string, record: any, email: string) => string | null) | null = null
  /** Do what is asked, and let the answer get lost. */
  lose = false
  down = false
  private seq = 0
  private lines = new Set<{ email: string; token: string; send(o: unknown): void }>()

  private place(ws: Workspace, type: string, id: string, email: string) { return scopeOf(type as SyncType) === 'personal' ? `${email}|${type}:${id}` : `${type}:${id}` }
  /** As this person sees it: with their own links, never another's. */
  private seen(ws: Workspace, key: string, record: any, email: string) {
    if (!record || !PERSONAL_FIELDS.some(f => f in record)) return record
    return { ...record, ...Object.fromEntries(PERSONAL_FIELDS.map(f => [f, ws.own.get(`${email}|${key}`)?.[f] ?? []])) }
  }
  private write(ws: Workspace, key: string, record: any, token: string, email: string) {
    const had = ws.things.get(key), seq = ++this.seq
    if (had) ws.earlier.set(key, [had, ...(ws.earlier.get(key) ?? [])])
    if (record && PERSONAL_FIELDS.some(f => f in record)) ws.own.set(`${email}|${key}`, Object.fromEntries(PERSONAL_FIELDS.map(f => [f, record[f]])))
    // As a database would: the same fields, in an order of its own.
    const kept = record && Object.fromEntries(Object.entries(record).sort(([a], [b]) => (a < b ? -1 : 1)))
    const thing: Thing = { rev: `r${seq}`, seq, record: kept, by: token, at: new Date().toISOString() }
    ws.things.set(key, thing)
    for (const l of this.lines) if (l.token !== token && ws.people.has(l.email)) l.send({ type: 'changed', workspace: ws.id, cursor: String(seq) })
    return thing
  }
  /** Tests: what is there. */
  record(workspace: string, type: string, id: string) { return [...this.workspaces.get(workspace)!.things].find(([k]) => k.endsWith(`${type}:${id}`))?.[1].record }
  only() { return [...this.workspaces.values()][0] }

  async respond(method: string, url: string, headers: Record<string, string | undefined>, body: Buffer | string | undefined): Promise<Reply> {
    const { pathname, searchParams } = new URL(url, 'http://api')
    this.calls.push(`${method} ${pathname}`)
    if (this.down) return { status: 503, json: { error: 'The server is being looked after.' } }
    for (const [name, e] of Object.entries(contract) as [keyof typeof contract, Endpoint][]) {
      const at = new RegExp(`^${e.path.replace(/\{(\w+)\}/g, '(?<$1>[^/]+)')}$`).exec(pathname)
      if (!at || e.method !== method) continue
      const params = Object.fromEntries(Object.entries(at.groups ?? {}).map(([k, v]) => [k, decodeURIComponent(v)]))
      let given: any
      if (e.body) { const read = e.body.safeParse(JSON.parse(String(body))); if (!read.success) return { status: 422, json: { error: read.error.message } }; given = read.data }
      const token = /^Bearer (.+)$/.exec(headers.authorization ?? '')?.[1] ?? '', who = this.tokens.get(token)
      if (name !== 'code' && name !== 'signIn' && !who) return { status: 401, json: { error: 'Sign in again.' } }
      const reply = this.answer(name, params, given, searchParams, token, who?.email ?? '', body)
      if (this.lose) { this.lose = false; throw new Error('The connection broke.') }
      return reply
    }
    return { status: 404, json: { error: 'There is nothing here.' } }
  }

  private account(email: string) { return { id: `u-${email}`, email, name: null, avatarUrl: null } }
  private answer(name: keyof typeof contract, p: Record<string, string>, given: any, query: URLSearchParams, token: string, email: string, body: Buffer | string | undefined): Reply {
    const ok = (json: unknown): Reply => ({ status: 200, json })
    const about = (w: Workspace): ApiWorkspace => ({ id: w.id, name: w.name, emoji: w.emoji, color: w.color, role: w.people.get(email)! })
    if (name === 'code') { this.codes.set(given.email, '123456'); return ok({ expiresIn: 600 }) }
    if (name === 'signIn') {
      if (this.codes.get(given.email) !== given.code) return { status: 403, json: { error: 'That code isn’t right.' } }
      const t = `t${this.tokens.size + 1}`
      this.tokens.set(t, { email: given.email, device: given.device })
      return ok({ token: t, account: this.account(given.email) })
    }
    if (name === 'signOut') { this.tokens.delete(token); return { status: 204 } }
    if (name === 'workspaces') return ok({ account: this.account(email), workspaces: [...this.workspaces.values()].filter(w => w.people.has(email)).map(about) })
    if (name === 'addWorkspace') {
      if (!this.workspaces.has(given.id)) this.workspaces.set(given.id, { ...given, people: new Map([[email, 'owner' as const]]), things: new Map(), own: new Map(), earlier: new Map(), files: new Map(), answered: new Map() })
      return ok(about(this.workspaces.get(given.id)!))
    }
    const ws = this.workspaces.get(p.workspace)
    if (!ws?.people.has(email)) return { status: 404, json: { error: 'That workspace isn’t yours.' } }
    if (name === 'renameWorkspace') { ws.name = given.name; return ok(about(ws)) }
    if (name === 'pull') {
      const cursor = query.get('cursor'), limit = Number(query.get('limit') ?? 500)
      const all = [...ws.things].filter(([k, t]) => t.seq > Number(cursor ?? 0) && (!cursor || t.by !== token) && (!k.includes('|') || k.startsWith(`${email}|`)) && (cursor || t.record !== null)).sort((a, b) => a[1].seq - b[1].seq)
      const page = all.slice(0, limit), more = all.length > page.length
      return ok({
        changes: page.map(([k, t]) => { const key = k.split('|').at(-1)!, i = key.indexOf(':'); return { type: key.slice(0, i), recordId: key.slice(i + 1), rev: t.rev, record: this.seen(ws, k, t.record, email) } }),
        cursor: more ? String(page.at(-1)![1].seq) : String(this.seq), more,
      })
    }
    if (name === 'push') return ok({
      results: given.changes.map((c: any) => {
        const before = ws.answered.get(c.id)
        if (before) return before
        const key = this.place(ws, c.type, c.recordId, email), now = ws.things.get(key), record = now ? this.seen(ws, key, now.record, email) : null
        if (c.record !== null && !RECORDS[c.type as SyncType].safeParse(c.record).success) return { id: c.id, status: 'rejected', reason: 'It can’t be read.', rev: now?.rev ?? null, record }
        const no = ws.people.get(email) === 'viewer' ? 'You can only look at this workspace.' : this.refuse?.(c.type, c.record, email)
        if (no) return { id: c.id, status: 'rejected', reason: no, rev: now?.rev ?? null, record }
        if ((now?.rev ?? null) !== c.baseRev && c.type !== 'activity') return { id: c.id, status: 'conflict', rev: now?.rev ?? 'r0', record }
        const result = { id: c.id, status: 'ok', rev: this.write(ws, key, c.record, token, email).rev }
        ws.answered.set(c.id, result)
        return result
      }),
    })
    if (name === 'putFile') {
      const bytes = Buffer.from(body as Buffer)
      ws.files.set(p.id, bytes)
      return ok({ rev: this.write(ws, `file:${p.id}`, { size: bytes.length, sha: createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex') }, token, email).rev })
    }
    if (name === 'getFile') return ws.files.has(p.id) ? { status: 200, bytes: ws.files.get(p.id) } : { status: 404, json: { error: 'No such file.' } }
    const key = this.place(ws, p.type, p.id, email), all = [ws.things.get(key), ...(ws.earlier.get(key) ?? [])].filter(t => !!t)
    if (name === 'versions') return ok({ versions: all.map(t => ({ rev: t.rev, at: t.at })) })
    const one = all.find(t => t.rev === p.rev)
    return one ? ok({ record: one.record }) : { status: 404, json: { error: 'No such version.' } }
  }

  fetch: typeof fetch = async (input, init) => {
    const body = init?.body instanceof Uint8Array ? Buffer.from(init.body) : init?.body as string | undefined
    const r = await this.respond(init?.method ?? 'GET', String(input), Object.fromEntries(new Headers(init?.headers)), body)
    return new Response(r.bytes ? new Uint8Array(r.bytes) : r.json === undefined ? null : JSON.stringify(r.json), { status: r.status })
  }

  /** LIVE on a real server: just enough of a WebSocket for short texts. */
  live(server: Server) {
    server.on('upgrade', (req, socket: Duplex) => {
      if (req.url !== LIVE) return void socket.destroy()
      const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
      let line: { email: string; token: string; send(o: unknown): void } | null = null
      const end = () => { if (line) this.lines.delete(line) }
      socket.on('close', end).on('error', end)
      socket.on('data', (d: Buffer) => {
        if ((d[0] & 15) === 8) return void socket.end()
        const long = (d[1] & 127) === 126, length = long ? d.readUInt16BE(2) : d[1] & 127, at = long ? 4 : 2, mask = d.subarray(at, at + 4)
        const hello = helloSchema.safeParse(JSON.parse(Buffer.from(d.subarray(at + 4, at + 4 + length).map((b, i) => b ^ mask[i % 4])).toString()))
        const who = hello.success ? this.tokens.get(hello.data.token) : undefined
        if (!hello.success || !who) return void socket.end()
        line = { email: who.email, token: hello.data.token, send: o => { const t = Buffer.from(JSON.stringify(o)); socket.write(Buffer.concat([t.length < 126 ? Buffer.from([0x81, t.length]) : Buffer.from([0x81, 126, t.length >> 8, t.length & 255]), t])) } }
        this.lines.add(line)
      })
    })
  }
}
