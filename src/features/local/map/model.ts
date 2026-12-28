import { foldersOf, GraphIndex, type Folder, shortNames, type FileRole, type GraphDocument, type GraphFile } from '../../../../packages/code-map/src/graph'
import type { Glow } from '../../databases/diagram/paint'
import { heightOf, HEAD, WIDTH, type Card, type Model, type Places, type Tie } from '../../databases/diagram/model'

/*
 * The map as the diagram (features/databases/diagram) draws it: a folder is a card, its files are the card's rows once it
 * is open, and what is imported points at what it is imported from.
 */

/** What a file is for, in three groups with a colour each. The rest have none: they are most of the files. */
export type Kind = 'screen' | 'server' | 'data' | 'test' | 'other'
const KINDS: Record<Exclude<Kind, 'other'>, FileRole[]> = {
  screen: ['page', 'layout', 'component', 'hook', 'view'],
  server: ['controller', 'resolver', 'gateway', 'service', 'module', 'guard', 'interceptor', 'pipe', 'filter', 'middleware', 'route', 'api', 'job', 'event', 'policy', 'request'],
  data: ['repository', 'entity', 'dto', 'model', 'migration'], test: ['test'],
}
const BY_ROLE = new Map((Object.entries(KINDS) as [Kind, FileRole[]][]).flatMap(([kind, roles]) => roles.map(r => [r, kind] as const)))
export const kindOf = (role: FileRole): Kind => BY_ROLE.get(role) ?? 'other'
export const KIND_LABELS: Record<Kind, string> = { screen: 'Screens', server: 'Server', data: 'Data', test: 'Tests', other: 'Other code' }
const COLORS: Record<Kind, string | null> = { screen: 'blue', server: 'green', data: 'amber', test: 'violet', other: null }
export const TONES = { screen: 'blue', server: 'green', data: 'amber', test: 'violet', other: undefined } as const

export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
export const dirOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))

/** Everything the views ask of a map, worked out once. */
export interface CodeMap { doc: GraphDocument; files: Map<string, GraphFile>; index: GraphIndex; folders: Folder[]; folderOf: Map<string, string>; names: Map<string, string>; unused: Set<string> }
const cut = (doc: GraphDocument, open?: ReadonlySet<string>) => {
  const folders = foldersOf(doc.files.map(f => f.path), undefined, open)
  return { folders, folderOf: new Map(folders.flatMap(f => f.files.map(p => [p, f.dir] as const))), names: shortNames(folders.map(f => f.dir)) }
}
export function codeMap(read: GraphDocument): CodeMap {
  const files = new Map(read.files.map(f => [f.path, f]))
  // Code can import what isn't code, like a JSON file: that has no place on the map, so no line can go to it.
  const doc = { ...read, edges: read.edges.filter(e => files.has(e.from) && files.has(e.to)) }
  return { doc, files, index: GraphIndex.from(doc), unused: new Set(doc.insights.unusedFiles), ...cut(doc) }
}
/** The map with its big folders that are open taken apart. The same one when none is. */
export function opened(map: CodeMap, open: ReadonlySet<string>): CodeMap {
  const next = cut(map.doc, open)
  return next.folders.length === map.folders.length ? map : { ...map, ...next }
}
/** The folders to open for a file to show: each big one around it, then its own. */
export function openFor(map: CodeMap, open: ReadonlySet<string>, path: string): Set<string> {
  const all = new Set(open)
  for (;;) {
    const f = opened(map, all).folders.find(f => f.files.includes(path))
    if (!f || all.has(f.dir)) return all
    all.add(f.dir)
  }
}

/** Every folder open, and those they come apart into. */
export function allOpen(map: CodeMap): Set<string> {
  const all = new Set<string>()
  for (;;) {
    const more = opened(map, all).folders.filter(f => !all.has(f.dir))
    if (!more.length) return all
    for (const f of more) all.add(f.dir)
  }
}
/** How many files of each kind, most first; the rest last. */
export function mixOf(map: CodeMap, files: readonly string[]): [Kind, number][] {
  const n = new Map<Kind, number>()
  for (const p of files) { const k = kindOf(map.files.get(p)!.role); n.set(k, (n.get(k) ?? 0) + 1) }
  return [...n].sort((a, b) => Number(a[0] === 'other') - Number(b[0] === 'other') || b[1] - a[1])
}

