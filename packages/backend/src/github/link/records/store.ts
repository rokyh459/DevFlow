import type { DevFlowDB } from '@devflow/core/database/db'
import { activitySchema, ENTITY_SCHEMAS, type EntityRecord } from '@devflow/core/model/schemas'
import { pathFor, serializeRecord } from '@devflow/core/sync/files'
import { LIST_KEY, type Workspace } from '@devflow/core/workspace/registry'
import { keyWorkspace } from '@devflow/core/workspace/scope'
import { canon } from '../share'
import type { Store, Tx, Base, Row } from './types'
import { KV, KV_STARTS, tableOf, idOf, typeOf, TABLES, SHARED_TABLES, SHARED_KEY, SETTINGS } from './shape'

export function workspaceStore(db: DevFlowDB): Store {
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
export function sharedStore(area: chrome.storage.StorageArea, listWorkspaces: () => Promise<Workspace[]>, remove: (id: string) => Promise<void>): Store {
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
export function readRow(key: string, row: Row | null): Row | null | undefined {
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
