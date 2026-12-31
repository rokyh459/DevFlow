import { useEffect } from 'react'
import { create } from 'zustand'
import { ENGINES, connectFound, db, linkFound, linkServers, loadScan, loadServers, saveServers, SCAN_KEY, type DbEngine, type DbServer, type DockerState, type FoundServer, type ScanSettings } from '@devflow/core/databases/client'
import { loadFolders } from '@devflow/core/local/client'
import { isOn } from '@devflow/core/modules/flags'
import { useUi } from '../data/state'
import { change, refreshDb } from './shared'

/**
 * Looking for what runs on this computer, for all three pages and a project's folder at once: when one of them opens, every 20 seconds while
 * it is on screen, and when asked. What is found and running is connected without asking, unless that is turned off.
 */
interface Scan { found: FoundServer[] | null; docker?: DockerState; error: string | null; /** Someone asked for this one: the scans in between don't show. */ asked: boolean; settings: ScanSettings | null }
export const useScan = create<Scan>(() => ({ found: null, error: null, asked: false, settings: null }))
let busy: Promise<void> | null = null
/** The last answer, in the browser's memory: a scan takes seconds, and a reload must not start from nothing. */
const FOUND = 'devflow_db_found'
const EVERY = 20_000
/** The sign-ins already tried on a port and refused, so a scan doesn't knock again every 20 seconds. */
const refused = new Set<string>()

/** Databases, caches and storage are parts that can be off: what runs of those isn't connected. */
export const kindOn = (engine: DbEngine) => isOn(`data.${ENGINES[engine].kind}`)
const runs = (found: FoundServer[], container: string) => found.some(f => f.container === container && f.running)

/** One at a time: asked for during another, it gives that one. `anew` looks once more after it, for what only just started. */
export async function scanNow(asked = true, anew = false): Promise<void> {
  if (!isOn('data')) return
  if (asked) useScan.setState({ asked })
  if (busy && anew) await busy
  return busy ??= look()
}
async function look() {
  try {
    const { servers: all, docker } = await db.discover(), found = all.filter(f => kindOn(f.engine)), before = useScan.getState().found, settings = await loadScan(), servers = await loadServers()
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
    // What a project's own Compose file runs is that project's data.
    const now = count ? await loadServers() : servers, links = linkFound(now, found, await loadFolders(), settings)
    if (links.length) await linkServers(links, [])
    useScan.setState({ found, docker, settings, error: null })
    void chrome.storage?.session?.set({ [FOUND]: found })
    // A container that was started or stopped somewhere else: what is on the page is read again.
    const turned = before && servers.some(s => s.container && runs(before, s.container) !== runs(found, s.container))
    if (moved.length || turned) refreshDb()
    if (count) useUi.getState().toast({ text: `Connected ${added.slice(0, 2).map(s => s.name).join(', ')}${count > 2 ? ` and ${count - 2} more` : ''}` })
    else if (links.length) { const names = [...new Set(links.map(l => now.find(s => s.id === l.server)!.name))]; useUi.getState().toast({ text: `Put ${names.slice(0, 2).join(', ')}${names.length > 2 ? ` and ${names.length - 2} more` : ''} in the project’s Data` }) }
  } catch (e) { useScan.setState({ error: (e as Error).message }) } finally { busy = null; useScan.setState({ asked: false }) }
}

/** Keeps scanning while `on` and the page can be seen. */
export function useScanning(on: boolean) {
  useEffect(() => {
    if (!on || !isOn('data')) return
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

/** What is wrong with the container a server runs in: it is stopped, Docker itself is off, or Docker has no such container. Null when it runs, or that isn't known. */
export function useContainer(server: DbServer): 'stopped' | 'off' | 'gone' | null {
  const { found, docker } = useScan()
  if (!server.container || !found) return null
  const it = found.find(f => f.container === server.container)
  if (it) return it.running ? null : 'stopped'
  return docker === 'off' ? 'off' : docker === 'on' ? 'gone' : null
}

/** Waits until a server that was just started takes connections, for so many seconds at most. Any other trouble is no reason to wait. */
export async function untilOpen(server: DbServer, seconds: number) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise(done => setTimeout(done, 1000))) {
    if (!await db.test(server).then(() => false, (e: Error) => /nothing is listening|no answer|starting up|closed|reset/i.test(e.message))) return
  }
}

/** Starts a server's container and waits, for up to 15 seconds, until what is in it takes connections. */
export async function startContainer(server: DbServer) {
  if (!await change(() => db.docker('start', server.container!), `Started ${server.container}`)) return
  await untilOpen(server, 15)
  forgetRefused()
  await scanNow()
  refreshDb()
}
