import { MONEY_PREFS_KEY } from '@devflow/core/money/prefs'
import { RINGS_KEY } from '@devflow/core/secrets/store'
import { z } from 'zod'
import { ENTITY_META, ENTITY_SCHEMAS, ENTITY_TYPES, type EntityRecord, type EntityType } from '@devflow/core/model/schemas'
import { canon } from '../share'
import type { Row } from './types'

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

export const typeOf = Object.fromEntries(ENTITY_TYPES.map(t => [ENTITY_META[t].table, t])) as Record<string, EntityType>
/** In the order they are written: a file before the doc that shows it. */
export const TABLES = ['files', ...ENTITY_TYPES.map(t => ENTITY_META[t].table), 'conflicts', 'activity', 'kv', 'backup']
/** Rows of kv that belong to the person, not to this copy of DevFlow. */
export const KV = [
  'notify:prefs', 'routine:prefs', MONEY_PREFS_KEY, 'skills:repos', 'shortcuts:keys', 'modules', 'google:ids', RINGS_KEY, 'google:deadlinesStatus',
]
export const KV_STARTS = ['notify:sound:', 'notify:sounddata:']
/** Per-workspace settings in chrome.storage.local. */
export const SETTINGS = ['devflow_sync_minutes', 'devflow_deadline_calendar', 'devflow_file_store']
/** The workspaces themselves and their settings go as one more, with no name. */
export const SHARED = ''
export const SHARED_TABLES = ['workspaces', 'settings']
export const SHARED_KEY = 'devflow_link_records'

export const tableOf = (key: string) => key.slice(0, key.indexOf('/'))
export const idOf = (key: string) => key.slice(key.indexOf('/') + 1)
/** Only ever added to: one that is missing somewhere hasn't arrived, it wasn't deleted. */
export const lasting = (key: string) => key.startsWith('activity/') || key.startsWith('backup/')
/** Remembers what the other side deleted for good, in case something here is still in it. */
export function noteGone(gone: Map<string, EntityRecord>, key: string, was: Row | null) {
  if (was && typeOf[tableOf(key)]) gone.set(`${typeOf[tableOf(key)]}/${idOf(key)}`, was as EntityRecord)
}
/** Merged field by field, so the version both had is kept whole. */
export const merges = (key: string) => tableOf(key) in typeOf || KV.includes(idOf(key))

let shape: string | null = null
/** Two versions of DevFlow whose records look different don't exchange them: the older would drop what it doesn't know. */
export const recordShape = () => (shape ??= hashOf([3, ...ENTITY_TYPES.map(t => z.toJSONSchema(ENTITY_SCHEMAS[t], { io: 'input', unrepresentable: 'any' }))]))
