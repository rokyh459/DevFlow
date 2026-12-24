import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Download, Eye, EyeOff, ListTree, Maximize, Maximize2, Minimize2, Minus, Plus, RefreshCw, TriangleAlert, WandSparkles, X } from 'lucide-react'
import { db, type DbServer, type TableRef } from '../../../core/databases/client'
import { useHoldSnapshot } from '../../../app/snapshot'
import { useUi } from '../../../app/state'
import { download, plural } from '../../../app/format'
import { Button, Checkbox, EmptyState, IconButton, Popover, Portal, SearchField, Segmented, cx } from '../../../ui'
import { BlockGhost } from '../Pane'
import { useLoad } from '../shared'
import { Board, type EditHooks, type View } from './board'
import { modelOf, shapeOf, type Card, type Mode, type Model, type Places } from './model'
import { useSideWidth } from './SideGrip'
import { crowded, placeNew } from './place'
import './diagram.css'

/** A database's tables and what ties them together, to look around in. Drawn by board.ts, painted by paint.ts, laid out by layout.ts. */
const MODES: { value: Mode; label: string }[] = [{ value: 'all', label: 'Columns' }, { value: 'keys', label: 'Keys' }, { value: 'names', label: 'Names' }]
export const read = <T,>(key: string): T | null => { try { return JSON.parse(localStorage.getItem(key) ?? 'null') } catch { return null } }
/** The places are only a shortcut: without room for them the diagram is laid out again next time. */
export const write = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* full */ } }

/** How the diagram was left by a reload: where in it, which table was open. Only for the same tables in as large a window. */
interface Left { view: View; active: string | null; full: boolean; shape: string; w: number; h: number }
function takeLeft(key: string): Left | null {
  try { const left = JSON.parse(sessionStorage.getItem(key) ?? 'null'); sessionStorage.removeItem(key); return left?.w === innerWidth && left.h === innerHeight ? left : null } catch { return null }
}

export function Diagram({ server, database, open }: { server: DbServer; database: string; open: (t: TableRef) => void }) {
  const schema = useLoad(`schema:${server.id}:${database}`, () => db.schema(server, database))
  const at = `devflow-diagram:${server.id}:${database}`
  const [mode, setMode] = useState<Mode>(() => read<Mode>(`${at}:mode`) ?? 'all')
  const [left] = useState(() => takeLeft(`${at}:left`))
  const [full, setFull] = useState(left?.full ?? false)
  const [active, setActive] = useState<string | null>(left?.active ?? null)
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(read<string[]>(`${at}:hidden`) ?? []))
  const view = useRef<View | null>(left?.view ?? null)
  const model = useMemo(() => schema.data && modelOf(schema.data, mode), [schema.data, mode])
  if (schema.error) return <p className="notice red" role="alert"><TriangleAlert size={15} /><span>{schema.error.message}</span></p>
  if (!model) return <BlockGhost />
  if (!model.cards.length) return <EmptyState compact art="tasks" title="No tables to draw">Tables made in this database show up here, tied by their foreign keys.</EmptyState>
  const stage = <Stage {...{ model, mode, at, full, setFull, active, setActive, hidden, view, left }} name={database === 'main' ? server.name : database} open={open}
    setMode={m => { setMode(m); write(`${at}:mode`, m); view.current = null }} setHidden={h => { setHidden(h); write(`${at}:hidden`, [...h]) }} />
  return full ? <Portal>{stage}</Portal> : stage
}

/** A diagram that is written here (features/erd) instead of read from a database: it changes under the view, and its places are the doc's. */
export interface Planner {
  places: Places | undefined
  /** The model with every column: tables are laid out for that, whatever is shown of them. */
  whole: Model
  /** Tables stand somewhere new. `byHand`: the person did it, rather than the first layout. */
  placed(places: Places, byHand: boolean): void
  edit: EditHooks
  /** What stands beside the canvas for the picked table. */
  side: React.ReactNode
  /** Further tools, and what an empty diagram says. */
  tools?: React.ReactNode
  empty?: React.ReactNode
  board?: React.MutableRefObject<Board | null>
}

