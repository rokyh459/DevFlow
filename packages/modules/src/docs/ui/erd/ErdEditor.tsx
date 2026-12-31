import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ChevronDown, Code2, Columns2, Copy, Database, Download, FileCode2, ListTodo, Maximize2, Minimize2, Plus, TriangleAlert, Workflow } from 'lucide-react'
import { addTable, applyEdits, connect, freeName, mergeErd, type Edit } from '@devflow/core/erd/edit'
import { placesOf } from '@devflow/core/erd/block'
import { ERD_STARTER } from '@devflow/core/erd/outline'
import { parseErd, type Erd } from '@devflow/core/erd/parse'
import type { Doc } from '@devflow/core/model/schemas'
import { download, plural } from '@devflow/kit/data/format'
import { useUi } from '@devflow/kit/data/state'
import { Button, EmptyState, IconButton, Menu, Segmented, cx } from '@devflow/ui'
import type { Board } from '@devflow/kit/diagram/board'
import type { View } from '@devflow/kit/diagram/boardTypes'
import { Stage, read, write } from '@devflow/kit/diagram/Stage'
import type { Mode, Places } from '@devflow/core/diagram/model'
import { placeNew } from '@devflow/core/diagram/place'
import { ErdCode, type CodeHandle } from './ErdCode'
import { modelOfErd } from '@devflow/core/erd/model'
import { TablePanel } from './TablePanel'
import { isOn } from '@devflow/core/modules/flags'
import { openFromDatabase, openSql, openTasks } from './windows'
import './erd.css'

type Show = 'code' | 'both' | 'canvas'
const TYPING = 140
/** With an empty line at the end to go on writing in: the doc keeps the text without it. */
const open = (text: string) => (text && !text.endsWith('\n') ? `${text}\n` : text)
const same = (a: Places, b: Places) => { const x = Object.keys(a); return x.length === Object.keys(b).length && x.every(k => a[k][0] === b[k]?.[0] && a[k][1] === b[k]?.[1]) }

export interface PlannerProps {
  /** The doc it is in: for its name, and for where its tasks go. */
  doc: Pick<Doc, 'id' | 'title' | 'projectId'>; /** Which of the doc's diagrams. */ nth: number; text: string; places: Places
  /** Every change, for the doc to keep. */ onChange: (text: string, places: Places) => void; onClose: () => void
  /** Over the whole page, or in its place in the doc. */ full: boolean; onFull: (full: boolean) => void
}

/**
 * An ER diagram of a doc, over the whole page or in its place in the doc: its text on the left, drawn on the right, and both can be worked on. The text
 * is what counts; what is done on the canvas is written into it (core/erd/edit.ts). The doc keeps it and saves it.
 */
