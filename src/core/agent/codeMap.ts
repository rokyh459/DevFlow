import { z } from 'zod'
import { GraphIndex, foldersOf, type GraphDocument } from '../../../packages/code-map/src/graph'
import { ActionError } from '../actions/registry'
import { loadFolders, type LocalMap } from '../local/client'

/*
 * What agents may know of a project's linked folder: how its files hang together. Paths, names, line numbers and counts,
 * never source. It is the only thing of `local.…` they can ask for (ARCHITECTURE.md, Project folders).
 */
export const codeMapInput = z.object({
  projectId: z.string().describe('Id or key'),
  ask: z.enum(['overview', 'find', 'file', 'affects', 'path', 'cycles', 'unused', 'routes']).default('overview')
    .describe('file: what it imports and what imports it. affects: all that a change to it can reach. path: how `file` comes to need `to`. unused: files nothing imports, which something may still start'),
  file: z.string().optional().describe('For file, affects, path: a path, or its end'), to: z.string().optional().describe('For path'),
  text: z.string().optional().describe('For find, routes, unused: only paths with this in them'),
  open: z.boolean().optional().describe('For routes: only those without a sign-in check that could be read'),
  limit: z.number().int().min(1).max(200).default(40),
}).strict()
export type CodeMapInput = z.output<typeof codeMapInput>

type Ask = (request: { op: string } & Record<string, unknown>) => Promise<unknown>
interface Held { stamp: string | null; doc: GraphDocument; index: GraphIndex }
/** The last map of each folder, so that several questions in a row read it once. */
const held = new Map<string, Held>()
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const FIRST_MS = 40_000

export async function askCodeMap(ask: Ask, projectId: string, input: CodeMapInput) {
  const folder = (await loadFolders())[projectId]
  if (!folder) throw new ActionError('This project has no folder on this computer yet. The person links one on its Folder tab in DevFlow.', 'not_found')
  const look = (quick: boolean) => ask({ op: 'local.map', folder, quick, have: held.get(folder)?.stamp ?? undefined }) as Promise<LocalMap>
  let r = await look(false)
  if (r.map) held.set(folder, { stamp: r.stamp, doc: r.map, index: GraphIndex.from(r.map) })
  if (!r.scanning && r.stale && !r.error) r = { ...await ask({ op: 'local.mapScan', folder }) as LocalMap, stale: true }
  // The one from before answers at once; the first has to be waited for.
  for (const end = Date.now() + FIRST_MS; !held.has(folder) && r.scanning && Date.now() < end;) {
    await wait(700)
    r = await look(true)
    if (r.map) held.set(folder, { stamp: r.stamp, doc: r.map, index: GraphIndex.from(r.map) })
  }
  const has = held.get(folder)
  if (!has) {
    if (r.error) throw new ActionError(`The code couldn’t be mapped: ${r.error}`)
    return { status: 'scanning', read: r.read, of: r.total, note: 'The code is being read for the first time. Ask again in half a minute.' }
  }
  return { mappedAt: has.doc.meta.generatedAt, ...(r.scanning && r.stale ? { old: 'Files changed since; it is being read again. Ask again for the new one.' } : {}), ...answer(has, input) }
}

/** `{ cols, rows }`, and how many there are when not all are here. */
const table = (cols: string[], all: unknown[][], limit: number) => ({ cols, rows: all.slice(0, limit), ...(all.length > limit ? { total: all.length } : {}) })

