import './actions/entities'
import './actions/backup'
import { db } from '../database/db'
import { migrateLegacy } from '../database/migrateLegacy'
import { execute } from './actions/registry'
import { getActiveWorkspaceId, getLocal } from './session'
import { ENTITY_TYPES } from './model/schemas'

let ready: Promise<string> | null = null

const DEFAULT_NAME = 'Personal'
const DEFAULT_DESCRIPTION = 'Personal development workspace'

const withLock = <T>(fn: () => Promise<T>): Promise<T> =>
  typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request('devflow-bootstrap', fn) as Promise<T> : fn()

/**
 * Installs hit by that race have two default workspaces. Remove the extras, but only ones that are still exactly
 * as created: default name and description, no records in them, not the active one.
 */
async function removeDuplicateDefaults() {
  const defaults = (await db.workspaces.toArray())
    .filter(w => w.name === DEFAULT_NAME && w.description === DEFAULT_DESCRIPTION)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  if (defaults.length < 2) return
  const active = await getLocal<string | null>('devflow_active_workspace', null)
  const keep = defaults.find(w => w.id === active) ?? defaults[0]
  for (const w of defaults) {
    if (w.id === keep.id || (await hasRecords(w.id))) continue
    await db.workspaces.delete(w.id)
  }
}

async function hasRecords(workspaceId: string) {
  for (const t of ENTITY_TYPES) {
    if (await db.entityTable(t).where('workspaceId').equals(workspaceId).count()) return true
  }
  // Not activity: creating the workspace itself is logged there.
  if (await db.syncConfig.get(workspaceId)) return true
  for (const table of ['agentRuns', 'notifications'] as const) {
    const tb = (db as any)[table]
    if (tb && (await tb.where('workspaceId').equals(workspaceId).count())) return true
  }
  return false
}

/** Open the database, migrate v0.1 data once, and make sure a workspace exists. Returns the active workspace id. */
export function bootstrap() {
  ready ??= (async () => {
    await db.open()
    // The service worker and an open page start together on first run. Without a lock both saw no workspace and
    // each created one. Web Locks are shared by every context of the extension.
    await withLock(async () => {
      await migrateLegacy()
      if (!(await db.workspaces.count())) {
        await execute('workspace.create', { name: DEFAULT_NAME, description: DEFAULT_DESCRIPTION }, { via: 'system' })
      }
      await removeDuplicateDefaults()
    })
    return getActiveWorkspaceId()
  })()
  return ready
}

export const resetBootstrap = () => { ready = null }
