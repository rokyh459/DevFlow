import { base64ToBytes } from '@devflow/core/github/bytes'
import { adoptOldIds, IDS_PATH, idsFile, takeIds } from '@devflow/core/google/ids'
import { newId, nowIso } from '@devflow/core/model/ids'
import { activitySchema, ENTITY_META, ENTITY_SCHEMAS, type Doc, type EntityRecord } from '@devflow/core/model/schemas'
import { customSounds, dropSound, getCustomSound, SOUND_FILE, SOUND_META, soundData, takeSoundData, takeSoundMeta } from '@devflow/core/notify/sounds'
import { mergeRecord } from '@devflow/core/sync/merge'
import { emitChange } from '@devflow/core/events'
import { db, type Outbox } from '@devflow/core/database/db'
import type { SyncResult } from '@devflow/core/backend'
import { noteConflicts } from '../shared/conflicts'
import { settleKeys } from '../shared/keys'
import { SETTINGS } from '../shared/settings'
import { getApiAuth, getState, patchState } from './account'
import { api, ApiError, type Api } from './client'
import { isEntity, settingSchema, type Pulled, type SentChange } from './contract'
import { contents, takeFile } from './files'
import { keyOf, mark, partsOf } from './outbox'
import { canonical, parse, settle } from './settle'

/*
 * Two-way sync with a server. What changed there is taken in first, then what changed here is sent; where both changed
 * the same thing it is merged field by field, against how it was when the two last agreed (`syncBase`: the server's
 * version of it, and its text). With nothing changed on either side it is one short request.
 */

const PAGE = 500
/** So one request is never huge: this many changes, or about this much text. */
const BATCH = 200, BATCH_TEXT = 1_000_000
const ROUNDS = 6

type Obj = Record<string, unknown>
const version = () => (typeof chrome !== 'undefined' && chrome.runtime?.getManifest ? chrome.runtime.getManifest().version : 'none')
const text = (v: unknown) => JSON.stringify(v)

/* ── Settings and sounds ── */

/** They are written in many places, but are few and small: what differs from what the server has is found by looking. */
async function markSettings() {
  await adoptOldIds()
  const bases = new Map((await db.syncBase.where('path').startsWith('setting:').toArray()).map(b => [partsOf(b.path).id, b.content]))
  const changed: string[] = []
  for (const [path, file] of [[IDS_PATH, idsFile], ...Object.entries(SETTINGS).map(([p, s]) => [p, s.file] as const)] as const) {
    if ((await file() ?? '') !== (bases.get(path) ?? '')) changed.push(path)
  }
  const sounds = await customSounds(), here = new Set<string>()
  // A sound's file never changes, so only its description is read each time.
  for (const s of sounds) {
    const meta = `sounds/${s.id}.json`, data = `sounds/${s.id}.${s.ext}`
    here.add(meta).add(data)
    if (bases.get(meta) !== text(s)) changed.push(meta)
    if (!bases.has(data)) changed.push(data)
  }
  for (const path of bases.keys()) {
    const id = (SOUND_META.exec(path) ?? SOUND_FILE.exec(path))?.[1]
    // One whose file hasn't come yet is not one that was deleted.
    if (id && !here.has(path) && !(await getCustomSound(id))) changed.push(path)
  }
  if (changed.length) await db.transaction('rw', db.outbox, async () => {
    const waiting = new Set(await db.outbox.toCollection().primaryKeys())
    await mark(changed.map(p => keyOf('setting', p)).filter(k => !waiting.has(k)))
  })
}
async function settingHere(path: string): Promise<string | null> {
  if (path === IDS_PATH) return idsFile()
  if (path in SETTINGS) return SETTINGS[path].file()
  const meta = SOUND_META.exec(path)
  if (meta) { const s = (await customSounds()).find(x => x.id === meta[1]); return s ? text(s) : null }
  const file = SOUND_FILE.exec(path)
  return file ? await soundData(file[1]) ?? null : null
}
async function takeSetting(path: string, value: string | null, base: string | undefined) {
  const meta = SOUND_META.exec(path), file = SOUND_FILE.exec(path)
  if (value === null) { if (meta) await dropSound(meta[1]) }
  else if (path === IDS_PATH) await takeIds(value, base)
  else if (path in SETTINGS) await SETTINGS[path].take(value, base)
  else if (meta) await takeSoundMeta(value)
  else if (file) await takeSoundData(file[1], value)
}

