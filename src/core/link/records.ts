import Dexie from 'dexie'
import { z } from 'zod'
import { type Conflict, type DevFlowDB } from '../../database/db'
import { activitySchema, ENTITY_META, ENTITY_SCHEMAS, ENTITY_TYPES, type EntityRecord, type EntityType } from '../model/schemas'
import { pathFor, serializeRecord } from '../sync/files'
import { asksAbout, mergeRecord } from '../sync/merge'
import { deleteWorkspace, LIST_KEY, listWorkspaces as allWorkspaces, type Workspace } from '../workspace/registry'
import { databaseName, databaseOf, keyWorkspace } from '../workspace/scope'
import { canon } from './share'

/*
 * Projects, tasks, notes, docs and the rest, the same in the extension and the desktop app, live and without GitHub.
 *
 * The app decides, so the two can't disagree for long. The extension keeps, for every record, what the app last had
 * (`linkBase`). It sends what differs from that; the app takes it, or merges it with a change of its own, and answers
 * with what it has now. The app sends the extension whatever changed there. Meeting again after one was closed is the
 * same: the extension says what it last knew, and each sends what is new.
 *
 * A delete is only "gone, and it was here before". Data that was wiped has another `id` than the one the extension
 * knew, so that is a first meeting, where nothing is deleted.
 */

type Row = unknown
interface Item {
  key: string
  row: Row | null
  /** To the app: what the sender started from, as a whole and as a hash. */
  base?: Row
  was?: string | null
  /** First meeting: this version isn't in the backup, so it isn't dropped without asking. */
  unsaved?: boolean
  /** The app couldn't read it; it stays only where it is. */
  refused?: boolean
}
type Msg = { type: 'rec'; ws: string } & (
  | { op: 'hello'; shape: string; id: string | null; have: [string, string][] }
  | { op: 'welcome'; id: string; fresh: boolean }
  | { op: 'rows'; rows: Item[] }
  | { op: 'ready' } | { op: 'old' } | { op: 'again' }
  | { op: 'push'; rows: Item[] }
  | { op: 'pushed'; rows: Item[] }
  | { op: 'backed'; config: BackedUp; shas: Record<string, string> })
export interface BackedUp { owner: string; repo: string; branch: string; lastCommit: string | null; lastSyncAt: string; lastPushedAt: string | null }

