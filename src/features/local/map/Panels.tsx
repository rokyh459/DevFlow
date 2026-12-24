import React, { useMemo, useState, type ReactNode } from 'react'
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, Code2, FileCode2, FileX2, Folder, Map as MapIcon, Radar, RefreshCcwDot, ShieldAlert, X } from 'lucide-react'
import { plural } from '../../../app/format'
import { setParams } from '../../../app/router'
import { Button, IconButton, Pill } from '../../../ui'
import { useSideWidth } from '../../databases/diagram/SideGrip'
import { openIn } from '../actions'
import { dirOf, KIND_LABELS, kindOf, mixOf, nameOf, TONES, type CodeMap, type Kind } from './model'

function Panel({ label, title, sub, icon, close, closeLabel = 'Close', children, foot }: { label: string; title: string; sub?: ReactNode; icon: ReactNode; close: () => void; closeLabel?: string; children: ReactNode; foot?: ReactNode }) {
  const { grip, style } = useSideWidth()
  return (
    <aside className="db-dia-side map-side" aria-label={label} style={style}>
      {grip}
      <header><span className="map-sign" aria-hidden="true">{icon}</span><div><h3>{title}</h3>{sub && <p className="muted">{sub}</p>}</div><IconButton small label={closeLabel} onClick={close}><X size={14} /></IconButton></header>
      <div className="edge-y">{children}</div>
      {foot && <footer>{foot}</footer>}
    </aside>
  )
}

/** A few numbers side by side: what each counts, under it. */
const Facts = ({ of }: { of: [label: string, n: number][] }) => <dl className="map-numbers">{of.map(([label, n]) => <div key={label}><dt>{label}</dt><dd>{n.toLocaleString()}</dd></div>)}</dl>

/** What kinds of files there are, as one bar with its names. With `pick`, a name shows only those on the map. */
function Mix({ map, files, kind, pick }: { map: CodeMap; files: readonly string[]; kind?: Kind | null; pick?: (kind: Kind | null) => void }) {
  const mix = mixOf(map, files)
  if (mix.length < 2) return null
  return (
    <section aria-label="Kinds of files">
      <div className="map-mix" aria-hidden="true">{mix.map(([k, n]) => <i key={k} data-kind={k} style={{ flexGrow: n }} />)}</div>
      <ul className="map-legend">{mix.map(([k, n]) => { const said = <><i className="map-dot" data-kind={k} aria-hidden="true" />{KIND_LABELS[k]} <span>{n.toLocaleString()}</span></>
        return <li key={k}>{pick && k !== 'other' ? <button type="button" aria-pressed={kind === k} onClick={() => pick(kind === k ? null : k)}>{said}</button> : <p>{said}</p>}</li> })}</ul>
    </section>
  )
}