export function Stage({ model, mode, setMode, at, name, full = false, setFull, active, setActive, hidden, setHidden, view, left, open, planner }: {
  model: Model; mode: Mode; setMode: (m: Mode) => void; at: string; name: string; full?: boolean; setFull?: (on: boolean) => void
  active: string | null; setActive: (id: string | null) => void; hidden: Set<string>; setHidden: (h: Set<string>) => void
  view: React.MutableRefObject<View | null>; left: Left | null; open: (t: TableRef) => void; planner?: Planner
}) {
  const canvas = useRef<HTMLCanvasElement>(null), map = useRef<HTMLCanvasElement>(null), board = useRef<Board | null>(null)
  const [zoom, setZoom] = useState(1)
  const [busy, setBusy] = useState(false)
  // After a reload the picture of the page stays until the tables are painted.
  const [ready, setReady] = useState(false)
  useHoldSnapshot(!ready)
  const shape = useMemo(() => shapeOf(model, mode), [model, mode])
  const kept = `${at}:places:${mode}`
  const card = active === null ? undefined : model.cards[model.index.get(active) ?? -1]
  const hooks = { model, kept, shape, open, setActive, active, full, planner }
  const now = useRef(hooks)
  now.current = hooks
  const keep = (places: Places) => (now.current.planner ? now.current.planner.placed(places, true) : write(now.current.kept, { shape: now.current.shape, places }))
  const openId = (id: string) => { const c = now.current.model.cards[now.current.model.index.get(id)!]; now.current.open({ schema: c.schema, table: c.name }) }

  useEffect(() => {
    const b = new Board(canvas.current!, map.current!, { select: id => now.current.setActive(id), open: openId, moved: keep, zoom: setZoom, ready: () => setReady(true),
      ...(planner ? { edit: { relate: (a, z) => now.current.planner!.edit.relate(a, z), add: (x, y) => now.current.planner!.edit.add(x, y) } } : {}) })
    board.current = b
    if (planner?.board) planner.board.current = b
    const leave = () => {
      const { active, full, shape } = now.current
      try { sessionStorage.setItem(`${at}:left`, JSON.stringify({ view: b.view, active, full, shape, w: innerWidth, h: innerHeight } satisfies Left)) } catch { /* full: it starts from the whole again */ }
    }
    addEventListener('pagehide', leave)
    return () => { removeEventListener('pagehide', leave); view.current = b.view; b.destroy(); board.current = null; if (planner?.board) planner.board.current = null }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  /** Whether this planner's diagram is on the board already, and only changes from now on. */
  const there = useRef(false)
  const plan = async (fresh: boolean, live: () => boolean) => {
    const p = now.current.planner!, b = board.current!, had = p.places ?? {}
    const anew = p.whole.cards.length > 0 && (fresh || crowded(p.whole, had))
    let places = anew ? had : placeNew(p.whole, had)
    if (anew) {
      setBusy(true)
      try { places = await b.arrange(p.whole) } catch (e) { if (live()) useUi.getState().toast({ text: (e as Error).message, tone: 'error' }) }
      if (!live()) return
      setBusy(false)
      p.placed(places, fresh)
    } else if (p.whole.cards.some(c => !had[c.id])) p.placed(places, false)
    if (there.current && !anew) return b.update(model, places)
    if (there.current) b.update(model, places); else b.show(model, places)
    if (view.current && !anew) b.go(view.current, true); else b.fit(!there.current)
    there.current = model.cards.length > 0
    view.current = null
  }
  const lay = async (fresh: boolean, live: () => boolean) => {
    if (planner) return plan(fresh, live)
    const saved = fresh ? null : read<{ shape: string; places: Places }>(kept)
    let places = saved?.shape === shape ? saved.places : null
    if (!places) {
      setBusy(true)
      try { places = await board.current!.arrange(model) } catch (e) { if (live()) { setBusy(false); setReady(true); useUi.getState().toast({ text: (e as Error).message, tone: 'error' }) } return }
      if (!live()) return
      write(kept, { shape, places })
    }
    const b = board.current!
    b.show(model, places)
    if (left && view.current === left.view && left.shape !== shape) view.current = null // other tables now
    if (view.current && !fresh) b.go(view.current, true); else b.fit(!fresh)
    view.current = null
    setBusy(false)
  }
  // A database that is read again and is the same isn't laid out again; what is written here changes with every model.
  useEffect(() => { let live = true; void lay(false, () => live); return () => { live = false } }, [shape, planner && model, planner?.places]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { board.current?.hide(hidden) }, [hidden])
  useEffect(() => { board.current?.activate(active) }, [active, model])
  useEffect(() => {
    if (!full || !setFull) return
    const leave = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); setFull(false) } }
    addEventListener('keydown', leave)
    return () => removeEventListener('keydown', leave)
  }, [full, setFull])

  const goTo = (id: string) => { if (hidden.has(id)) { const next = new Set(hidden); next.delete(id); setHidden(next); board.current?.hide(next) } setActive(id); board.current?.focus(id) }
  const save = async () => { try { download(`${name}-diagram.png`, await board.current!.png(), 'image/png') } catch (e) { useUi.getState().toast({ text: (e as Error).message, tone: 'error' }) } }
  const shown = model.cards.length - model.cards.filter(c => hidden.has(c.id)).length
  return (
    <section className={cx('db-diagram', full && 'full')} aria-label={`Diagram of ${name}`}>
      <canvas ref={canvas} tabIndex={0} role="img" aria-label={`${plural(shown, 'table')} and ${plural(model.ties.length, 'foreign key')}. Arrow keys move, + and - zoom, 0 shows everything. The Tables button lists them.`} />
      <div className="db-dia-bar">
        <Popover label="Tables" placement="bottom-start" width="19rem" trigger={p => <Button size="s" icon={<ListTree size={14} />} {...p}>{hidden.size ? `${shown.toLocaleString()} of ${model.cards.length.toLocaleString()}` : 'Tables'}</Button>}>
          {close => <TableList model={model} hidden={hidden} setHidden={setHidden} pick={id => { close(); goTo(id) }} />}
        </Popover>
        <Segmented size="s" label="Show" value={mode} options={MODES} onChange={setMode} />
        {planner?.tools}
      </div>
      <div className="db-dia-tools">
        <IconButton small label="Arrange again" onClick={() => { void lay(true, () => true) }}><WandSparkles size={14} /></IconButton>
        <IconButton small label="Save as a picture" onClick={save}><Download size={14} /></IconButton>
        {setFull && <IconButton small label={full ? 'Leave full screen' : 'Full screen'} onClick={() => setFull(!full)}>{full ? <Minimize2 size={14} /> : <Maximize2 size={14} />}</IconButton>}
      </div>
      <div className="db-dia-zoom">
        <IconButton small label="Zoom out" onClick={() => board.current?.zoomBy(1 / 1.4)}><Minus size={14} /></IconButton>
        <button type="button" title="Actual size" onClick={() => board.current?.zoomBy(1 / zoom)}>{Math.round(zoom * 100)}%</button>
        <IconButton small label="Zoom in" onClick={() => board.current?.zoomBy(1.4)}><Plus size={14} /></IconButton>
        <IconButton small label="Show everything" onClick={() => board.current?.fit()}><Maximize size={14} /></IconButton>
      </div>
      <canvas ref={map} className={cx('db-dia-map', card && 'aside', !model.cards.length && 'aside')} aria-hidden="true" />
      {busy && <p className="db-dia-busy" role="status"><RefreshCw size={14} className="spin" /> Arranging {plural(model.cards.length, 'table')}…</p>}
      {planner && !model.cards.length && planner.empty}
      {planner ? planner.side : card && <Details model={model} card={card} close={() => setActive(null)} goTo={goTo} open={() => openId(card.id)} />}
    </section>
  )
}