export default function ErdEditor({ doc, nth, text: kept, places: given, onChange, onClose, full, onFull }: PlannerProps) {
  const text = open(kept)
  const at = `devflow-erd:${doc.id}${nth ? `:${nth}` : ''}`
  const [initial] = useState(text)
  const code = useRef<CodeHandle | null>(null), board = useRef<Board | null>(null), view = useRef<View | null>(null)
  /** What is drawn: the text a moment ago while it is typed, or at once when it was changed any other way. */
  const [shown, setShown] = useState(initial)
  const [places, setPlaces] = useState<Places>(given)
  const [mode, setMode] = useState<Mode>(() => read<Mode>(`${at}:mode`) ?? 'all')
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [active, setActive] = useState<string | null>(null)
  const erd = useMemo(() => parseErd(shown), [shown])
  const whole = useMemo(() => modelOfErd(erd, 'all'), [erd]), model = useMemo(() => (mode === 'all' ? whole : modelOfErd(erd, mode)), [erd, whole, mode])

  /* ── Handing it to the doc: the text and the places together ── */
  const last = useRef(initial), placesNow = useRef(places), told = useRef({ text, places: given }), call = useRef({ onChange, onClose })
  call.current = { onChange, onClose }
  const tell = useCallback(() => {
    const now = { text: last.current, places: placesOf(last.current, placesNow.current) }
    if (now.text === told.current.text && same(now.places, told.current.places)) return
    told.current = now
    call.current.onChange(now.text, now.places)
  }, [])
  // Changed somewhere else (an agent, another tab, an undo in the doc): taken in. What comes back from here is no change.
  useEffect(() => {
    if (text === told.current.text && same(given, told.current.places)) return
    told.current = { text, places: given }
    placesNow.current = given
    setPlaces(given)
    if (text === last.current) return
    clearTimeout(typing.current)
    last.current = text
    code.current?.take(text)
    draw(text)
  }, [text, given]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ── Changes ── */
  const typing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), order = useRef(erd.tables.map(t => t.name))
  useEffect(() => () => { clearTimeout(typing.current); tell() }, [tell])
  const put = useCallback((next: Places, byHand: boolean) => {
    placesNow.current = { ...placesNow.current, ...next }
    setPlaces(placesNow.current)
    // Only looked at, nothing is kept; once something was changed, the picture in the doc has to match.
    if (byHand || last.current !== initial) tell()
  }, [tell, initial])
  const draw = useCallback((text: string) => {
    // One name went and one came in its place: the same table, called something else.
    const names = parseErd(text).tables.map(t => t.name), was = order.current
    const gone = was.filter(n => !names.includes(n)), come = names.filter(n => !was.includes(n))
    if (gone.length === 1 && come.length === 1 && was.indexOf(gone[0]) === names.indexOf(come[0])) {
      const spot = placesNow.current[gone[0]]
      if (spot && !placesNow.current[come[0]]) { placesNow.current = { ...placesNow.current, [come[0]]: spot }; setPlaces(placesNow.current) }
      setActive(a => (a === gone[0] ? come[0] : a))
    }
    order.current = names
    setShown(text)
  }, [])
  const changed = useCallback((text: string, typed: boolean) => {
    if (text === last.current) return
    last.current = text
    clearTimeout(typing.current)
    const go = () => { draw(text); tell() }
    if (typed) typing.current = setTimeout(go, TYPING); else go()
  }, [draw, tell])
  /** A change made on the canvas or beside it, from the text as it is this moment. */
  const change = useCallback((make: (text: string, erd: Erd) => Edit[]) => { const text = last.current, edits = make(text, parseErd(text)); code.current?.apply(edits); return edits.length > 0 }, [])
  const add = useCallback((spot?: [number, number]) => {
    let name = 'table'
    change((text, now) => {
      name = freeName(now.byName, 'new_table')
      const edits = addTable(text, now, name, [{ name: 'id', type: 'uuid', pk: true }]), middle = board.current?.middle()
      const next = modelOfErd(parseErd(applyEdits(text, edits)), 'all')
      put(placeNew(next, placesNow.current, spot ?? (middle && [Math.round(middle[0] - 132), Math.round(middle[1] - 60)])), false)
      return edits
    })
    setActive(name)
  }, [change, put])
  const databases = isOn('data.databases')
  const bringIn = () => openFromDatabase({ title: 'Bring in tables from a database', submit: 'Bring in', onPick: async text => {
    const next = erd.tables.length ? mergeErd(last.current, text) : text
    code.current?.apply([{ from: 0, to: last.current.length, insert: next }])
    useUi.getState().toast({ text: `Brought in ${plural(parseErd(text).tables.length, 'table')}` })
  } })

  /* ── What is on screen ── */
  const frame = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState(false)
  const [wish, setWish] = useState<Show>(() => read<Show>('devflow-erd:show') ?? 'both'), [share, setShare] = useState(() => read<number>('devflow-erd:share') ?? 36)
  const show: Show = narrow && wish === 'both' ? 'canvas' : wish
  useEffect(() => { const o = new ResizeObserver(([e]) => setNarrow(e.contentRect.width < 720)); o.observe(frame.current!); return () => o.disconnect() }, [])
  const choose = (s: Show) => { setWish(s); write('devflow-erd:show', s) }
  const resize = (n: number) => { const v = Math.min(70, Math.max(20, n)); setShare(v); write('devflow-erd:share', v) }
  const pick = (id: string | null) => { setActive(id); const t = id !== null && parseErd(last.current).byName.get(id); if (t && !t.implied && show === 'both') code.current?.show(t.nameAt.from) }
  const toCode = (from: number) => { if (show === 'canvas') choose(narrow ? 'code' : 'both'); requestAnimationFrame(() => code.current?.show(from, true)) }
  const errors = erd.problems.filter(p => p.level === 'error')
  const table = active === null ? undefined : erd.byName.get(active)
  const savePicture = async () => { try { download(`${doc.title}.png`, await board.current!.png(), 'image/png') } catch (e) { useUi.getState().toast({ text: (e as Error).message, tone: 'error' }) } }
  const more = (v: string) => {
    if (v === 'database') bringIn()
    else if (v === 'tasks') openTasks(doc, last.current)
    else if (v === 'sql') openSql(doc, last.current)
    else if (v === 'png') void savePicture()
    else if (v === 'copy') void navigator.clipboard.writeText(last.current).then(() => useUi.getState().toast({ text: 'Copied' }))
  }
  const close = () => { tell(); onClose() }
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.focus({ preventScroll: true }) }, [full])
  const keys = (e: React.KeyboardEvent) => {
    // A menu or window opened from here has its own keys.
    if (!box.current!.contains(e.target as Node) || (e.key === 'Escape' && box.current!.querySelector('[aria-haspopup][aria-expanded="true"]'))) return
    const typing = !!(e.target as Element).closest('.cm-editor, input'), mod = e.metaKey || e.ctrlKey
    // One undo for both sides, also when the canvas has the keyboard. The page's own shortcuts don't hear what is pressed here.
    if (mod && !typing && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) code.current?.redo(); else code.current?.undo() }
    else if (e.key === 'Escape' && !typing && !e.defaultPrevented) { e.preventDefault(); if (active !== null) setActive(null); else close() }
    e.stopPropagation(); e.nativeEvent.stopImmediatePropagation()
  }
  return (
    <div ref={box} className={cx('erd-page', !full && 'in-doc')} role="dialog" aria-modal={full} aria-label={`ER diagram in ${doc.title}`} tabIndex={-1} onKeyDown={keys}>
    <div ref={frame} className={cx('erd', `show-${show}`)} data-testid="erd">
      <div className="erd-bar">
        {full && <IconButton small label="Back to the doc" onClick={close}><ArrowLeft size={16} /></IconButton>}
        {full && !narrow && <strong className="erd-of">{doc.title}</strong>}
        <Segmented size="s" label="What to show" value={show} onChange={choose} options={[
          { value: 'code', label: 'Code', icon: <Code2 size={14} /> }, ...(narrow ? [] : [{ value: 'both' as const, label: 'Both', icon: <Columns2 size={14} /> }]), { value: 'canvas', label: 'Diagram', icon: <Workflow size={14} /> }]} />
        <span className="erd-bar-gap" />
        {!narrow && <>{databases && <Button size="s" icon={<Database size={14} />} onClick={bringIn}>From a database</Button>}
          <Button size="s" icon={<ListTodo size={14} />} disabled={!erd.tables.length} onClick={() => openTasks(doc, last.current)}>Make tasks</Button></>}
        <Menu label={narrow ? 'More' : 'Export'} placement="bottom-end" onPick={more} items={[
          ...(narrow ? [...(databases ? [{ value: 'database', label: 'From a database…', icon: <Database size={14} /> }] : []), { value: 'tasks', label: 'Make tasks…', icon: <ListTodo size={14} />, disabled: !erd.tables.length }, 'divider' as const] : []),
          { value: 'sql', label: 'SQL…', icon: <FileCode2 size={14} /> }, { value: 'png', label: 'Picture (PNG)', icon: <Download size={14} />, disabled: show === 'code' || !erd.tables.length }, { value: 'copy', label: 'Copy as text', icon: <Copy size={14} /> },
        ]} trigger={p => <Button size="s" iconRight={<ChevronDown size={13} />} {...p}>{narrow ? 'More' : 'Export'}</Button>} />
        <IconButton small label={full ? 'Minimize into the doc' : 'Full screen'} onClick={() => { tell(); onFull(!full) }}>{full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</IconButton>
        {!(full && narrow) && <Button size="s" variant="primary" onClick={close}>Done</Button>}
      </div>
      <div className="erd-panes" style={{ '--share': `${share}%` } as React.CSSProperties}>
        <section className="erd-text" aria-label="Code">
          <ErdCode inDoc={!full} initial={initial} problems={erd.problems} handle={code} onChange={changed} onSave={tell}
            onAt={pos => board.current?.point(pos === null ? null : parseErd(last.current).tables.find(t => !t.implied && pos >= t.at.from && pos <= t.at.to)?.name ?? null)} />
          {errors.length > 0 && <button type="button" className="erd-problem" onClick={() => toCode(errors[0].from)}><TriangleAlert size={14} aria-hidden="true" /><span>Line {errors[0].line}: {errors[0].message}</span>{errors.length > 1 && <em>{errors.length - 1} more</em>}</button>}
        </section>
        {show === 'both' && <Divider share={share} onChange={resize} />}
        {show !== 'code' && <Stage {...{ model, mode, at, hidden, setHidden, view, active }} left={null} name={doc.title} setActive={pick}
          setMode={m => { setMode(m); write(`${at}:mode`, m) }} open={t => { const x = erd.byName.get(t.table); if (x && !x.implied) toCode(x.nameAt.from) }}
          planner={{
            places, whole, board, placed: put,
            edit: { add: (x, y) => add([Math.round(x), Math.round(y)]), relate: (a, b) => void change((text, now) => connect(text, now, { table: a.id, column: a.column }, { table: b.id, column: b.column })) },
            tools: <Button size="s" icon={<Plus size={14} />} aria-label="Add table" onClick={() => add()}>{narrow ? null : 'Add table'}</Button>,
            empty: <div className="erd-empty"><EmptyState compact art="link" title="No tables yet" actions={<><Button size="s" onClick={() => code.current?.apply([{ from: 0, to: last.current.length, insert: ERD_STARTER }])}>Start from an example</Button>{databases && <Button size="s" onClick={bringIn}>From a database</Button>}</>}>Double-click to add one, or write it in the code.</EmptyState></div>,
            side: table && <TablePanel key={table.name} erd={erd} table={table} change={change} close={() => setActive(null)} goTo={id => { pick(id); board.current?.focus(id) }} toCode={() => toCode(table.implied ? 0 : table.nameAt.from)} />,
          }} />}
      </div>
    </div>
    </div>
  )
}

/** Between the two panes: dragged, or moved with the arrow keys. */
function Divider({ share, onChange }: { share: number; onChange: (share: number) => void }) {
  const drag = (e: React.PointerEvent) => { if (!(e.buttons & 1)) return; const r = e.currentTarget.parentElement!.getBoundingClientRect(); onChange(((e.clientX - r.left) / r.width) * 100) }
  return <div className="erd-divider" role="separator" tabIndex={0} aria-orientation="vertical" aria-label="Width of the code" aria-valuenow={Math.round(share)} aria-valuemin={20} aria-valuemax={70}
    onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId) }} onPointerMove={drag} onDoubleClick={() => onChange(36)}
    onKeyDown={e => { const by = e.key === 'ArrowLeft' ? -2 : e.key === 'ArrowRight' ? 2 : 0; if (by) { e.preventDefault(); onChange(share + by) } }} />
}
