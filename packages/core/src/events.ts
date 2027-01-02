import { currentWorkspace } from './workspace/scope'

/**
 * Change notifications. Views re-render through Dexie's liveQuery on their own; this exists so the
 * background worker can schedule a backup after local edits.
 */
type Listener = (tables: string[]) => void
const listeners = new Set<Listener>()

export const onChange = (fn: Listener) => {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** Tables that are backed up. Changes to the others never start a backup. */
export const BACKED_UP = [
  'projects', 'phases', 'milestones', 'tasks', 'folders', 'notes', 'docs', 'snippets',
  'requests', 'collections', 'statuses', 'routines', 'habits', 'days', 'journals', 'routineTemplates',
  'moneyAccounts', 'moneyCategories', 'moneyEntries', 'moneyPlans', 'moneyTemplates', 'moneyDebts', 'moneyGoals', 'secrets', 'places', 'deploys', 'files', 'activity', 'googleIds', 'sounds',
]

export function emitChange(tables: string | string[]) {
  const list = Array.isArray(tables) ? tables : [tables]
  if (!list.length) return
  listeners.forEach(fn => fn(list))
  if (!list.some(t => BACKED_UP.includes(t))) return
  if (typeof chrome !== 'undefined' && chrome.runtime?.id && typeof window !== 'undefined') {
    chrome.runtime.sendMessage({ type: 'devflow:changed', tables: list, workspace: currentWorkspace() }).catch(() => {})
  }
}