export function answer({ doc, index }: Omit<Held, 'stamp'>, i: CodeMapInput): Record<string, unknown> {
  const has = (path: string) => !i.text || path.toLowerCase().includes(i.text.toLowerCase())
  const the = (asked: string | undefined, what: string) => {
    if (!asked) throw new ActionError(`Say which: ${what} is needed.`)
    const path = asked.replace(/^\.?\//, '').replaceAll('\\', '/')
    if (index.has(path)) return path
    const ends = doc.files.filter(f => f.path.endsWith(`/${path}`)).map(f => f.path)
    if (ends.length === 1) return ends[0]
    throw new ActionError(ends.length ? `${asked} could be ${ends.slice(0, 8).join(', ')}. Give more of the path.` : `There is no ${asked} in the map. Use ask: "find".`, 'not_found')
  }
  switch (i.ask) {
    case 'overview': return {
      files: doc.files.length, languages: Object.fromEntries(doc.languages.map(l => [l.id, l.files])), frameworks: doc.frameworks.map(f => f.id), imports: doc.edges.length,
      ...(doc.unresolved.length ? { notFollowed: doc.unresolved.length } : {}), routes: doc.routes.length, cycles: doc.insights.cycles.length, unused: doc.insights.unusedFiles.length,
      folders: table(['folder', 'files'], foldersOf(doc.files.map(f => f.path)).map(f => [f.dir || '.', f.files.length]), i.limit), mostUsed: doc.insights.mostDepended.slice(0, 10).map(m => [m.path, m.dependents]),
    }
    case 'find': return table(['path', 'role', 'lines', 'usedBy'], doc.files.filter(f => has(f.path)).map(f => [f.path, f.role, f.loc, index.importers(f.path).length]), i.limit)
    case 'file': {
      const path = the(i.file, 'file'), f = doc.files.find(x => x.path === path)!, uses = index.imports(path), by = index.importers(path), cycle = doc.insights.cycles.find(c => c.includes(path))
      return { path, role: f.role, lines: f.loc, exports: f.exports.slice(0, i.limit), uses: uses.slice(0, i.limit), usedBy: by.slice(0, i.limit), ...(uses.length > i.limit || by.length > i.limit ? { total: { uses: uses.length, usedBy: by.length } } : {}),
        ...(doc.routes.some(r => r.file === path) ? { routes: doc.routes.filter(r => r.file === path).map(r => r.id).slice(0, i.limit) } : {}), ...(cycle ? { cycle: cycle.slice(0, i.limit) } : {}) }
    }
    case 'affects': { const path = the(i.file, 'file'), all = index.dependents(path); return { path, reaches: all.length, ...table(['path', 'steps'], all.map(r => [r.path, r.depth]), i.limit) } }
    case 'path': {
      const from = the(i.file, 'file'), to = the(i.to, 'to'), before = new Map<string, string | null>([[from, null]]), queue = [from]
      for (let n = 0; n < queue.length && !before.has(to); n++) for (const next of index.imports(queue[n])) if (!before.has(next)) { before.set(next, queue[n]); queue.push(next) }
      if (!before.has(to)) return { path: null, note: `${from} doesn’t need ${to}, not even through others.` }
      const steps: string[] = []
      for (let at: string | null = to; at !== null; at = before.get(at) ?? null) steps.unshift(at)
      return { path: steps }
    }
    case 'cycles': return { cycles: doc.insights.cycles.slice(0, i.limit), ...(doc.insights.cycles.length > i.limit ? { total: doc.insights.cycles.length } : {}) }
    case 'unused': return { note: 'Nothing that could be read imports these. Something may still start one by its name: look before deleting.', ...table(['path'], doc.insights.unusedFiles.filter(has).map(p => [p]), i.limit) }
    case 'routes': {
      const open = new Set(doc.insights.unguardedRoutes), from = new Map<string, Set<string>>()
      for (const c of doc.calls) if (c.route) from.set(c.route, (from.get(c.route) ?? new Set()).add(c.file))
      return { ...table(['route', 'handler', 'checks', 'calledFrom'], doc.routes.filter(r => (has(r.path) || has(r.file)) && (!i.open || open.has(r.id))).map(r => [r.id, `${r.file}:${r.line}`, r.guards.join(', ') || null, [...(from.get(r.id) ?? [])].slice(0, 5)]), i.limit), ...(doc.unreadRoutes.length ? { notRead: doc.unreadRoutes.length } : {}) }
    }
  }
}