/** `open`: the folders whose files show. `kind`: only files of this kind, and the folders that have some. */
export function modelOf(map: CodeMap, open: ReadonlySet<string>, kind: Kind | null, project: string): Model {
  const kept = (path: string) => !kind || kindOf(map.files.get(path)!.role) === kind
  const cards: Card[] = []
  for (const f of map.folders) {
    const files = f.files.filter(kept)
    if (!files.length) continue
    const counts = new Map<Kind, number>()
    for (const p of files) { const k = kindOf(map.files.get(p)!.role); counts.set(k, (counts.get(k) ?? 0) + 1) }
    const [most, n] = [...counts].sort((a, b) => b[1] - a[1])[0]
    const inside = f.dir ? f.dir.length + 1 : 0
    // A row's name is its path within the folder: two files below it may be called alike.
    const fields = files.map(p => ({ name: p.slice(inside), type: map.files.get(p)!.role === 'source' ? '' : map.files.get(p)!.role, nullable: map.unused.has(p), primary: false, foreign: false }))
    const shown = open.has(f.dir) ? fields : []
    cards.push({ id: f.dir, title: f.dir ? map.names.get(f.dir)! : project, schema: null, name: f.dir || project, comment: '', fields, shown, w: WIDTH, h: heightOf(shown.length), fold: shown.length ? 'open' : 'shut', color: n * 2 > files.length ? COLORS[most] : null, note: String(files.length) })
  }
  const index = new Map(cards.map((c, i) => [c.id, i])), near = cards.map(() => new Set<number>()), ties = new Map<string, Tie & { arrow: number }>()
  for (const e of map.doc.edges) {
    // `mod x;` says a file is there, not that it is used.
    if (e.kind === 'declare' || !kept(e.from) || !kept(e.to)) continue
    const a = map.folderOf.get(e.to)!, b = map.folderOf.get(e.from)!
    if (a === b) continue
    const from = index.get(a)!, to = index.get(b)!, row = (path: string, dir: string) => (open.has(dir) ? path.slice(dir ? dir.length + 1 : 0) : '')
    const target = row(e.to, a), column = row(e.from, b), id = `${a}\0${target}\0${b}\0${column}`, held = ties.get(id)
    if (held) held.arrow++
    else { ties.set(id, { id, from, to, target, column, many: false, arrow: 1 }); near[from].add(to); near[to].add(from) }
  }
  return { cards, ties: [...ties.values()], index, near: near.map(s => [...s]) }
}

const GAP = 36
/** Opened folders are taller: what stood under one moves down, and is back in its place when it closes. */
export function settle(model: Model, home: Places): Places {
  const out: Places = {}, stood: Card[] = []
  for (const c of [...model.cards].sort((a, b) => (home[a.id]?.[1] ?? 0) - (home[b.id]?.[1] ?? 0))) {
    const [x, from] = home[c.id] ?? [0, 0]
    let y = from
    for (let again = true; again;) {
      again = false
      for (const s of stood) {
        const [sx, sy] = out[s.id]
        // Only what grew pushes: folders the person put close together stay so.
        if (x < sx + s.w && sx < x + c.w && y < sy + s.h + (s.h > HEAD ? GAP : 0) && sy < y + c.h) { y = sy + s.h + GAP; again = true }
      }
    }
    out[c.id] = [x, y]
    stood.push(c)
  }
  return out
}

/** The ties and rows of some files: one that was picked with what is next to it, or all that a change reaches. */
export function glowOf(map: CodeMap, model: Model, files: ReadonlySet<string>, main: string, all: boolean): Glow | null {
  const card = (path: string) => model.index.get(map.folderOf.get(path) ?? '\0'), row = (path: string, dir: string) => path.slice(dir ? dir.length + 1 : 0)
  const at = card(main)
  if (at === undefined) return null
  const cards = new Set<number>([at]), rows: Glow['rows'] = [], ties = new Set<number>(), byId = new Map(model.ties.map((t, i) => [t.id, i]))
  const mark = (path: string) => { const i = card(path); if (i === undefined) return; cards.add(i); if (model.cards[i].shown.length) rows.push([i, row(path, model.cards[i].id)]) }
  files.forEach(mark)
  mark(main)
  for (const e of map.doc.edges) {
    if (all ? !files.has(e.from) || !(files.has(e.to) || e.to === main) : e.from !== main && e.to !== main) continue
    const a = map.folderOf.get(e.to)!, b = map.folderOf.get(e.from)!, name = (path: string, dir: string) => (model.cards[model.index.get(dir) ?? -1]?.shown.length ? row(path, dir) : '')
    const i = byId.get(`${a}\0${name(e.to, a)}\0${b}\0${name(e.from, b)}`)
    if (i !== undefined) ties.add(i)
  }
  return { cards, ties, rows, main: at }
}
/** What a change to a file can break, nearest first. A call to a route counts: its answer may change. */
export const affectedBy = (map: CodeMap, path: string) => map.index.dependents(path)
