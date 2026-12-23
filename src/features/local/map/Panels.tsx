import React, { useMemo, useState, type ReactNode } from 'react'
import { Code2, FolderClosed, FolderOpen, Radar, X } from 'lucide-react'
import { plural } from '../../../app/format'
import { setParams } from '../../../app/router'
import { Button, IconButton, Pill } from '../../../ui'
import { useSideWidth } from '../../databases/diagram/SideGrip'
import { openIn } from '../actions'
import { dirOf, kindOf, nameOf, TONES, type CodeMap } from './model'

function Panel({ title, sub, close, children, foot }: { title: string; sub?: ReactNode; close: () => void; children: ReactNode; foot: ReactNode }) {
  const { grip, style } = useSideWidth()
  return (
    <aside className="db-dia-side map-side" aria-label={title} style={style}>
      {grip}
      <header><div><h3>{title}</h3>{sub && <p className="muted">{sub}</p>}</div><IconButton small label="Close" onClick={close}><X size={14} /></IconButton></header>
      <div className="edge-y">{children}</div>
      <footer>{foot}</footer>
    </aside>
  )
}

const FEW = 12
function Files({ title, list, go, note }: { title: string; list: readonly string[]; go: (path: string) => void; note?: (path: string) => string | undefined }) {
  const [all, setAll] = useState(false)
  if (!list.length) return null
  return (
    <section aria-label={title}>
      <h4 className="label">{title}</h4>
      <ul>{(all ? list : list.slice(0, FEW)).map(p => <li key={p}><button type="button" onClick={() => go(p)}><span className="map-file"><strong>{nameOf(p)}</strong><small>{dirOf(p)}</small></span>{note?.(p) && <span>{note(p)}</span>}</button></li>)}</ul>
      {list.length > FEW && !all && <Button size="s" variant="ghost" onClick={() => setAll(true)}>Show all {list.length.toLocaleString()}</Button>}
    </section>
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
    <Panel title={nameOf(path)} sub={dirOf(path) || undefined} close={close} foot={<>
      {by.length > 0 && <Button size="s" icon={<Radar size={13} />} aria-pressed={!!reached} onClick={() => setParams({ affects: reached ? null : '1' })}>{reached ? 'Show only what is next to it' : 'Show what it affects'}</Button>}
      <Button size="s" icon={<Code2 size={13} />} onClick={() => void openIn(folder, 'editor', { file: path })}>Open in editor</Button>
    </>}>
      <p className="map-facts">{f.role !== 'source' && <Pill tone={TONES[kindOf(f.role)]}>{f.role}</Pill>}<span className="muted">{plural(f.loc, 'line')}</span></p>
      {map.unused.has(path) && <p className="muted">Nothing imports this file, and nothing that DevFlow knows starts it.</p>}
      {cycle && !reached && <p className="muted">In a cycle of {plural(cycle.length, 'file')}: they all need each other to load.</p>}
      {reached ? <>
        <p>{reached.length ? <>A change here can reach <strong>{plural(reached.length, 'file')}</strong>.</> : 'Nothing depends on this file.'}</p>
        <Files title="Nearest first" list={reached.map(r => r.path)} go={go} note={p => (depths.get(p) === 1 ? 'uses it' : `${depths.get(p)} steps`)} />
      </> : <>
        <Files title={`Used by ${by.length}`} list={by} go={go} note={p => how.get(`false${p}`)} />
        <Files title={`Uses ${uses.length}`} list={uses} go={go} note={p => how.get(`true${p}`)?.replace(/ it$/, '')} />
        {routes.length > 0 && <section aria-label="Routes"><h4 className="label">{plural(routes.length, 'route')}</h4><ul className="map-words">{routes.map(r => <li key={r.id} className="mono">{r.id}</li>)}</ul></section>}
        {f.exports.length > 0 && <section aria-label="Exports"><h4 className="label">{plural(f.exports.length, 'export')}</h4><p className="mono map-exports">{f.exports.join(', ')}</p></section>}
      </>}
    </Panel>
  )
}

/** A folder: what is in it, and which folders it is tied to. */
export function FolderPanel({ map, dir, name, open, deep, within, fold, toggle, go, goFolder, close }: { map: CodeMap; dir: string; name: string; open: boolean; /** It opens into its folders. */ deep: boolean; /** The open folder it is a part of. */ within?: string; fold: (dir: string) => void; toggle: () => void; go: (path: string) => void; goFolder: (dir: string) => void; close: () => void }) {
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
  const most = [...files].map(p => [p, map.index.importers(p).length] as const).sort((a, b) => b[1] - a[1])
  const Ties = ({ title, list }: { title: string; list: [string, number][] }) => (list.length ? <section aria-label={title}><h4 className="label">{title}</h4><ul>{list.map(([d, n]) => <li key={d}><button type="button" onClick={() => goFolder(d)}><strong>{d || 'Top folder'}</strong><span>{plural(n, 'import')}</span></button></li>)}</ul></section> : null)
  return (
    <Panel title={name} sub={plural(files.length, 'file')} close={close} foot={<>
      <Button size="s" icon={open ? <FolderClosed size={13} /> : <FolderOpen size={13} />} onClick={toggle}>{open ? 'Hide its files' : deep ? 'Show its folders' : 'Show its files'}</Button>
      {within && <Button size="s" variant="ghost" onClick={() => fold(within)}>Back into {within.split('/').pop()}</Button>}
    </>}>
      <Ties title="Uses" list={uses} />
      <Ties title="Used by" list={by} />
      <Files title="Most used in it" list={most.map(m => m[0])} go={go} note={p => { const n = map.index.importers(p).length; return n ? `by ${n}` : undefined }} />
    </Panel>
  )
}
