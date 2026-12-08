/**
 * Change notifications. UI views re-render through Dexie liveQuery on their own;
 * this exists so the background worker can debounce a sync after local edits.
 */
type Listener = (workspaceId: string | null, tables: string[]) => void
const listeners = new Set<Listener>()

export const onChange = (fn: Listener) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

let suppressed = 0
/** Writes made by the sync engine itself must not schedule another sync. */
export async function withoutSyncTrigger<T>(fn: () => Promise<T>): Promise<T> {
  suppressed++
  try {
    return await fn()
  } finally {
    suppressed--
  }
}

export function emitChange(workspaceId: string | null, tables: string | string[]) {
  const list = Array.isArray(tables) ? tables : [tables]
  if (!list.length) return
  listeners.forEach(fn => fn(workspaceId, list))
  if (suppressed) return
  const syncable = list.some(t => !['agentRuns', 'conflicts', 'rejected', 'syncBase', 'syncConfig', 'kv', 'notifications'].includes(t))
  if (!syncable || !workspaceId) return
  if (typeof chrome !== 'undefined' && chrome.runtime?.id && typeof window !== 'undefined') {
    chrome.runtime.sendMessage({ type: 'devflow:changed', workspaceId }).catch(() => {})
  }
}
