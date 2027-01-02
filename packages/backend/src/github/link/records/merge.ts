import type { Conflict } from '@devflow/core/database/db'
import { ENTITY_SCHEMAS, type EntityRecord, type EntityType } from '@devflow/core/model/schemas'
import { pathFor } from '@devflow/core/sync/files'
import { asksAbout, mergeRecord } from '@devflow/core/sync/merge'
import { mergeRings, readRings } from '@devflow/core/secrets/rings'
import { RINGS_KEY } from '@devflow/core/secrets/store'
import type { Workspace } from '@devflow/core/workspace/registry'
import { canon } from '../share'
import type { Row } from './types'
import { typeOf, tableOf, merges } from './shape'

/* ── Two versions of one thing ── */

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const at = (v: Row) => String((v as Obj | null)?.updatedAt ?? '')

const conflict = (type: EntityType, row: EntityRecord, field: string, local: unknown, remote: unknown): Conflict =>
  ({ id: `link:${row.id}:${field}`, type, recordId: row.id, path: pathFor(type, row), field, local: local ?? null, remote: remote ?? null, at: at(row) })

/** Neither side's keys may be lost: something is sealed with each. */
const bothRings = (a: Row, b: Row): Row => mergeRings(readRings(a), readRings(b))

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
  if (key === `kv/${RINGS_KEY}`) return { row: bothRings(fromApp, fromExtension), conflicts: [] }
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
export function firstMeeting(key: string, mine: Row, theirs: Row, mineSaved: boolean, theirsSaved: boolean): { row: Row; conflicts: Conflict[] } {
  const type = typeOf[tableOf(key)]
  // A workspace nobody has named yet is no choice.
  if (tableOf(key) === 'workspaces') return { row: (mine as Workspace).createdAt === '2024-01-01T00:00:00.000Z' && (mine as Workspace).name === 'Personal' ? theirs : mine, conflicts: [] }
  if (key === `kv/${RINGS_KEY}`) return { row: bothRings(mine, theirs), conflicts: [] }
  if (!type) return { row: at(theirs) > at(mine) ? theirs : mine, conflicts: [] }
  // Both kept the same day: what was checked off on either counts. Of a password, both versions stay.
  if (type === 'day' || type === 'secret') return { row: mergeRecord(null, mine as Obj, theirs as Obj).merged, conflicts: [] }
  const [row, other, saved] = (at(theirs) > at(mine) ? [theirs, mine, mineSaved] : [mine, theirs, theirsSaved]) as [EntityRecord & Obj, Obj, boolean]
  const fields = saved ? [] : Object.keys(other).filter(f => asksAbout(f) && canon(other[f]) !== canon(row[f]))
  return { row, conflicts: fields.map(f => conflict(type, row, f, row[f], other[f])) }
}
