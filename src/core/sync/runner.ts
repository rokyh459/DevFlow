import { db } from '../../database/db'
import { emitChange } from '../events'
import { RestGitHubClient, type GitHubClient } from '../github/client'
import { getAuth } from '../session'
import { syncWorkspace, type SyncResult } from './engine'

/** Runs syncs one at a time per workspace. Lives in the background worker. */

const running = new Map<string, Promise<SyncResult>>()
let clientFactory: (token: string) => GitHubClient = token => new RestGitHubClient(token)
export const setClientFactory = (f: typeof clientFactory) => { clientFactory = f }

export const isSyncing = (workspaceId: string) => running.has(workspaceId)

export async function runSync(workspaceId: string): Promise<SyncResult> {
  const inFlight = running.get(workspaceId)
  if (inFlight) return inFlight
  const job = (async () => {
    const auth = await getAuth()
    if (!auth) throw new Error('Connect GitHub in Settings first')
    return syncWorkspace(workspaceId, clientFactory(auth.token))
  })()
  running.set(workspaceId, job)
  emitChange(workspaceId, 'syncConfig')
  try {
    return await job
  } finally {
    running.delete(workspaceId)
    emitChange(workspaceId, 'syncConfig')
  }
}

/** Sync every connected workspace whose interval has elapsed (or all, when forced). */
export async function syncDue(force = false) {
  const configs = await db.syncConfig.filter(c => c.enabled).toArray()
  const now = Date.now()
  for (const c of configs) {
    const last = c.lastSyncAt ? Date.parse(c.lastSyncAt) : 0
    if (force || now - last >= c.intervalMinutes * 60_000) {
      await runSync(c.workspaceId).catch(error => console.warn('[DevFlow] sync failed', c.workspaceId, error))
    }
  }
}
