import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronsDownUp, ChevronsUpDown, FileCode2, Folder, Maximize, Maximize2, Minimize2, Minus, PanelRight, Plus, RefreshCw, Search, WandSparkles } from 'lucide-react'
import { folderName } from '@devflow/core/local/client'
import { plural } from '@devflow/kit/data/format'
import { setParams, useRoute } from '@devflow/kit/routing/router'
import { useUi } from '@devflow/kit/data/state'
import { Button, cx, IconButton, Popover, Portal, SearchField, Segmented } from '@devflow/ui'
import { Board } from '@devflow/kit/diagram/board'
import type { View } from '@devflow/kit/diagram/boardTypes'
import { read, write } from '@devflow/kit/diagram/Stage'
import type { Places } from '@devflow/core/diagram/model'
import { quick } from '@devflow/core/diagram/layout'
import { crowded, placeNew } from '@devflow/core/diagram/place'
import { affectedBy, allOpen, dirOf, glowOf, KIND_LABELS, kindOf, modelOf, nameOf, opened, openFor, settle, type CodeMap, type Kind } from './model'
import { FilePanel, FolderPanel, Overview } from './Panels'

/** The address has no empty values: "." stands for the project's own folder. */
const TOP = '.'
const pickFile = (path: string) => setParams({ file: path, dir: null, affects: null })
const pickFolder = (dir: string | null) => setParams({ file: null, dir: dir === null ? null : dir || TOP, affects: null })

export function MapView({ map, folder }: { map: CodeMap; folder: string }) {
  const [full, setFull] = useState(false), view = useRef<View | null>(null)
  const stage = <Stage {...{ map, folder, full, setFull, view }} />
  return full ? <Portal>{stage}</Portal> : stage
}

