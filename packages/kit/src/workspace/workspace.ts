import { useEffect, useState } from 'react'
import { ACTIVE_KEY, LIST_KEY, listWorkspaces, switchWorkspace, type Workspace } from '@devflow/core/workspace/registry'
import { currentWorkspace } from '@devflow/core/workspace/scope'
import { forgetSnapshots } from '../routing/snapshot'

/*
 * The page side of workspaces. A page works in one workspace, the active one, for its whole life: switching saves the
 * choice and every DevFlow page reloads into the new one (the popup too, the next time it opens).
 */

const WINDOWS_KEY = 'devflow-windows'

/** Reload when another page (or this one) switched workspaces. */
export function followWorkspaceSwitch() {
  if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !(ACTIVE_KEY in changes)) return
    const next = changes[ACTIVE_KEY].newValue as string | undefined
    if (!next || next === currentWorkspace()) return
    // A notification about that workspace was clicked: its page, not Home.
    void chrome.storage.local.get(SWITCH_ROUTE_KEY).then(r => leaveFor(r[SWITCH_ROUTE_KEY] as string | undefined), () => leaveFor())
  })
}

/** Set by the service worker before it switches workspaces for a notification; see background/notifications.ts. */
const SWITCH_ROUTE_KEY = 'devflow_switch_route'

function leaveFor(route?: string) {
  // The windows and the picture of this page belong to the workspace being left.
  forgetSnapshots()
  try { localStorage.removeItem(WINDOWS_KEY) } catch { /* not there */ }
  location.hash = route ? `#/${route.replace(/^#?\/?/, '')}` : '#/home'
  location.reload()
}

/** Switch to a workspace, and open `route` there. */
export async function openWorkspace(id: string, route?: string) {
  if (id === currentWorkspace()) {
    if (route) location.hash = `#/${route.replace(/^#?\/?/, '')}`
    return
  }
  await switchWorkspace(id)
  leaveFor(route)
}

type Add = (how: 'new' | 'connect') => Promise<unknown>
let add: Add | undefined
/** The backend's window for it, given by mountApp: modules reach this file, and they know no backend's screens. */
export const addWorkspaceWith = (run: Add) => { add = run }
/** A new, empty workspace, or one that is backed up already. */
export const addWorkspace: Add = async how => add?.(how)

/** Every workspace, following changes from any page. Undefined while loading. */
export function useWorkspaces() {
  const [list, setList] = useState<Workspace[] | undefined>(undefined)
  useEffect(() => {
    let live = true
    const load = () => listWorkspaces().then(l => { if (live) setList(l) })
    load()
    const listener = (changes: Record<string, unknown>, area: string) => { if (area === 'local' && LIST_KEY in changes) load() }
    const storage = typeof chrome !== 'undefined' ? chrome.storage?.onChanged : undefined
    storage?.addListener(listener)
    return () => { live = false; storage?.removeListener(listener) }
  }, [])
  return list
}

/** The workspace this page works in. */
export function useCurrentWorkspace() {
  const list = useWorkspaces()
  return list?.find(w => w.id === currentWorkspace()) ?? list?.[0]
}
