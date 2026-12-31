import { type DbEngine, ENGINES, type DbServer, type FoundServer } from './types'
import type { Link } from './servers'

/** The same server: same engine family at the same address. */
const place = (host: string) => (['127.0.0.1', 'localhost', '::1', '0.0.0.0'].includes(host.trim().toLowerCase()) ? 'here' : host.trim().toLowerCase())
export const sameServer = (a: { engine: DbEngine; host: string; port: number | null }, b: { engine: DbEngine; host: string; port: number | null }) =>
  a.port === b.port && (a.engine === b.engine || [a.engine, b.engine].every(e => ['mysql','mariadb'].includes(e))) && place(a.host) === place(b.host)

/* ── The scan ── */

export const SCAN_KEY = 'devflow_db_scan'
export interface ScanSettings { /** Connect what is found without asking. */ auto: boolean; /** Removed by hand, so not added again (placeKey). */ ignored: string[]; /** Taken out of a project by hand, so not put back (apartKey). */ apart?: string[] }
export async function loadScan(): Promise<ScanSettings> {
  const base = { auto: true, ignored: [] }
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return base
  return { ...base, ...((await chrome.storage.local.get(SCAN_KEY))[SCAN_KEY] as Partial<ScanSettings> | undefined) }
}
export const setScan = async (change: Partial<ScanSettings>) => chrome.storage.local.set({ [SCAN_KEY]: { ...(await loadScan()), ...change } })

type Placed = { engine: DbEngine; host: string; port: number | null; container?: string | null }
/** What the same thing is known by between scans: a container keeps its name when its port changes. */
export const placeKey = (s: Placed) => (s.container ? `container:${s.container}` : `${ENGINES[s.engine].kind}:${place(s.host)}:${s.port}`)
/** Whether a saved connection is this found one. */
export const isFound = (s: Placed, f: Placed) => (s.container && f.container ? s.container === f.container : sameServer(s, f))

export const apartKey = (s: Placed, project: string) => `${project}|${placeKey(s)}`

/** The projects a folder belongs to: those linked to it or to a folder around it, and only the nearest of these. */
export function projectsAt(dir: string, folders: Record<string, string>): string[] {
  const holds = Object.entries(folders).filter(([, f]) => dir === f || dir.startsWith(f) && /^[\\/]/.test(dir.slice(f.length))), near = Math.max(...holds.map(([, f]) => f.length))
  return holds.filter(([, f]) => f.length === near).map(([id]) => id)
}
/** Which saved connections go in which projects: those of a running container whose Compose file is in the project's folder. */
export function linkFound(servers: DbServer[], found: FoundServer[], folders: Record<string, string>, scan: ScanSettings): Link[] {
  if (!scan.auto) return []
  return found.flatMap(f => {
    const s = f.dir && f.running ? servers.find(s => isFound(s, f)) : undefined
    return s ? projectsAt(f.dir!, folders).filter(p => !s.projects?.includes(p) && !scan.apart?.includes(apartKey(s, p))).map(project => ({ server: s.id, project })) : []
  })
}

export const fromFound = (f: FoundServer): Omit<DbServer, 'id' | 'createdAt'> => ({
  name: f.label, engine: f.engine, host: f.host, port: f.port ?? ENGINES[f.engine].port, user: f.user ?? ENGINES[f.engine].user,
  password: f.password ?? '', database: f.database ?? '', source: f.source, container: f.container ?? null,
})

/**
 * What a scan changes in the saved connections: what is running and new is added, and one the scan added follows its
 * container to a new port or password. Something on a port has no known sign-in, so it is only added once `opens` says
 * the usual one works.
 */
export async function connectFound(servers: DbServer[], found: FoundServer[], scan: ScanSettings, opens: (s: Omit<DbServer, 'id' | 'createdAt'>) => Promise<boolean>) {
  const added: Omit<DbServer, 'id' | 'createdAt'>[] = [], moved: DbServer[] = []
  for (const f of found) {
    if (!f.port || !f.running) continue
    const saved = servers.find(s => isFound(s, f)), now = fromFound(f)
    if (saved) {
      if (saved.auto && (['host', 'port', 'user', 'password'] as const).some(k => saved[k] !== now[k])) moved.push({ ...saved, host: now.host, port: now.port, user: now.user, password: now.password })
    } else if (scan.auto && !scan.ignored.includes(placeKey(f)) && (f.source === 'docker' || await opens(now))) added.push({ ...now, auto: true })
  }
  return { added, moved }
}

export const engineLabel = (e: DbEngine) => ENGINES[e]?.label ?? e

/** A table's name as people read it: with its schema, unless that is the usual one. */
export const tableName = (t: { schema: string | null; name: string }) => (t.schema && t.schema !== 'public' ? `${t.schema}.${t.name}` : t.name)