function Stage({ map: all, folder, full, setFull, view }: { map: CodeMap; folder: string; full: boolean; setFull: (on: boolean) => void; view: React.MutableRefObject<View | null> }) {
  const { params } = useRoute(), project = folderName(folder), key = `devflow-map:${folder}`
  const [open, setOpenNow] = useState<Set<string>>(() => new Set(read<string[]>(`${key}:open`) ?? []))
  const setOpen = (next: Set<string>) => { setOpenNow(next); write(`${key}:open`, [...next]) }
  const map = useMemo(() => opened(all, open), [all, open])
  const asked = params.get('file'), file = asked && map.files.has(asked) ? asked : null
  const askedDir = params.get('dir'), dir = file || !askedDir ? null : askedDir === TOP ? '' : askedDir, reaches = !!file && params.get('affects') === '1'
  const kinds = useMemo(() => [...new Set(map.doc.files.map(f => kindOf(f.role)))], [map])
  const kind = (kinds.find(k => k === params.get('kind')) ?? null) as Kind | null
  // A file that is picked shows, wherever it was picked: its folders open.
  useEffect(() => { if (file) { const next = openFor(all, open, file); if (next.size > open.size) setOpen(next) } }, [file, all]) // eslint-disable-line react-hooks/exhaustive-deps
  // Which folders there are, whatever is shown of them: only another set of them is arranged anew.
  const parts = map.folders.map(f => f.dir).join('\n'), shut = useMemo(() => modelOf(map, new Set(), null, project), [map.doc, parts, project]), model = useMemo(() => modelOf(map, open, kind, project), [map, open, kind, project])
  const reached = useMemo(() => (reaches ? affectedBy(map, file!) : []), [map, file, reaches])

  const canvas = useRef<HTMLCanvasElement>(null), small = useRef<HTMLCanvasElement>(null), board = useRef<Board | null>(null)
  const [zoom, setZoom] = useState(1), [busy, setBusy] = useState(true), places = useRef<Places | null>(null)
  const toggle = (id: string) => { const next = new Set(open); if (!next.delete(id)) next.add(id); setOpen(next) }
  // Beside a narrow map there is no room for what nobody asked for.
  const [details, setDetailsNow] = useState(() => innerWidth >= 900 && read<boolean>('devflow-map:details') !== false)
  const setDetails = (on: boolean) => { setDetailsNow(on); write('devflow-map:details', on) }
  // Places of folders that were taken apart are kept beside those of the whole ones, which come back as they were.
  const base = `${key}:places`, slot = map === all ? base : `${base}:apart`
  const now = useRef({ map, model, toggle, file, slot })
  now.current = { map, model, toggle, file, slot }
  /** All of it is to be shown once it is drawn: every folder opened or closed. */
  const whole = useRef(false)
  const every = useMemo(() => allOpen(all), [all]), allShown = [...every].every(d => open.has(d))
  const setAll = (next: Set<string>) => { whole.current = true; setOpen(next) }
  // What a pick from a list waits for: its folder may have to open first.
  const going = useRef<{ file: string } | { dir: string } | null>(null)

  useEffect(() => {
    const b = new Board(canvas.current!, small.current!, {
      select: (id, row) => (id === null ? pickFolder(null) : row ? pickFile(id ? `${id}/${row}` : row) : pickFolder(id)), open: id => now.current.toggle(id), zoom: setZoom, ready: () => {},
      moved: at => {
        // Only the one that was dragged has a new place; the others may stand aside for an open folder.
        const was = settle(now.current.model, places.current!)
        for (const [id, p] of Object.entries(at)) if (p[0] !== was[id]?.[0] || p[1] !== was[id]?.[1]) places.current![id] = p
        keep()
        b.update(now.current.model, settle(now.current.model, places.current!))
      },
    })
    board.current = b
    return () => { view.current = b.view; b.destroy(); board.current = null }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const stood = useRef('')
  const keep = () => write(now.current.slot, { parts: stood.current, places: places.current })
  const lay = async (fresh: boolean, live: () => boolean) => {
    const b = board.current!, saved = [now.current.slot, base].map(k => read<{ parts: string; places: Places }>(k)).find(s => s?.places && apart(s.parts ?? '', parts) < 4), first = !places.current
    // A folder taken apart makes another map; a file or two more don't.
    const had = !fresh && saved ? saved.places : {}
    if (crowded(shut, had) && shut.ties.length > TANGLED) { setBusy(false); places.current = quick(shut) } else if (crowded(shut, had)) {
      setBusy(true)
      try { places.current = await b.arrange(shut) } catch (e) { if (live()) useUi.getState().toast({ text: (e as Error).message, tone: 'error' }); places.current ??= placeNew(shut, had) }
      if (!live()) return
      setBusy(false)
    } else { setBusy(false); places.current = placeNew(shut, had) }
    stood.current = parts
    keep()
    const { model } = now.current, at = settle(model, places.current)
    if (first) b.show(model, at); else b.update(model, at)
    const anew = !Object.keys(had).length
    if (first && view.current) b.go(view.current, true); else if (first || anew || whole.current) b.fit(first)
    whole.current = false
    view.current = null
    // By now something else may be picked than when this began.
    marks.current()
    const to = going.current ?? (now.current.file && (first || anew) ? { file: now.current.file } : null)
    if (to) focus(to)
    going.current = null
  }
  const mark = () => {
    const b = board.current
    if (!b || !places.current) return
    if (file) b.mark(glowOf(map, model, new Set(reached.map(r => r.path)), file, reaches))
    else { b.mark(null); b.activate(dir) }
  }
  const marks = useRef(mark)
  marks.current = mark
  const focus = (to: { file: string } | { dir: string }) => {
    if ('dir' in to) return board.current?.focus(to.dir)
    const id = now.current.map.folderOf.get(to.file)!
    board.current?.focus(id, to.file.slice(id ? id.length + 1 : 0))
  }
  /** Goes there, once its folders have their places. */
  const goTo = (to: { file: string } | { dir: string }) => { if (stood.current === parts) focus(to); else going.current = to }
  useEffect(() => { let live = true; void lay(false, () => live); return () => { live = false } }, [shut]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // Of other folders: `lay` is at it.
    if (!places.current || stood.current !== parts) return
    board.current?.update(model, settle(model, places.current))
    if (whole.current) { whole.current = false; board.current?.fit() }
    if (going.current) { focus(going.current); going.current = null }
  }, [model]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(mark, [model, file, dir, reached]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!full) return
    const leave = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); setFull(false) } }
    addEventListener('keydown', leave)
    return () => removeEventListener('keydown', leave)
  }, [full, setFull])

  // From the list or the panel: also goes there. A click on the map stays where it is.
  const goFile = (path: string) => {
    setParams({ file: path, dir: null, affects: null, ...(kind && kindOf(map.files.get(path)!.role) !== kind ? { kind: null } : {}) })
    const next = openFor(all, open, path)
    if (next.size > open.size || (kind && kindOf(map.files.get(path)!.role) !== kind)) { going.current = { file: path }; setOpen(next) } else goTo({ file: path })
  }
  const goFolder = (id: string) => { pickFolder(id); goTo({ dir: id }) }
  const folderCard = dir === null ? undefined : map.folders.find(f => f.dir === dir)
  const side = !!file || !!folderCard || details, section = useRef<HTMLElement>(null)
  // The panel lies over the map's right side: what is shown, and the small map, stand left of it.
  useLayoutEffect(() => {
    const el = section.current!, panel = el.querySelector<HTMLElement>('.map-side')
    const measure = () => { const px = panel && panel.offsetWidth < el.clientWidth * 0.7 ? panel.offsetWidth + 12 : 0; el.style.setProperty('--beside', `${px}px`); board.current?.cover(px) }
    measure()
    if (!panel) return
    const ro = new ResizeObserver(measure)
    ro.observe(panel); ro.observe(el)
    return () => ro.disconnect()
  }, [side, file, folderCard?.dir])
  return (
    <section ref={section} className={cx('db-diagram map-stage', full && 'full')} aria-label="Map of the code">
      <canvas ref={canvas} tabIndex={0} role="img" aria-label={`${plural(model.cards.length, 'folder')} and what they import from each other. Arrow keys move, + and - zoom, 0 shows everything. The Find button lists all files.`} />
      <div className="db-dia-bar">
        <Popover label="Find a file or folder" placement="bottom-start" width="22rem" trigger={p => <Button size="s" icon={<Search size={14} />} {...p}>Find</Button>}>
          {close => <Finder map={map} project={project} file={p => { close(); goFile(p) }} folder={d => { close(); goFolder(d) }} />}
        </Popover>
        {kinds.length > 1 && <Segmented size="s" label="Which files" value={kind ?? 'all'} onChange={v => setParams({ kind: v === 'all' ? null : v })}
          options={[{ value: 'all', label: 'All' }, ...(['screen', 'server', 'data', 'test'] as const).filter(k => kinds.includes(k)).map(k => ({ value: k, label: <><i className="map-dot" data-kind={k} aria-hidden="true" />{KIND_LABELS[k]}</> }))]} />}
      </div>
      <div className="db-dia-tools">
        <Button size="s" variant="ghost" className="map-all" aria-label="Expand all folders" icon={<ChevronsUpDown size={14} />} disabled={allShown} onClick={() => setAll(every)}><span>Expand all</span></Button>
        <Button size="s" variant="ghost" className="map-all" aria-label="Collapse all folders" icon={<ChevronsDownUp size={14} />} disabled={!open.size} onClick={() => setAll(new Set())}><span>Collapse all</span></Button>
        <IconButton small label="Arrange again" onClick={() => { void lay(true, () => !!board.current) }}><WandSparkles size={14} /></IconButton>
        <IconButton small label={full ? 'Leave full screen' : 'Full screen'} onClick={() => setFull(!full)}>{full ? <Minimize2 size={14} /> : <Maximize2 size={14} />}</IconButton>
        <IconButton small label={details ? 'Hide the details' : 'Show the details'} aria-pressed={details} onClick={() => { setDetails(!details); if (details) pickFolder(null) }}><PanelRight size={14} /></IconButton>
      </div>
      <div className="db-dia-zoom">
        <IconButton small label="Zoom out" onClick={() => board.current?.zoomBy(1 / 1.4)}><Minus size={14} /></IconButton>
        <button type="button" aria-label="Actual size" onClick={() => board.current?.zoomBy(1 / zoom)}>{Math.round(zoom * 100)}%</button>
        <IconButton small label="Zoom in" onClick={() => board.current?.zoomBy(1.4)}><Plus size={14} /></IconButton>
        <IconButton small label="Show everything" onClick={() => board.current?.fit()}><Maximize size={14} /></IconButton>
      </div>
      <canvas ref={small} className="db-dia-map" aria-hidden="true" />
      {busy && <p className="db-dia-busy" role="status"><RefreshCw size={14} className="spin" /> Arranging {plural(shut.cards.length, 'folder')}…</p>}
      {file ? <FilePanel key={file} map={map} folder={folder} path={file} reached={reaches ? reached : null} go={goFile} close={() => pickFolder(null)} />
        : folderCard ? <FolderPanel key={folderCard.dir} map={map} dir={folderCard.dir} project={project} open={open.has(folderCard.dir)} deep={folderCard.deep} within={[...open].filter(d => d && folderCard.dir.startsWith(`${d}/`) && !map.folders.some(f => f.dir === d && f.deep)).sort((a, b) => b.length - a.length)[0]} fold={d => { toggle(d); pickFolder(d) }} toggle={() => toggle(folderCard.dir)} go={goFile} goFolder={goFolder} close={() => pickFolder(null)} />
        : details && <Overview map={all} project={project} kind={kind} pick={k => setParams({ kind: k })} go={goFile} close={() => setDetails(false)} />}
    </section>
  )
}