/** Every table, to jump to or hide. Also the way in for someone who can't see the drawing. */
function TableList({ model, hidden, setHidden, pick }: { model: Model; hidden: Set<string>; setHidden: (h: Set<string>) => void; pick: (id: string) => void }) {
  const [find, setFind] = useState('')
  const words = find.trim().toLowerCase()
  const list = useMemo(() => model.cards.filter(c => !words || c.title.toLowerCase().includes(words) || c.fields.some(f => f.name.toLowerCase() === words)).sort((a, b) => a.title.localeCompare(b.title)), [model, words])
  const loose = model.cards.filter((_, i) => !model.near[i].length).map(c => c.id)
  const toggle = (id: string) => { const next = new Set(hidden); if (!next.delete(id)) next.add(id); setHidden(next) }
  const looseHidden = loose.length > 0 && loose.every(id => hidden.has(id))
  return (
    <div className="db-dia-list">
      <SearchField size="s" autoFocus value={find} onChange={setFind} placeholder="Table, or a column’s name" aria-label="Find a table" onKeyDown={e => { if (e.key === 'Enter' && list[0]) { e.preventDefault(); pick(list[0].id) } }} />
      <ul className="edge-y">
        {list.slice(0, 300).map(c => <li key={c.id}><Checkbox aria-label={`Show ${c.title}`} checked={!hidden.has(c.id)} onChange={() => toggle(c.id)} /><button type="button" onClick={() => pick(c.id)}><span className="fade-end">{c.title}</span></button></li>)}
        {!list.length && <li className="db-dia-none">No table matches</li>}
        {list.length > 300 && <li className="db-dia-none">{(list.length - 300).toLocaleString()} more: type a name</li>}
      </ul>
      <footer>
        {hidden.size > 0 && <Button size="s" variant="ghost" icon={<Eye size={13} />} onClick={() => setHidden(new Set())}>Show all</Button>}
        {loose.length > 0 && loose.length < model.cards.length && !looseHidden && <Button size="s" variant="ghost" icon={<EyeOff size={13} />} onClick={() => setHidden(new Set([...hidden, ...loose]))}>Hide {loose.length} not tied to others</Button>}
      </footer>
    </div>
  )
}

