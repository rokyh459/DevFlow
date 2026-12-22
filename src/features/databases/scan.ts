import { useEffect } from 'react'
import { create } from 'zustand'
import { connectFound, db, loadScan, loadServers, saveServers, SCAN_KEY, type DbServer, type FoundServer, type ScanSettings } from '../../core/databases/client'
import { useUi } from '../../app/state'
import { refreshDb } from './shared'

/**
 * Looking for what runs on this computer, for all three pages at once: when one of them opens, every 20 seconds while
 * it is on screen, and when asked. What is found and running is connected without asking, unless that is turned off.
 */
interface Scan { found: FoundServer[] | null; error: string | null; /** Someone asked for this one: the scans in between don't show. */ asked: boolean; settings: ScanSettings | null }
export const useScan = create<Scan>(() => ({ found: null, error: null, asked: false, settings: null }))
let busy = false
/** The last answer, in the browser's memory: a scan takes seconds, and a reload must not start from nothing. */
const FOUND = 'devflow_db_found'
const EVERY = 20_000
/** The sign-ins already tried on a port and refused, so a scan doesn't knock again every 20 seconds. */
const refused = new Set<string>()

export async function scanNow(asked = true) {
  if (asked) useScan.setState({ asked })
  if (busy) return
  busy = true
  try {
    const found = await db.discover(), settings = await loadScan(), servers = await loadServers()
    const opens = async (s: Omit<DbServer, 'id' | 'createdAt'>) => {
      const key = `${s.engine}:${s.port}`
      if (refused.has(key)) return false
      // Storage answers anyone with a list only if it is open to all, which says nothing about the keys.
      const works = s.engine !== 's3' && await db.test(s).then(() => true, () => false)
      if (!works) refused.add(key)
      return works
    }
    const { added, moved } = await connectFound(servers, found, settings, opens)
    const count = added.length || moved.length ? await saveServers(added, moved) : 0
    useScan.setState({ found, settings, error: null })
    void chrome.storage?.session?.set({ [FOUND]: found })
    if (moved.length) refreshDb()
    if (count) useUi.getState().toast({ text: `Connected ${added.slice(0, 2).map(s => s.name).join(', ')}${count > 2 ? ` and ${count - 2} more` : ''}` })
  } catch (e) { useScan.setState({ error: (e as Error).message }) } finally { busy = false; useScan.setState({ asked: false }) }
}

/** Keeps scanning while `on` and the page can be seen. */
export function useScanning(on: boolean) {
  useEffect(() => {
    if (!on) return
    const look = () => { if (document.visibilityState === 'visible') void scanNow(false) }
    look()
    if (!useScan.getState().found) void Promise.all([chrome.storage?.session?.get(FOUND), loadScan()]).then(([got, settings]) => {
      const found = got?.[FOUND] as FoundServer[] | undefined
      if (found && !useScan.getState().found) useScan.setState({ found, settings })
    })
    const timer = setInterval(look, EVERY)
    document.addEventListener('visibilitychange', look)
    const listen = (changes: Record<string, chrome.storage.StorageChange>) => { if (changes[SCAN_KEY]) void loadScan().then(settings => useScan.setState({ settings })) }
    chrome.storage?.onChanged.addListener(listen)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', look); chrome.storage?.onChanged.removeListener(listen) }
  }, [on])
}
/** A server that refused the usual sign-in may take it after it was started again. */
export const forgetRefused = () => refused.clear()