/** How many folders are in one of two lists only. */
const apart = (a: string, b: string) => { const x = new Set(a.split('\n')), y = new Set(b.split('\n')); return [...x].filter(d => !y.has(d)).length + [...y].filter(d => !x.has(d)).length }

const MOST = 80
/** ELK takes most of a minute from some 300 ties on, for a strip too long to read: more than this many are placed at once. */
const TANGLED = 120
/** Every folder and file, to jump to. Also the way in for someone who can't see the drawing. */
function Finder({ map, project, file, folder }: { map: CodeMap; project: string; file: (path: string) => void; folder: (dir: string) => void }) {
  const [find, setFind] = useState(''), words = find.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const hits = <T,>(all: readonly T[], text: (x: T) => string) => (words.length ? all.filter(x => { const t = text(x).toLowerCase(); return words.every(w => t.includes(w)) }) : all)
  // A folder that is asked for by its own name comes before all that is in it.
  const typed = find.trim().toLowerCase().replace(/\/$/, ''), called = (f: { dir: string }) => !!typed && (f.dir || project).toLowerCase().endsWith(typed)
  const folders = [...hits(map.folders, f => f.dir || project)].sort((a, b) => Number(called(b)) - Number(called(a))), named = folders.filter(called)
  // Its own name counts more than the folders it is in.
  const files = words.length ? [...hits(map.doc.files, f => f.path)].sort((a, b) => Number(nameOf(b.path).toLowerCase().includes(words[0])) - Number(nameOf(a.path).toLowerCase().includes(words[0]))) : []
  const first = named[0] ? () => folder(named[0].dir) : files[0] && nameOf(files[0].path).toLowerCase().includes(words[0]) ? () => file(files[0].path) : folders[0] ? () => folder(folders[0].dir) : files[0] ? () => file(files[0].path) : null
  const row = (f: { dir: string; files: readonly string[] }) => <li key={`d:${f.dir}`}><button type="button" onClick={() => folder(f.dir)}><Folder size={14} aria-hidden="true" /><span>{f.dir || project}<small>{plural(f.files.length, 'file')}</small></span></button></li>
  return (
    <div className="db-dia-list map-find">
      <SearchField size="s" autoFocus value={find} onChange={setFind} placeholder="File or folder" aria-label="Find a file or folder" onKeyDown={e => { if (e.key === 'Enter' && first) { e.preventDefault(); first() } }} />
      <ul className="edge-y">
        {named.map(row)}
        {files.slice(0, MOST).map(f => <li key={f.path}><button type="button" onClick={() => file(f.path)}><FileCode2 size={14} aria-hidden="true" /><span>{nameOf(f.path)}<small>{dirOf(f.path) || project}</small></span></button></li>)}
        {files.length > MOST && <li className="db-dia-none">{(files.length - MOST).toLocaleString()} more files: type more of the name</li>}
        {folders.slice(named.length).map(row)}
        {!files.length && !folders.length && <li className="db-dia-none">Nothing is called “{find.trim()}”</li>}
      </ul>
    </div>
  )
}