/** cyrb53 of the canonical text: to see that something changed, not to protect it. */
export function hashOf(row: Row | null): string {
  if (row === null || row === undefined) return ''
  const s = canon(row)
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

/* ── What is kept in step ── */

const typeOf = Object.fromEntries(ENTITY_TYPES.map(t => [ENTITY_META[t].table, t])) as Record<string, EntityType>
/** In the order they are written: a file before the doc that shows it. */
const TABLES = ['files', ...ENTITY_TYPES.map(t => ENTITY_META[t].table), 'conflicts', 'activity', 'kv', 'backup']
/** Rows of kv that belong to the person, not to this copy of DevFlow. */
const KV = ['notify:prefs', 'routine:prefs', 'skills:repos', 'shortcuts:keys', 'google:ids', 'google:deadlinesStatus'], KV_STARTS = ['notify:sound:', 'notify:sounddata:']
/** Per-workspace settings in chrome.storage.local. */
const SETTINGS = ['devflow_sync_minutes', 'devflow_deadline_calendar', 'devflow_file_store']
/** The workspaces themselves and their settings go as one more, with no name. */
const SHARED = ''
const SHARED_TABLES = ['workspaces', 'settings']
const SHARED_KEY = 'devflow_link_records'

const tableOf = (key: string) => key.slice(0, key.indexOf('/'))
const idOf = (key: string) => key.slice(key.indexOf('/') + 1)
/** Only ever added to: one that is missing somewhere hasn't arrived, it wasn't deleted. */
const lasting = (key: string) => key.startsWith('activity/') || key.startsWith('backup/')
/** Merged field by field, so the version both had is kept whole. */
const merges = (key: string) => tableOf(key) in typeOf || KV.includes(idOf(key))

let shape: string | null = null
/** Two versions of DevFlow whose records look different don't exchange them: the older would drop what it doesn't know. */
export const recordShape = () => (shape ??= hashOf([3, ...ENTITY_TYPES.map(t => z.toJSONSchema(ENTITY_SCHEMAS[t], { io: 'input', unrepresentable: 'any' }))]))

interface Base { hash: string; value?: Row }
interface Tx {
  all(table: string): Promise<[string, Row][]>
  get(key: string): Promise<Row | null>
  put(key: string, row: Row | null): Promise<void>
  bases(): Promise<Map<string, Base>>
  base(key: string): Promise<Base | undefined>
  setBase(key: string, base: Base | null): Promise<void>
  clearBases(): Promise<void>
  /** Which data this is; another after it was wiped. */
  id(): Promise<string>
  peer(next?: string): Promise<string | null>
  /** Is this version of a record in the backup? */
  saved(key: string, row: Row): Promise<boolean>
}
interface Store { tables: string[]; run<T>(fn: (tx: Tx) => Promise<T>): Promise<T> }

function workspaceStore(db: DevFlowDB): Store {
  const tx: Tx = {
    async all(table) {
      if (table === 'kv') {
        const rows = [...(await db.kv.bulkGet(KV)).filter(r => !!r), ...await db.kv.where('key').startsWithAnyOf(KV_STARTS).toArray()]
        return rows.map(r => [`kv/${r.key}`, r.value])
      }
      if (table === 'backup') { const row = await tx.get('backup/backup'); return row ? [['backup/backup', row]] : [] }
      return (await db.table(table).toArray()).map(r => [`${table}/${r.id}`, r])
    },
    async get(key) {
      const table = tableOf(key), id = idOf(key)
      if (table === 'kv') return (await db.kv.get(id))?.value ?? null
      if (table === 'backup') { const c = await db.backup.get('backup'); return c ? { owner: c.owner, repo: c.repo, branch: c.branch, ...(c.account ? { account: c.account } : {}) } : null }
      return (await db.table(table).get(id)) ?? null
    },
    async put(key, row) {
      const table = tableOf(key), id = idOf(key)
      if (table === 'backup') {
        const to = row as { owner: string; repo: string; branch: string; account?: string }
        const had = await db.backup.get('backup')
        // The same repo, now with another account, or first known whose it is.
        if (had && had.owner === to.owner && had.repo === to.repo && had.branch === to.branch) {
          if ((had.account ?? undefined) !== to.account) await db.backup.update('backup', { account: to.account ?? null, paused: null, lastError: null })
          return
        }
        // Another repo: what was agreed with the old one says nothing about it.
        await db.syncBase.clear()
        await db.backup.put({ id: 'backup', ...to, lastCommit: null, lastSyncAt: null, lastError: null, paused: null })
      } else if (row === null) await db.table(table).delete(id)
      else if (table === 'kv') await db.kv.put({ key: id, value: row })
      else await db.table(table).put(row)
    },
    bases: async () => new Map((await db.linkBase.toArray()).map(b => [b.key, b])),
    base: key => db.linkBase.get(key),
    async setBase(key, base) { if (base) await db.linkBase.put({ key, ...base }); else await db.linkBase.delete(key) },
    clearBases: () => db.linkBase.clear(),
    async id() {
      const had = (await db.kv.get('link:id'))?.value as string | undefined
      if (had) return had
      const id = crypto.randomUUID()
      await db.kv.put({ key: 'link:id', value: id })
      return id
    },
    async peer(next) {
      if (next) await db.kv.put({ key: 'link:peer', value: next })
      return next ?? ((await db.kv.get('link:peer'))?.value as string | undefined) ?? null
    },
    async saved(key, row) {
      const type = typeOf[tableOf(key)]
      return !type || (await db.syncBase.get(pathFor(type, row as EntityRecord)))?.content === serializeRecord(type, row as EntityRecord)
    },
  }
  return { tables: TABLES, run: fn => /* async, or Dexie loses sight of the awaits in it */ db.transaction('rw', db.tables, async () => fn(tx)) as ReturnType<typeof fn> }
}

/** The list of workspaces and their settings, in chrome.storage.local. */
function sharedStore(area: chrome.storage.StorageArea, listWorkspaces: () => Promise<Workspace[]>, remove: (id: string) => Promise<void>): Store {
  interface Kept { id?: string; peer?: string; bases?: Record<string, Base> }
  return {
    tables: SHARED_TABLES,
    async run(fn) {
      const kept = ((await area.get(SHARED_KEY))[SHARED_KEY] ?? {}) as Kept
      const before = canon(kept)
      const bases = (kept.bases ??= {})
      const gone: string[] = []
      const tx: Tx = {
        async all(table) {
          const list = await listWorkspaces()
          if (table === 'workspaces') return list.map(w => [`workspaces/${w.id}`, w])
          const keys = list.flatMap(w => SETTINGS.map(s => (w.id === 'default' ? s : `${s}@${w.id}`)))
          return Object.entries(await area.get(keys)).map(([k, v]) => [`settings/${k}`, v])
        },
        async get(key) {
          const id = idOf(key)
          return (tableOf(key) === 'workspaces' ? (await listWorkspaces()).find(w => w.id === id) : (await area.get(id))[id] as Row) ?? null
        },
        async put(key, row) {
          const id = idOf(key)
          if (tableOf(key) === 'settings') return row === null ? area.remove(id) : area.set({ [id]: row })
          if (row === null) { gone.push(id); return }
          const list = await listWorkspaces()
          await area.set({ [LIST_KEY]: list.some(w => w.id === id) ? list.map(w => (w.id === id ? row : w)) : [...list, row] })
        },
        bases: async () => new Map(Object.entries(bases)),
        base: async key => bases[key],
        async setBase(key, base) { if (base) bases[key] = base; else delete bases[key] },
        async clearBases() { for (const k of Object.keys(bases)) delete bases[k] },
        id: async () => (kept.id ??= crypto.randomUUID()),
        peer: async next => (next ? (kept.peer = next) : kept.peer ?? null),
        saved: async () => true,
      }
      const out = await fn(tx)
      if (canon(kept) !== before) await area.set({ [SHARED_KEY]: kept })
      // The last one can't go; then it stays, and comes back on the other side.
      for (const id of gone) await remove(id).catch(() => {})
      return out
    },
  }
}

/** A row as this version keeps it, or undefined when it can't be read. */
function readRow(key: string, row: Row | null): Row | null | undefined {
  if (row === null) return null
  const table = tableOf(key), id = idOf(key), type = typeOf[table]
  if (![...TABLES, ...SHARED_TABLES].includes(table) || !id) return undefined
  if (type) { const r = ENTITY_SCHEMAS[type].safeParse(row); return r.success && r.data.id === id ? r.data : undefined }
  if (table === 'activity') return activitySchema.safeParse(row).success ? row : undefined
  const o = row as Record<string, unknown>
  if (table === 'files') return o.id === id && typeof o.data === 'string' ? row : undefined
  if (table === 'conflicts') return o.id === id ? row : undefined
  if (table === 'backup') return ['owner', 'repo', 'branch'].every(k => typeof o[k] === 'string') ? { owner: o.owner, repo: o.repo, branch: o.branch, ...(typeof o.account === 'string' ? { account: o.account } : {}) } : undefined
  if (table === 'workspaces') return o.id === id && typeof o.name === 'string' && !!o.logo ? row : undefined
  if (table === 'settings') return SETTINGS.some(s => keyWorkspace(id, s) !== null) ? row : undefined
  return KV.includes(id) || KV_STARTS.some(s => id.startsWith(s)) ? row : undefined
}

/* ── Two versions of one thing ── */

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const at = (v: Row) => String((v as Obj | null)?.updatedAt ?? '')

const conflict = (type: EntityType, row: EntityRecord, field: string, local: unknown, remote: unknown): Conflict =>
  ({ id: `link:${row.id}:${field}`, type, recordId: row.id, path: pathFor(type, row), field, local: local ?? null, remote: remote ?? null, at: at(row) })

/** Both changed since `base`. The later of two edits of one field is used, and the other is kept to choose from. */
export function mergeRows(key: string, base: Row | null, fromApp: Row, fromExtension: Row): { row: Row; conflicts: Conflict[] } {
  const type = typeOf[tableOf(key)]
  if (type) {
    const { merged, conflicts } = mergeRecord(base as Obj | null, fromApp as Obj, fromExtension as Obj)
    const later = at(fromExtension) > at(fromApp)
    if (later) for (const c of conflicts) merged[c.field] = c.remote
    const r = ENTITY_SCHEMAS[type].safeParse(merged)
    const row = (r.success ? r.data : later ? fromExtension : fromApp) as EntityRecord
    return { row, conflicts: conflicts.map(c => (later ? conflict(type, row, c.field, c.remote, c.local) : conflict(type, row, c.field, c.local, c.remote))) }
  }
  if (merges(key) && isObj(fromApp) && isObj(fromExtension)) {
    const b = isObj(base) ? base : {}
    const row: Obj = {}
    for (const f of new Set([...Object.keys(fromApp), ...Object.keys(fromExtension)])) {
      const v = canon(fromExtension[f]) === canon(b[f]) ? fromApp[f] : fromExtension[f]
      if (v !== undefined) row[f] = v
    }
    return { row, conflicts: [] }
  }
  return { row: at(fromApp) > at(fromExtension) ? fromApp : fromExtension, conflicts: [] }
}

/** They meet for the first time with two versions: the newer one, whole. The other's text is kept if no backup has it. */
function firstMeeting(key: string, mine: Row, theirs: Row, mineSaved: boolean, theirsSaved: boolean): { row: Row; conflicts: Conflict[] } {
  const type = typeOf[tableOf(key)]
  // A workspace nobody has named yet is no choice.
  if (tableOf(key) === 'workspaces') return { row: (mine as Workspace).createdAt === '2024-01-01T00:00:00.000Z' && (mine as Workspace).name === 'Personal' ? theirs : mine, conflicts: [] }
  if (!type) return { row: at(theirs) > at(mine) ? theirs : mine, conflicts: [] }
  // Both kept the same day: what was checked off on either counts.
  if (type === 'day') return { row: mergeRecord(null, mine as Obj, theirs as Obj).merged, conflicts: [] }
  const [row, other, saved] = (at(theirs) > at(mine) ? [theirs, mine, mineSaved] : [mine, theirs, theirsSaved]) as [EntityRecord & Obj, Obj, boolean]
  const fields = saved ? [] : Object.keys(other).filter(f => asksAbout(f) && canon(other[f]) !== canon(row[f]))
  return { row, conflicts: fields.map(f => conflict(type, row, f, row[f], other[f])) }
}

/* ── The exchange ── */

export interface RecordsEnv {
  role: 'app' | 'extension'
  /** Something came over the link and was written here. The views follow the database by themselves. */
  took(workspace: string, tables: string[]): void
  /** The app: two records may have been given the same number or key. */
  settle?(workspace: string): Promise<void>
  /** The extension: the app backed up. */
  backed?(workspace: string, config: BackedUp, shas: Record<string, string>): void
  /** The other side is here and in step (`on`), here with records of another version (`old`), or not here. */
  state?(s: 'on' | 'old' | null): void
  database?(workspace: string): DevFlowDB
  area?: chrome.storage.StorageArea
  workspaces?(): Promise<Workspace[]>
  removeWorkspace?(id: string): Promise<void>
}

interface ClientSide { ready: boolean; hashes: Map<string, string>; dirty: Set<string>; pending: Map<string, Row | null> | null; refused: Map<string, string> }
interface Peer {
  send(m: Msg): void
  /** The app: by workspace, what the extension has. */
  seen: Map<string, { id: string; hashes: Map<string, string> }>
  /** The extension: by workspace. */
  mine: Map<string, ClientSide>
}

/** Soon enough to look like at once, late enough to take the writes of one action together. */
const PAUSE = 40
/** Rows go in messages of about this many characters, so a big database shows up bit by bit. */
const BATCH = 400_000

export function createRecords(env: RecordsEnv) {
  const peers = new Set<Peer>()
  const area = env.area ?? chrome.storage.local
  const databases = env.database ?? databaseOf
  const listWorkspaces = env.workspaces ?? allWorkspaces
  const sharedOnly = sharedStore(area, listWorkspaces, env.removeWorkspace ?? deleteWorkspace)
  /** Null for a workspace that isn't here: opening its database would make it. */
  const storeOf = async (ws: string): Promise<Store | null> =>
    ws === SHARED ? sharedOnly : (await listWorkspaces()).some(w => w.id === ws) ? workspaceStore(databases(ws)) : null

  let turn: Promise<unknown> = Promise.resolve()
  const inTurn = (fn: () => Promise<unknown>) => (turn = turn.then(fn).catch(e => console.warn('[DevFlow] link:', (e as Error).message)))

  /**
   * Something went wrong halfway through a workspace: the two go over what each has again, as when they first meet. Without
   * that, a change that was noticed already is never sent, or an answer is waited for that won't come. Each time after a
   * longer pause, and not for ever.
   */
  const failed = new Map<string, { times: number; at: number }>()
  function startOver(peer: Peer, ws: string, e: unknown) {
    const last = failed.get(ws), times = last && Date.now() - last.at < 60_000 ? last.times + 1 : 1
    failed.set(ws, { times, at: Date.now() })
    console.warn(`[DevFlow] link: ${(e as Error).message}${times > 5 ? '' : ' Starting over.'}`)
    if (times > 5) return
    setTimeout(() => void inTurn(async () => {
      if (!peers.has(peer)) return
      if (env.role === 'extension') return greet(peer, ws)
      peer.seen.delete(ws)
      peer.send({ type: 'rec', ws, op: 'again' })
    }), 100 * 2 ** times)
  }

  function sendRows(peer: Peer, ws: string, rows: Item[]) {
    let batch: Item[] = [], size = 0
    for (const r of rows) {
      const n = JSON.stringify(r.row)?.length ?? 4
      if (batch.length && size + n > BATCH) { peer.send({ type: 'rec', ws, op: 'rows', rows: batch }); batch = []; size = 0 }
      batch.push(r); size += n
    }
    if (batch.length) peer.send({ type: 'rec', ws, op: 'rows', rows: batch })
  }

  /* The app */

  async function hello(peer: Peer, m: Extract<Msg, { op: 'hello' }>) {
    if (m.shape !== recordShape()) { env.state?.('old'); return peer.send({ type: 'rec', ws: m.ws, op: 'old' }) }
    const store = await storeOf(m.ws)
    if (!store) return
    await store.run(async tx => {
      const id = await tx.id(), fresh = m.id !== id
      const had = new Map(fresh ? [] : m.have)
      const hashes = new Map<string, string>(), rows: Item[] = []
      for (const table of store.tables) for (const [key, row] of await tx.all(table)) {
        const h = hashOf(row)
        hashes.set(key, h)
        if (had.get(key) !== h) rows.push({ key, row, ...(fresh && !(await tx.saved(key, row)) ? { unsaved: true } : {}) })
      }
      for (const key of had.keys()) if (!hashes.has(key) && !lasting(key)) rows.push({ key, row: null })
      peer.seen.set(m.ws, { id, hashes })
      peer.send({ type: 'rec', ws: m.ws, op: 'welcome', id, fresh })
      sendRows(peer, m.ws, rows)
      peer.send({ type: 'rec', ws: m.ws, op: 'ready' })
    })
    env.state?.('on')
    if (m.ws !== SHARED) await tellBacked(m.ws, [peer])
  }

  async function takePush(peer: Peer, m: Extract<Msg, { op: 'push' }>) {
    const store = await storeOf(m.ws), seen = peer.seen.get(m.ws)
    if (!store || !seen) return peer.send({ type: 'rec', ws: m.ws, op: 'again' })
    const touched = new Set<string>()
    const answer = await store.run(async tx => {
      if ((await tx.id()) !== seen.id) return null
      const out: Item[] = []
      for (const { key, row: raw, base = null, was } of m.rows) {
        const here = await tx.get(key), h = hashOf(here)
        const row = readRow(key, raw)
        if (row === undefined) { out.push({ key, row: here, refused: true }); seen.hashes.set(key, h); continue }
        let next = here
        if (hashOf(row) === h || (row === null && lasting(key))) next = here
        else if (here === null || h === (was ?? '')) next = row
        else if (row !== null) {
          const r = mergeRows(key, base, here, row)
          next = r.row
          for (const c of r.conflicts) { await tx.put(`conflicts/${c.id}`, c); touched.add('conflicts') }
        } // deleted there, changed here: the change wins
        const n = hashOf(next)
        if (n !== h) { await tx.put(key, next); touched.add(tableOf(key)) }
        if (next === null) seen.hashes.delete(key); else seen.hashes.set(key, n)
        if (n !== hashOf(raw)) out.push({ key, row: next })
      }
      return out
    })
    if (!answer) return peer.send({ type: 'rec', ws: m.ws, op: 'again' })
    peer.send({ type: 'rec', ws: m.ws, op: 'pushed', rows: answer })
    if (!touched.size) return
    env.took(m.ws, [...touched])
    if (touched.has('tasks') || touched.has('projects')) await env.settle?.(m.ws)
    // Other browsers with the extension, and what was put in order just now.
    await tellRows(m.ws, [...touched])
  }

  async function tellRows(ws: string, tables: string[]) {
    const there = [...peers].filter(p => p.seen.has(ws))
    const store = there.length ? await storeOf(ws) : null
    if (!store) return
    await store.run(async tx => {
      const id = await tx.id()
      const now = new Map<string, Map<string, [string, Row]>>()
      for (const t of tables) if (store.tables.includes(t)) now.set(t, new Map((await tx.all(t)).map(([k, r]) => [k, [hashOf(r), r]])))
      for (const peer of there) {
        const seen = peer.seen.get(ws)
        if (!seen) continue // it left meanwhile
        if (seen.id !== id) { peer.seen.delete(ws); peer.send({ type: 'rec', ws, op: 'again' }); continue }
        const rows: Item[] = []
        for (const t of now.values()) for (const [key, [h, row]] of t) if (seen.hashes.get(key) !== h) { rows.push({ key, row }); seen.hashes.set(key, h) }
        for (const key of [...seen.hashes.keys()]) if (now.get(tableOf(key))?.has(key) === false && !lasting(key)) { rows.push({ key, row: null }); seen.hashes.delete(key) }
        sendRows(peer, ws, rows)
      }
    })
  }

  const toldBacked = new Map<string, string>()
  async function tellBacked(ws: string, to: Iterable<Peer>, again = true) {
    if (!(await storeOf(ws))) return
    const db = databases(ws)
    const c = await db.backup.get('backup')
    if (!c?.lastSyncAt || (!again && toldBacked.get(ws) === c.lastSyncAt)) return
    toldBacked.set(ws, c.lastSyncAt)
    const shas = Object.fromEntries((await db.syncBase.toArray()).filter(b => !b.ignored).map(b => [b.path, b.sha]))
    for (const p of to) if (p.seen.has(ws)) p.send({ type: 'rec', ws, op: 'backed', shas, config: { owner: c.owner, repo: c.repo, branch: c.branch, lastCommit: c.lastCommit, lastSyncAt: c.lastSyncAt, lastPushedAt: c.lastPushedAt ?? null } })
  }

  /* The extension */

  async function greet(peer: Peer, ws: string) {
    const store = await storeOf(ws)
    if (!store) return
    peer.mine.set(ws, { ready: false, hashes: new Map(), dirty: new Set(), pending: null, refused: new Map() })
    await store.run(async tx => {
      const have = [...await tx.bases()].map(([k, b]) => [k, b.hash] as [string, string])
      peer.send({ type: 'rec', ws, op: 'hello', shape: recordShape(), id: await tx.peer(), have })
    })
  }
  const greetAll = async (peer: Peer) => { for (const w of await listWorkspaces()) if (!peer.mine.has(w.id)) await greet(peer, w.id) }

  /** What the app has now. `sent`: what it was sent, when this is its answer to that. */
  async function takeRows(ws: string, s: ClientSide, rows: Item[], sent?: Map<string, Row | null>) {
    const store = await storeOf(ws)
    if (!store) return
    const touched = new Set<string>()
    await store.run(async tx => {
      for (const { key, row: theirs, unsaved, refused } of rows) {
        // Already on its way there: the answer to that has this in it.
        if (!sent && s.pending?.has(key)) continue
        const row = readRow(key, theirs)
        if (row === undefined) continue
        const here = await tx.get(key), h = hashOf(here), t = hashOf(theirs)
        const met = sent ? true : s.hashes.has(key)
        const from = sent ? hashOf(sent.get(key) ?? null) : s.hashes.get(key) ?? ''
        let next = here
        if (refused) s.refused.set(key, h)
        else if (h === t) next = here
        else if (met ? h === from : here === null) next = row
        else if (met && t === from) next = here
        else if (here === null) next = row // deleted here, changed there
        else if (row !== null) {
          const base = sent ? sent.get(key) ?? null : (await tx.base(key))?.value ?? null
          const r = met ? mergeRows(key, base, row, here) : firstMeeting(key, here, row, await tx.saved(key, here), !unsaved)
          next = r.row
          for (const c of r.conflicts) { await tx.put(`conflicts/${c.id}`, c); s.dirty.add('conflicts') }
        }
        const n = hashOf(next)
        if (n !== h) { await tx.put(key, next); touched.add(tableOf(key)) }
        if (n !== t) s.dirty.add(tableOf(key))
        if (theirs === null) { s.hashes.delete(key); await tx.setBase(key, null) }
        else { s.hashes.set(key, t); await tx.setBase(key, { hash: t, ...(merges(key) ? { value: theirs } : {}) }) }
      }
    })
    if (touched.size) env.took(ws, [...touched])
  }

  async function push(peer: Peer, ws: string) {
    const s = peer.mine.get(ws)
    if (!s?.ready || s.pending || !s.dirty.size) return
    const store = await storeOf(ws)
    if (!store) return
    const tables = store.tables.filter(t => s.dirty.has(t))
    s.dirty.clear()
    const rows: Item[] = []
    await store.run(async tx => {
      const add = async (key: string, row: Row | null) => {
        const b = s.hashes.has(key) ? await tx.base(key) : undefined
        rows.push({ key, row, was: s.hashes.get(key) ?? null, ...(b?.value !== undefined ? { base: b.value } : {}) })
      }
      for (const t of tables) {
        const here = new Set<string>()
        for (const [key, row] of await tx.all(t)) {
          here.add(key)
          const h = hashOf(row)
          if (s.hashes.get(key) !== h && s.refused.get(key) !== h) await add(key, row)
        }
        for (const key of s.hashes.keys()) if (tableOf(key) === t && !here.has(key) && !lasting(key)) await add(key, null)
      }
    })
    if (rows.length) {
      s.pending = new Map(rows.map(r => [r.key, r.row]))
      peer.send({ type: 'rec', ws, op: 'push', rows })
    } else if (ws === SHARED) await greetAll(peer)
  }

  async function receive(peer: Peer, m: Msg) {
    if (env.role === 'app') {
      if (m.op === 'hello') await hello(peer, m)
      else if (m.op === 'push') await takePush(peer, m)
      return
    }
    if (m.op === 'old') { env.state?.('old'); return }
    const s = peer.mine.get(m.ws)
    if (!s) return
    if (m.op === 'again') await greet(peer, m.ws)
    else if (m.op === 'welcome') {
      await (await storeOf(m.ws))?.run(async tx => {
        if (m.fresh) await tx.clearBases()
        await tx.peer(m.id)
        s.hashes = new Map([...await tx.bases()].map(([k, b]) => [k, b.hash]))
      })
    } else if (m.op === 'rows') await takeRows(m.ws, s, m.rows)
    else if (m.op === 'ready') {
      s.ready = true
      s.dirty = new Set(m.ws === SHARED ? SHARED_TABLES : TABLES)
      env.state?.('on')
    } else if (m.op === 'pushed' && s.pending) {
      const sent = s.pending, changed = new Map(m.rows.map(r => [r.key, r]))
      await takeRows(m.ws, s, [...sent].map(([key, row]) => changed.get(key) ?? { key, row }), sent)
      s.pending = null
      if (m.ws === SHARED) await greetAll(peer)
    } else if (m.op === 'backed') env.backed?.(m.ws, m.config, m.shas)
    await push(peer, m.ws)
  }

  /* Noticing changes: Dexie says which tables of which database were written, also by a page. */

  const dirty = new Map<string, Set<string>>()
  let timer: ReturnType<typeof setTimeout> | null = null
  function changed(ws: string, tables: string[]) {
    if (!peers.size) return
    const set = dirty.get(ws) ?? new Set<string>()
    for (const t of tables) set.add(t)
    dirty.set(ws, set)
    timer ??= setTimeout(() => {
      timer = null
      const all = [...dirty]
      dirty.clear()
      void inTurn(async () => {
        for (const [w, set] of all) {
          if (env.role === 'app') {
            try {
              await tellRows(w, [...set])
              if (set.has('backup')) await tellBacked(w, peers, false)
            } catch (e) { for (const p of peers) if (p.seen.has(w)) startOver(p, w, e) }
          } else for (const p of peers) {
            const s = p.mine.get(w)
            if (s) for (const t of set) s.dirty.add(t)
            await push(p, w).catch(e => startOver(p, w, e))
          }
        }
      })
    }, PAUSE)
  }
  const nameOf = (ws: string) => (env.database ? env.database(ws).name : databaseName(ws))
  const onMutated = (parts: Record<string, unknown>) => {
    const found = new Map<string, Set<string>>()
    for (const part of Object.keys(parts)) {
      const [, name, table] = /^idb:\/\/(.+)\/([^/]+)\/[^/]*$/.exec(part) ?? []
      if (table && TABLES.includes(table)) found.set(name, (found.get(name) ?? new Set()).add(table))
    }
    if (found.size && peers.size) void listWorkspaces().then(list => { for (const w of list) { const t = found.get(nameOf(w.id)); if (t) changed(w.id, [...t]) } })
  }
  Dexie.on('storagemutated', onMutated as never)

  return {
    /** chrome.storage.local changed. */
    storageChanged(keys: string[]) {
      if (keys.includes(LIST_KEY)) changed(SHARED, SHARED_TABLES)
      else if (keys.some(k => SETTINGS.some(s => keyWorkspace(k, s) !== null))) changed(SHARED, ['settings'])
    },
    /** The other side, reached through `send`. The extension begins, with `start`, each time the app comes up. */
    attach(send: (m: any) => void) {
      const peer: Peer = { send, seen: new Map(), mine: new Map() }
      return {
        start() { peers.add(peer); if (env.role === 'extension') { peer.mine.clear(); void inTurn(() => greet(peer, SHARED)) } },
        receive: (m: Msg) => inTurn(() => receive(peer, m).catch(e => startOver(peer, m.ws, e))),
        stop() { if (peers.delete(peer) && !peers.size) env.state?.(null); peer.seen.clear(); peer.mine.clear() },
      }
    },
    /** Tests: everything that was asked for is done. */
    idle: () => turn,
    end() { Dexie.on('storagemutated').unsubscribe(onMutated as never); if (timer) clearTimeout(timer) },
  }
}
export type Records = ReturnType<typeof createRecords>
