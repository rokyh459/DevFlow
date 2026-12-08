import type { SyncResult } from './engine'

/** Page side: ask the background worker to sync now and wait for the result. */
export async function requestSync(workspaceId: string): Promise<{ ok: true; result: SyncResult } | { ok: false; error: string }> {
  if (typeof chrome === 'undefined' || !chrome.runtime?.id) return { ok: false, error: 'Sync runs inside the extension only' }
  return chrome.runtime.sendMessage({ type: 'devflow:sync-now', workspaceId })
}

export async function syncState(workspaceId: string): Promise<{ syncing: boolean }> {
  if (typeof chrome === 'undefined' || !chrome.runtime?.id) return { syncing: false }
  return chrome.runtime.sendMessage({ type: 'devflow:sync-state', workspaceId }).catch(() => ({ syncing: false }))
}