/* ── From the server ── */

interface Tally { conflicts: number; rejected: number; touched: Set<string>; gone: Map<string, EntityRecord> }
const TABLES = () => [...Object.values(ENTITY_META).map(m => db.table(m.table)), db.files, db.activity, db.kv, db.conflicts, db.rejected, db.syncBase, db.outbox]

/** Take in how things are there. `files`: contents fetched before, as a transaction can't wait for the network. */
async function take(changes: Pulled[], files: Map<string, string>, tally: Tally) {
  if (!changes.length) return
  let settle = false
  await db.transaction('rw', TABLES(), async () => {
    const keys = changes.map(c => keyOf(c.type as never, c.recordId))
    const [bases, waits] = await Promise.all([db.syncBase.bulkGet(keys), db.outbox.bulkGet(keys)])
    for (const [i, { type, recordId: id, rev, record }] of changes.entries()) {
      const key = keys[i], base = bases[i], waiting = waits[i]
      if (base?.sha === rev) continue // sent from here
      const agree = (content: string) => db.syncBase.put({ path: key, sha: rev, content })
      // What waits is now made on another version: a change of its own, not the one that may have been sent.
      if (waiting) await db.outbox.put({ key, id: newId() })

      if (type === 'activity') {
        const entry = activitySchema.safeParse(record)
        if (entry.success) { await db.activity.put(entry.data); tally.touched.add('activity') }
        continue
      }
      if (type === 'setting') {
        const value = record === null ? null : settingSchema.safeParse(record).data?.text
        if (value === undefined) continue
        await takeSetting(id, value, waiting?.sent?.includes(text({ text: value })) ? value! : base?.content)
        // What it was merged into goes back, if that is something else: found by markSettings.
        if (value === null) await db.syncBase.delete(key); else await agree(SOUND_FILE.test(id) ? '' : value)
        tally.touched.add('kv')
        continue
      }
      if (type === 'file') {
        const data = files.get(id)
        if (data === undefined || !(await takeFile(id, data, waiting, tally.touched))) continue
        await agree('')
        tally.touched.add('files')
        continue
      }
      if (!isEntity(type)) continue // made by a later version of DevFlow

      const table = db.entityTable(type)
      if (record === null) {
        if (waiting) { await agree(''); continue } // changed here meanwhile: that stays, and is sent
        const was = await table.get(id)
        if (was) tally.gone.set(`${type}/${id}`, was)
        await table.delete(id)
        if (type === 'doc') await db.files.delete(id)
        await db.syncBase.delete(key)
        tally.touched.add(ENTITY_META[type].table)
        continue
      }
      const read = ENTITY_SCHEMAS[type].safeParse(record)
      if (!read.success || (read.data as EntityRecord).id !== id) {
        await db.rejected.put({ id: `${key}@${rev}`, path: key, at: nowIso(), content: text(record), reason: read.success ? 'It has another id.' : read.error.issues.map(x => `${x.path.join('.')}: ${x.message}`).join('\n') })
        tally.rejected++
        continue
      }
      const there = read.data as unknown as Obj, here = await table.get(id) as unknown as Obj | undefined
      await agree(text(there))
      if (!waiting) await table.put(there as unknown as EntityRecord)
      else if (!here) continue // gone for good here: that is sent
      else {
        // An answer that got lost: the server has what was sent from here, so that is what the two agree on.
        const from = waiting.sent?.includes(text(there)) ? there : parse(base?.content)
        const { merged, conflicts } = mergeRecord(from, here, there)
        await table.put(merged as unknown as EntityRecord)
        await noteConflicts(type, id, key, conflicts)
        tally.conflicts += conflicts.length
        if (text(canonical(type, merged)) === text(there)) await db.outbox.delete(key)
      }
      tally.touched.add(ENTITY_META[type].table)
      if (type === 'task' || type === 'project') settle = true
    }
    // Two devices may have given the same number to different tasks: what is set right here is sent like any change.
    if (settle) await mark((await settleKeys()).map(c => keyOf(c.table === 'tasks' ? 'task' : 'project', c.id)))
  })
}