function Details({ model, card, close, goTo, open }: { model: Model; card: Card; close: () => void; goTo: (id: string) => void; open: () => void }) {
  const i = model.index.get(card.id)!, out = model.ties.filter(t => t.to === i), into = model.ties.filter(t => t.from === i && t.to !== i)
  const { grip, style } = useSideWidth()
  return (
    <aside className="db-dia-side" aria-label={card.title} style={style}>
      {grip}
      <header><h3 title={card.title}>{card.title}</h3><IconButton small label="Close" onClick={close}><X size={14} /></IconButton></header>
      <div className="edge-y">
        {card.comment && <p className="muted">{card.comment}</p>}
        {out.length > 0 && <><h4 className="label">Points to</h4><ul>{out.map(t => <li key={t.id}><button type="button" onClick={() => goTo(model.cards[t.from].id)}><span>{t.column}</span><ArrowRight size={12} aria-hidden="true" /><strong>{model.cards[t.from].title}</strong></button></li>)}</ul></>}
        {into.length > 0 && <><h4 className="label">Used by</h4><ul>{into.map(t => <li key={t.id}><button type="button" onClick={() => goTo(model.cards[t.to].id)}><strong>{model.cards[t.to].title}</strong><span>{t.column}{t.many ? '' : ', one each'}</span></button></li>)}</ul></>}
        <h4 className="label">{plural(card.fields.length, 'column')}</h4>
        <dl>{card.fields.map(f => <div key={f.name}><dt>{f.name}</dt><dd>{f.type}{f.primary ? ' · key' : f.nullable ? ' · may be NULL' : ''}</dd></div>)}</dl>
      </div>
      <footer><Button size="s" block onClick={open}>Open table</Button></footer>
    </aside>
  )
}