const FEW = 8
interface Line { id: string; name: string; /** Where it is, when that isn't clear from the panel. */ sub?: string; sign: ReactNode; end?: ReactNode; /** For a bar behind its number: how much of the most. */ share?: number; open: () => void }
function List({ title, unit, lines, count = lines.length, few = FEW }: { title: string; /** What the numbers at the end count. */ unit?: string; lines: Line[]; count?: number | null; few?: number }) {
  const [all, setAll] = useState(false)
  if (!lines.length) return null
  return (
    <section aria-label={title}>
      <h4 className="label">{title}{count !== null && <> <span className="count">{count.toLocaleString()}</span></>}{unit && <small>{unit}</small>}</h4>
      <ul>{(all ? lines : lines.slice(0, few)).map(l => (
        <li key={l.id}><button type="button" onClick={l.open}>{l.sign}<span className="map-file"><strong>{l.name}</strong>{l.sub && <small>{l.sub}</small>}</span>
          {l.share !== undefined && <i className="map-share" aria-hidden="true"><i style={{ width: `${Math.max(6, l.share * 100)}%` }} /></i>}{l.end !== undefined && <span className="map-end">{l.end}</span>}</button></li>))}</ul>
      {lines.length > few && <Button size="s" variant="ghost" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${lines.length.toLocaleString()}`}</Button>}
    </section>
  )
}
const Dot = ({ map, path }: { map: CodeMap; path: string }) => <i className="map-dot" data-kind={kindOf(map.files.get(path)!.role)} title={KIND_LABELS[kindOf(map.files.get(path)!.role)]} />
/** `under`: a folder whose name needn't be said again. */
const fileLines = (map: CodeMap, list: readonly string[], go: (path: string) => void, end?: (path: string) => ReactNode, under?: string): Line[] =>
  list.map(p => { const dir = dirOf(p); return { id: p, name: nameOf(p), sub: under === undefined ? dir || undefined : dir === under ? undefined : dir.slice(under ? under.length + 1 : 0), sign: <Dot map={map} path={p} />, end: end?.(p), open: () => go(p) } })

/** Something to look at, and where to. */
const Look = ({ icon, open, children }: { icon: ReactNode; open: () => void; children: ReactNode }) => <li><button type="button" onClick={open}><span className="map-warn" aria-hidden="true">{icon}</span><span className="map-file"><strong>{children}</strong></span><ChevronRight size={14} aria-hidden="true" /></button></li>

const linesIn = (map: CodeMap, files: readonly string[]) => files.reduce((n, p) => n + map.files.get(p)!.loc, 0)

/** Nothing is picked: the project as a whole, and where to begin. */
export function Overview({ map, project, kind, pick, go, close }: { map: CodeMap; project: string; kind: Kind | null; pick: (kind: Kind | null) => void; go: (path: string) => void; close: () => void }) {
  const { doc } = map, { cycles, unusedFiles, unguardedRoutes } = doc.insights
  const files = useMemo(() => doc.files.map(f => f.path), [doc]), lines = useMemo(() => linesIn(map, files), [map, files])
  const most = doc.insights.mostDepended.slice(0, 5), long = useMemo(() => [...doc.files].sort((a, b) => b.loc - a.loc).slice(0, 5), [doc])
  return (
    <Panel label="Overview" title={project} sub="The whole project" icon={<MapIcon size={15} />} close={close} closeLabel="Hide the details">
      <Facts of={[['Files', files.length], ['Lines', lines], ['Imports', doc.edges.filter(e => e.kind !== 'declare').length]]} />
      <Mix map={map} files={files} kind={kind} pick={pick} />
      {cycles.length + unusedFiles.length + unguardedRoutes.length > 0 && <section aria-label="Worth a look"><h4 className="label">Worth a look</h4><ul>
        {cycles.length > 0 && <Look icon={<RefreshCcwDot size={14} />} open={() => setParams({ see: 'problems' })}>{plural(cycles.length, 'cycle')}</Look>}
        {unusedFiles.length > 0 && <Look icon={<FileX2 size={14} />} open={() => setParams({ see: 'problems' })}>{plural(unusedFiles.length, 'file')} nothing imports</Look>}
        {unguardedRoutes.length > 0 && <Look icon={<ShieldAlert size={14} />} open={() => setParams({ see: 'routes' })}>{plural(unguardedRoutes.length, 'route')} with no sign-in check found</Look>}
      </ul></section>}
      <List title="Most used" count={null} unit="files that use it" lines={most.map(m => ({ ...fileLines(map, [m.path], go, () => m.dependents.toLocaleString())[0], share: m.dependents / most[0].dependents }))} />
      <List title="Longest files" count={null} unit="lines" lines={long.map(f => ({ ...fileLines(map, [f.path], go, () => f.loc.toLocaleString())[0], share: f.loc / Math.max(1, long[0].loc) }))} />
    </Panel>
  )
}

/** One file: what it needs, what needs it, and what a change to it reaches. */
export function FilePanel({ map, folder, path, reached, go, close }: { map: CodeMap; folder: string; path: string; reached: readonly { path: string; depth: number }[] | null; go: (path: string) => void; close: () => void }) {
  const f = map.files.get(path)!, uses = [...new Set(map.index.imports(path))].sort(), by = [...new Set(map.index.importers(path))].sort()
  const how = useMemo(() => {
    const said = new Map<string, string>()
    for (const e of map.doc.edges) { const other = e.from === path ? e.to : e.to === path ? e.from : null, word = { api: 'calls it', inject: 'injected', declare: 'declares it', render: 'shows it', import: e.certain ? '' : 'a guess' }[e.kind]; if (other && word) said.set(`${e.from === path}${other}`, word) }
    return said
  }, [map, path])
  const routes = map.doc.routes.filter(r => r.file === path), cycle = map.doc.insights.cycles.find(c => c.includes(path)), depths = new Map(reached?.map(r => [r.path, r.depth]))
  return (
    <Panel label={nameOf(path)} title={nameOf(path)} sub={dirOf(path) || undefined} icon={<FileCode2 size={15} />} close={close} foot={<>
      {by.length > 0 && <Button size="s" icon={<Radar size={13} />} aria-pressed={!!reached} onClick={() => setParams({ affects: reached ? null : '1' })}>{reached ? 'Show only what is next to it' : 'Show what it affects'}</Button>}
      <Button size="s" icon={<Code2 size={13} />} onClick={() => void openIn(folder, 'editor', { file: path })}>Open in editor</Button>
    </>}>
      <Facts of={[['Lines', f.loc], ['Used by', by.length], ['Uses', uses.length]]} />
      {f.role !== 'source' && <p className="map-facts"><Pill tone={TONES[kindOf(f.role)]}>{f.role}</Pill></p>}
      {map.unused.has(path) && <p className="map-say"><FileX2 size={14} aria-hidden="true" /><span>Nothing imports this file, and nothing that DevFlow knows starts it.</span></p>}
      {cycle && !reached && <p className="map-say"><RefreshCcwDot size={14} aria-hidden="true" /><span>In a cycle of {plural(cycle.length, 'file')}: they all need each other to load.</span></p>}
      {reached ? <>
        <p>{reached.length ? <>A change here can reach <strong>{plural(reached.length, 'file')}</strong>.</> : 'Nothing depends on this file.'}</p>
        <List title="Nearest first" count={null} lines={fileLines(map, reached.map(r => r.path), go, p => (depths.get(p) === 1 ? 'uses it' : `${depths.get(p)} steps`))} />
      </> : <>
        <List title="Used by" lines={fileLines(map, by, go, p => how.get(`false${p}`))} />
        <List title="Uses" lines={fileLines(map, uses, go, p => how.get(`true${p}`)?.replace(/ it$/, ''))} />
        {routes.length > 0 && <section aria-label="Routes"><h4 className="label">Routes <span className="count">{routes.length}</span></h4><ul className="map-words">{routes.map(r => <li key={r.id} className="mono">{r.id}</li>)}</ul></section>}
        {f.exports.length > 0 && <section aria-label="Exports"><h4 className="label">Exports <span className="count">{f.exports.length}</span></h4><p className="mono map-exports">{f.exports.join(', ')}</p></section>}
      </>}
    </Panel>
  )
}

/** A folder: what is in it, and which folders it is tied to. */
export function FolderPanel({ map, dir, project, open, deep, within, fold, toggle, go, goFolder, close }: { map: CodeMap; dir: string; project: string; open: boolean; /** It opens into its folders. */ deep: boolean; /** The open folder it is a part of. */ within?: string; fold: (dir: string) => void; toggle: () => void; go: (path: string) => void; goFolder: (dir: string) => void; close: () => void }) {
  const files = map.folders.find(f => f.dir === dir)!.files
  const [uses, by] = useMemo(() => {
    const out = new Map<string, number>(), into = new Map<string, number>()
    for (const e of map.doc.edges) {
      const a = map.folderOf.get(e.from)!, b = map.folderOf.get(e.to)!
      if (a === b || e.kind === 'declare') continue
      if (a === dir) out.set(b, (out.get(b) ?? 0) + 1)
      if (b === dir) into.set(a, (into.get(a) ?? 0) + 1)
    }
    return [out, into].map(m => [...m].sort((x, y) => y[1] - x[1]))
  }, [map, dir])
  const used = new Map(files.map(p => [p, map.index.importers(p).length])), most = [...files].sort((a, b) => used.get(b)! - used.get(a)! || a.localeCompare(b))
  const inside = new Set(files), cycles = map.doc.insights.cycles.filter(c => c.some(p => inside.has(p))).length, unused = files.filter(p => map.unused.has(p)).length
  const ties = (list: [string, number][]): Line[] => list.map(([d, n]) => ({ id: d, name: d ? map.names.get(d)! : project, /* What its name leaves out. */ sub: d.slice(0, -(map.names.get(d)!.length + 1)) || undefined, sign: <Folder size={14} aria-hidden="true" />, end: n.toLocaleString(), share: n / list[0][1], open: () => goFolder(d) }))
  return (
    <Panel label={dir || project} title={dir ? nameOf(dir) : project} sub={dir ? dirOf(dir) || undefined : 'Files outside any folder here'} icon={<Folder size={15} />} close={close} foot={<>
      <Button size="s" icon={open ? <ChevronsDownUp size={13} /> : <ChevronsUpDown size={13} />} aria-expanded={open} onClick={toggle}>{open ? 'Collapse' : deep ? 'Expand into its folders' : 'Expand'}</Button>
      {within && <Button size="s" variant="ghost" onClick={() => fold(within)}>Back into {within.split('/').pop()}</Button>}
    </>}>
      <Facts of={[['Files', files.length], ['Lines', linesIn(map, files)], ['Used by', by.length], ['Uses', uses.length]]} />
      <Mix map={map} files={files} />
      {cycles + unused > 0 && <section aria-label="Worth a look"><h4 className="label">Worth a look</h4><ul>
        {cycles > 0 && <Look icon={<RefreshCcwDot size={14} />} open={() => setParams({ see: 'problems' })}>In {plural(cycles, 'cycle')}</Look>}
        {unused > 0 && <Look icon={<FileX2 size={14} />} open={() => setParams({ see: 'problems' })}>{plural(unused, 'file')} nothing imports</Look>}
      </ul></section>}
      <List title="Uses" unit="imports" lines={ties(uses)} />
      <List title="Used by" unit="imports" lines={ties(by)} />
      <List title="Files" unit={by.length || most.some(p => used.get(p)) ? 'used by' : undefined} lines={fileLines(map, most, go, p => used.get(p) || undefined, dir)} />
    </Panel>
  )
}