async function pull(client: Api, workspace: string, tally: Tally) {
  let count = 0
  for (;;) {
    const cursor = (await getState())?.cursor ?? null
    const page = await client.pull(workspace, cursor, PAGE)
    const before = tally.rejected
    await take(page.changes, await contents(client, workspace, page.changes), tally)
    count += page.changes.length
    if (page.cursor !== cursor || tally.rejected !== before) await patchState({ cursor: page.cursor, ...(tally.rejected !== before ? { unread: version() } : {}) })
    if (!page.more) break
  }
  // Only once all of it is here: what is in a deleted project may be deleted a page later.
  if (tally.touched.size) await db.transaction('rw', TABLES(), async () => { await settle(tally.gone) })
  return count
}

/* ── To the server ── */

/** How something is here now: null when it is gone, undefined when it isn't the server's to keep. */
async function recordHere(key: string): Promise<unknown> {
  const { type, id } = partsOf(key)
  if (type === 'setting') { const t = await settingHere(id); return t === null ? null : { text: t } }
  if (type === 'activity') return await db.activity.get(id) ?? undefined
  return isEntity(type) ? await db.entityTable(type).get(id) ?? null : undefined
}

/** The contents of attached files go first: a doc whose file isn't there yet would open empty elsewhere. */
async function sendFiles(client: Api, workspace: string) {
  let sent = 0
  for (const row of await db.outbox.where('key').startsWith('file:').toArray()) {
    const { id } = partsOf(row.key), [file, doc] = await Promise.all([db.files.get(id), db.docs.get(id) as Promise<Doc | undefined>])
    // One kept in Google Drive or Photos stays there. A deleted one goes with its doc.
    const ours = file && (doc?.file?.store ?? 'github') === 'github'
    const rev = ours ? (await client.putFile(workspace, id, base64ToBytes(file.data) as Uint8Array<ArrayBuffer>)).rev : null
    await db.transaction('rw', db.outbox, db.syncBase, async () => {
      if ((await db.outbox.get(row.key))?.id === row.id) await db.outbox.delete(row.key)
      if (rev) await db.syncBase.put({ path: row.key, sha: rev, content: '' }); else await db.syncBase.delete(row.key)
    })
    if (rev) sent++
  }
  return sent
}

/** One request's worth, oldest first. Answers how many went, and whether some have to be sent again. */
async function pushBatch(client: Api, workspace: string, tally: Tally) {
  const rows = (await db.outbox.orderBy('id').limit(BATCH + 50).toArray()).filter(r => !r.key.startsWith('file:')).slice(0, BATCH)
  const bases = await db.syncBase.bulkGet(rows.map(r => r.key))
  const batch: { row: Outbox; change: SentChange; text: string }[] = [], nothing: Outbox[] = []
  let size = 0
  for (const [i, row] of rows.entries()) {
    const record = await recordHere(row.key), { type, id } = partsOf(row.key), baseRev = bases[i]?.sha ?? null
    // Not ours to keep, or made and gone again before it was ever sent.
    if (record === undefined || (record === null && baseRev === null && !row.sent)) { nothing.push(row); continue }
    const t = text(record)
    if (batch.length && size + t.length > BATCH_TEXT) break
    size += t.length
    // The same id always means the same contents: a server that had it answers without looking.
    if (row.sent && row.sent.at(-1) !== t) { const id = newId(); await db.outbox.where('key').equals(row.key).and(r => r.id === row.id).modify(r => { r.id = id }); row.id = id }
    batch.push({ row, text: t, change: { id: row.id, type, recordId: id, baseRev, record } })
  }
  const drop = async (row: Outbox) => { if ((await db.outbox.get(row.key))?.id === row.id) await db.outbox.delete(row.key) }
  // Written down before it goes: when no answer comes, the server may have it all the same.
  await db.transaction('rw', db.outbox, async () => {
    for (const row of nothing) await drop(row)
    for (const { row, text: sent } of batch) await db.outbox.where('key').equals(row.key).modify(r => { if (r.sent?.at(-1) !== sent) r.sent = [...(r.sent ?? []), sent] })
  })
  if (!batch.length) return { sent: 0, again: nothing.length > 0 }

  const results = new Map((await client.push(workspace, batch.map(b => b.change))).results.map(r => [r.id, r]))
  const behind: Pulled[] = []
  let sent = 0
  await db.transaction('rw', TABLES(), async () => {
    for (const { row, change, text: went } of batch) {
      const r = results.get(row.id)
      if (!r) continue // not answered: it goes again
      const { type, id } = partsOf(row.key)
      const now = await db.outbox.get(row.key), same = now?.id === row.id
      if (r.status === 'conflict') { behind.push({ type, recordId: id, rev: r.rev, record: r.record }); continue }
      if (r.status === 'ok') {
        sent++
        if (type === 'activity') { await db.outbox.delete(row.key); continue }
        if (change.record === null) await db.syncBase.delete(row.key)
        else await db.syncBase.put({ path: row.key, sha: r.rev, content: type === 'setting' ? (SOUND_FILE.test(id) ? '' : (change.record as { text: string }).text) : went })
        if (same) await db.outbox.delete(row.key)
        else if (now) await db.outbox.put({ key: now.key, id: now.id })
        continue
      }
      // Not allowed: back to what the server has. What was written here is kept to look at.
      tally.rejected++
      if (type !== 'activity') await db.rejected.put({ id: newId(), path: row.key, reason: r.reason, content: went, at: nowIso() })
      await db.outbox.delete(row.key)
      if (isEntity(type)) {
        const there = canonical(type, r.record)
        if (there) await db.entityTable(type).put(there as unknown as EntityRecord); else await db.entityTable(type).delete(id)
        if (there && r.rev) await db.syncBase.put({ path: row.key, sha: r.rev, content: text(there) }); else await db.syncBase.delete(row.key)
        tally.touched.add(ENTITY_META[type].table)
      } else if (type === 'setting' && r.rev) await db.syncBase.put({ path: row.key, sha: r.rev, content: went })
    }
  })
  await take(behind, new Map(), tally)
  return { sent, again: true }
}

/** Take in and send, until both sides are the same. In the workspace being worked in. */
export async function syncOnce(): Promise<SyncResult> {
  const [auth, state] = await Promise.all([getApiAuth(), getState()])
  if (!auth || !state) throw new ApiError('Sign in first.', 401)
  const client = api(auth.token), tally: Tally = { conflicts: 0, rejected: 0, touched: new Set(), gone: new Map() }
  let pulled = 0, pushed = 0
  try {
    if (state.unread && state.unread !== version()) { await db.syncBase.clear(); await patchState({ cursor: null, unread: null }) }
    pulled = await pull(client, state.workspace, tally)
    await markSettings()
    if (await db.outbox.count()) {
      pushed = await sendFiles(client, state.workspace)
      // Each round sends what the last one merged. Others changing the same thing all the while end it: the next sync goes on.
      for (let round = 0; round < ROUNDS * 50 && await db.outbox.count(); round++) {
        const { sent, again } = await pushBatch(client, state.workspace, tally)
        pushed += sent
        if (!again) break
        if (!sent && round >= ROUNDS) break
      }
    }
    await patchState({ at: nowIso(), error: null })
  } catch (e) {
    await patchState({ error: (e as Error).message })
    throw e
  }
  if (tally.touched.size) emitChange(['conflicts', 'rejected'])
  return { pulled, pushed, conflicts: tally.conflicts, rejected: tally.rejected }
}
