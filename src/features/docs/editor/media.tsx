import { createContext, useContext, useEffect, useMemo, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { Node, mergeAttributes } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { Image } from '@tiptap/extension-image'
import { ChevronDown, RotateCcw, Github, HardDrive, Image as ImageIcon, Images, Link2, Loader2, Video as VideoIcon, Globe, Play, Maximize2, X } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../../database/db'
import { act } from '../../../app/hooks'
import { keptIn, storeOf } from '../../../core/model/store'
import { FileMenu, STORES } from './fileMenu'
import { replaceNode } from './fileChip'
import type { Doc } from '../../../core/model/schemas'
import { base64ToBytes } from '../../../core/github/client'
import { embedOf, heightOf, widthOf } from '../../../core/docs/embed'
import { allowYoutube, youtubeReady } from '../../../core/docs/youtube'
import { loadFromGoogle, type FileStore } from '../../../core/google/files'
import { driveDownload, type DriveFile } from '../../../core/google/api'
import { pickFromPhotos } from '../../../core/google/photos'
import { webPicture } from '../../../core/media/picture'
import { MAX_FILE_BYTES } from '../../../core/actions/entities'
import { connectServices, useFileStore, useGoogle } from '../../../app/google'
import { useUi } from '../../../app/state'
import { download, fileSize } from '../../../app/format'
import { VideoPlayer } from '../MediaPlayer'
import { attachFiles, useAddPhotos } from '../Docs'
import { pickFromDrive } from '../../google/PickDrive'
import { LiveContext } from './context'
import { isDrawing } from '../../../core/drawing/scene'
import { mountBoard, warmDrawing } from '../drawing/open'
import { keepDrawing, svgData } from '../drawing/save'

/**
 * Pictures, videos and embedded pages in a doc. Each starts as a card that asks for it (a file from this computer, or a
 * link, or one from Google Drive or Google Photos), then shows it at the width you drag it to. Files are attached to the project like any other: a video to the
 * GitHub backup or to Google Drive, as you choose.
 */

/** The doc being written, for where its files go. */
export const DocContext = createContext<Pick<Doc, 'id' | 'title' | 'projectId' | 'folderId'> | null>(null)
/** Says that a new drawing was kept as this file, so the doc is saved with it at once, also when the doc was left already. */
export const DrawnContext = createContext<(id: string) => Promise<void>>(async () => {})

export const toast = (text: string) => useUi.getState().toast({ text, tone: 'error' })

/** A block's width, dragged from either side; an embed's height from the bottom. Centred, in steps of 5%. */
function Resizable({ width, height, onSize, children, selected }: { width: number | null; height?: number | null; onSize: (s: { width?: number | null; height?: number }) => void; children: ReactNode; selected?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [live, setLive] = useState<{ width: number | null; height?: number } | null>(null)
  const drag = (axis: 'x' | 'y') => (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation()
    const el = box.current!, column = el.parentElement!.getBoundingClientRect(), start = el.getBoundingClientRect()
    const centre = start.left + start.width / 2
    // An embed's height is its page's, without the bar above it.
    const page = (el.querySelector('iframe, .ed-yt') ?? el).getBoundingClientRect().height
    let next: { width: number | null; height?: number } = { width }
    const move = (ev: PointerEvent) => {
      if (axis === 'x') {
        const pct = Math.round(((Math.abs(ev.clientX - centre) * 2) / column.width) * 20) * 5
        next = { width: pct >= 100 ? null : Math.max(20, pct) }
      } else next = { width, height: Math.max(160, Math.min(1200, Math.round(page + ev.clientY - e.clientY))) }
      setLive(next)
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); setLive(null); onSize(next) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const w = live ? live.width : width, h = live?.height ?? height
  return (
    <div ref={box} className="ed-resize" data-resizing={live ? '' : undefined} data-selected={selected || undefined} style={{ width: w ? `${w}%` : undefined, ['--h' as string]: h ? `${h}px` : undefined }}>
      {children}
      <span className="ed-grab left" contentEditable={false} onPointerDown={drag('x')} aria-hidden />
      <span className="ed-grab right" contentEditable={false} onPointerDown={drag('x')} aria-hidden />
      {height !== undefined && <span className="ed-grab bottom" contentEditable={false} onPointerDown={drag('y')} aria-hidden />}
      {live && <span className="ed-size" contentEditable={false}>{live.height && axisY(live) ? `${live.height}px` : `${live.width ?? 100}%`}</span>}
    </div>
  )
}
const axisY = (s: { height?: number }) => s.height !== undefined

/** A place the block's picture or video can come from. */
export interface Source { icon: ReactNode; label: string; hint: string; run: () => void }
export interface SourceGroup { title: string; sources: Source[] }
/** What is going on instead of the choice, and how to stop it when it can be. */
export interface Working { text: string; stop?: () => void }

/** Asks for what the block shows: the places it can come from side by side, in groups, then a link. While it is coming, only that. */
export function Ask({ icon, title, groups, working, link, onLink, linkHint, onRemove }: {
  icon: ReactNode; title: string; groups?: SourceGroup[]; working?: Working | null
  /** Without it, there is no link to paste. */ link?: string; onLink?: (url: string) => void; linkHint?: string; onRemove: () => void
}) {
  const [text, setText] = useState('')
  return (
    <div className="ed-ask" contentEditable={false}>
      <div className="ed-ask-head">
        <p className="ed-ask-title">{icon}{title}</p>
        {!working && <button type="button" className="ed-ask-x" aria-label="Remove this block" title="Remove this block" onClick={onRemove}><X size={16} /></button>}
      </div>
      {working ? (
        <div className="ed-ask-working" role="status"><Loader2 size={16} className="spin" aria-hidden /><span>{working.text}</span>
          {working.stop && <button type="button" className="ed-ask-btn" onClick={working.stop}>Stop</button>}</div>
      ) : <>
        {groups?.map(g => (
          <div key={g.title} className="ed-ask-group" role="group" aria-label={g.title}>
            <p className="ed-ask-label" aria-hidden>{g.title}</p>
            <div className="ed-ask-sources" style={{ ['--n' as string]: g.sources.length }}>{g.sources.map(s => (
              <button key={s.label} type="button" className="ed-ask-source" onClick={s.run}>
                <span className="ed-ask-icon" aria-hidden>{s.icon}</span>
                <span className="ed-ask-text"><strong>{s.label}</strong><span>{s.hint}</span></span>
              </button>
            ))}</div>
          </div>
        ))}
        {link && <form className="ed-ask-link" onSubmit={e => { e.preventDefault(); if (text.trim()) onLink?.(text.trim()) }}>
          <Link2 size={14} aria-hidden />
          <input value={text} onChange={e => setText(e.target.value)} placeholder={link} aria-label={link} />
          <button type="submit" disabled={!text.trim()}>{linkHint}</button>
        </form>}
      </>}
    </div>
  )
}

/** Picks files from this computer; `accept` as for an input. Call `open` from a click. */
export function usePicker(accept: string, onFiles: (files: File[]) => void, multiple = false) {
  const input = useRef<HTMLInputElement>(null)
  const el = <input ref={input} type="file" accept={accept} multiple={multiple} hidden onChange={e => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) onFiles(f) }} />
  return { el, open: () => input.current?.click() }
}

const MAX_VIDEO = 1024 * 1024 * 1024

/**
 * Every place a picture or video can come from: this computer, kept in the GitHub backup, Google Drive or Google Photos,
 * or one that is already in Drive or Photos, copied into the project. A service that isn't connected is asked for first.
 * Picked a video in a picture block, or the other way round: the block becomes that kind.
 */
function useSources(media: 'image' | 'video', { node, updateAttributes, editor, getPos }: Pick<ReactNodeViewProps, 'node' | 'updateAttributes' | 'getPos'> & { editor: Editor }) {
  const doc = useContext(DocContext)
  const google = useGoogle()
  // Where a video picked in Google goes: where files go by default. Pictures are small, and stay with the doc.
  const usual = useFileStore()
  const place = { projectId: doc?.projectId ?? null, folderId: doc?.folderId ?? null }
  const [busy, setBusy] = useState<string | null>(null)
  const [waiting, setWaiting] = useState(false)
  const stop = useRef<AbortController | null>(null)
  // The block is gone, or the doc closed: nobody is waiting for the pick any more.
  useEffect(() => () => stop.current?.abort(), [])

  const show = (made: Doc, type: 'image' | 'video') => {
    const src = `file:${made.id}`
    if (type === node.type.name) return updateAttributes({ src })
    const at = getPos()
    if (at !== undefined) editor.chain().insertContentAt({ from: at, to: at + node.nodeSize }, { type, attrs: { src } }).run()
  }
  const what = media === 'image' ? 'picture' : 'video'
  // From this computer. A picture too big to keep is made smaller here, a video always is.
  const into = useRef<FileStore>('github')
  const picker = usePicker(`${media}/*`, async ([f]) => {
    if (media === 'video' && f.size > MAX_VIDEO) return toast(`${f.name} is ${fileSize(f.size)}, too big to compress here.`)
    setBusy(media === 'video' ? 'Making the video smaller and adding it…' : 'Adding the picture…')
    try {
      const [made] = await attachFiles(place, [media === 'image' ? await webPicture(f, MAX_FILE_BYTES) : f], into.current, undefined, undefined, undefined, { embed: true })
      if (made) show(made, media)
    } catch (e) { toast((e as Error).message) } finally { setBusy(null) }
  })
  const uploadTo = async (store: FileStore) => {
    const had = store === 'github' || !!google?.services.includes('drive')
    if (!had && !await connectServices(['drive'])) return
    into.current = store
    // Chrome opens a file window only right after a click, and Google's window may have come in between.
    if (had || navigator.userActivation?.isActive) picker.open()
    else useUi.getState().toast({ text: `Google Drive is ready. Choose it once more to pick the ${what}.` })
  }
  const upload = useAddPhotos(place, { accept: `${media}/*`, onAdded: made => show(made, media) })
  const work = async (from: 'drive' | 'photos', get: () => Promise<File | undefined>) => {
    setBusy(`Adding the ${what} from Google ${from === 'drive' ? 'Drive' : 'Photos'}…`)
    try {
      const got = await get()
      if (!got) return
      const video = got.type.startsWith('video/')
      if (!video && !got.type.startsWith('image/')) return toast(`${got.name} isn’t a picture or a video.`)
      const file = video ? got : await webPicture(got, MAX_FILE_BYTES)
      const [made] = await attachFiles(place, [file], video ? usual : 'github', from === 'photos' ? 'photos' : undefined, undefined, undefined, { embed: true })
      if (made) show(made, video ? 'video' : 'image')
    } catch (e) {
      const { name, code, message } = e as Error & { code?: string }
      if (name !== 'AbortError') useUi.getState().toast({ text: message, tone: code === 'cancelled' ? undefined : 'error' })
    } finally { setBusy(null); setWaiting(false) }
  }
  const ready = async (service: 'drive' | 'photos') => !!google?.services.includes(service) || connectServices([service])
  const fromDrive = async () => {
    if (!await ready('drive')) return
    pickFromDrive(media, (f: DriveFile) => void work('drive', async () => {
      if (Number(f.size ?? 0) > MAX_VIDEO) throw new Error(`${f.name} is ${fileSize(Number(f.size))}, too big to bring in here.`)
      return new File([await driveDownload(f.id) as BlobPart], f.name, { type: f.mimeType })
    }))
  }
  const fromPhotos = async () => {
    if (!await ready('photos')) return
    const going = stop.current = new AbortController()
    void work('photos', async () => (await pickFromPhotos({ forDoc: true, signal: going.signal, onWaiting: () => setWaiting(true), onProgress: () => setWaiting(false) }))[0])
  }
  const on = (service: 'drive' | 'photos', hint: string, not: string) => (google?.services.includes(service) ? hint : not)
  const groups: SourceGroup[] = [
    { title: 'Upload from this computer to', sources: [
      { icon: <Github size={18} />, label: 'GitHub backup', hint: 'With the rest of your DevFlow', run: () => void uploadTo('github') },
      { icon: <HardDrive size={18} />, label: 'Google Drive', hint: on('drive', 'In its DevFlow folder', 'Connect it to keep it there'), run: () => void uploadTo('drive') },
      { icon: <Images size={18} />, label: 'Google Photos', hint: on('photos', 'With your own photos', 'Connect it to keep it there'), run: () => void upload.choose() },
    ] },
    { title: 'Or pick one from', sources: [
      { icon: <HardDrive size={18} />, label: 'Google Drive', hint: on('drive', `A ${what} you have there`, 'Connect it to pick one'), run: () => void fromDrive() },
      { icon: <Images size={18} />, label: 'Google Photos', hint: on('photos', media === 'image' ? 'One of your photos' : 'One of your videos', 'Connect it to pick one'), run: () => void fromPhotos() },
    ] },
  ]
  const working: Working | null = waiting ? { text: `Pick a ${what} in the Google Photos tab, then press Done there.`, stop: () => stop.current?.abort() }
    : upload.busy ? { text: `Adding the ${what} to Google Photos…` } : busy ? { text: busy } : null
  return { groups, working, pickers: <>{picker.el}{upload.picker}</> }
}

/** An attached file's bytes as an address the page can show, fetched from Google first when it is kept there. */
function useFileUrl(src: string) {
  const live = useContext(LiveContext)
  const id = /^file:([\w-]+)$/.exec(src)?.[1]
  const found = id ? live?.files.get(id) : undefined
  const [fetching, setFetching] = useState<'no' | 'yes' | 'failed'>('no')
  const url = useMemo(() => {
    if (!found?.doc.file) return null
    const bin = atob(found.data), bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return URL.createObjectURL(new Blob([bytes], { type: found.doc.file.mime }))
  }, [found?.data, found?.doc.file?.mime])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  // Kept in Google Drive or Photos and not on this computer: it can be fetched from there.
  const [away, setAway] = useState(false)
  // In Trash, from where it can come back.
  const trashed = useLiveQuery(async () => (id && !found ? !!(await db.docs.get(id))?.deletedAt : false), [id, !found])
  useEffect(() => {
    if (!id || found) return setAway(false)
    let on = true
    void db.docs.get(id).then(d => { if (on) setAway(!!d && !d.deletedAt && ['drive', 'photos'].includes(d.file?.store ?? '')) })
    return () => { on = false }
  }, [id, !found]) // eslint-disable-line react-hooks/exhaustive-deps
  const restore = () => id && act('doc.restore', { id })
  const fetchIt = async () => {
    const { db } = await import('../../../database/db')
    const doc = id ? await db.docs.get(id) : undefined
    if (!doc) return
    setFetching('yes')
    try { await loadFromGoogle(doc); setFetching('no') } catch (e) { setFetching('failed'); toast((e as Error).message) }
  }
  return { id, url: id ? url : src || null, missing: !!id && !found, trashed: !!trashed, restore, away, fetching, fetchIt, data: found?.data ?? null, file: found?.doc.file ?? null }
}

/**
 * Where an attached picture or video is kept, on it: always there as a small icon, named when pointed at. A click shows the file's menu, to move it to the GitHub backup,
 * Google Drive or Google Photos, show it as a file instead, download it or take it out.
 */
function Kept({ src, shown, editor, getPos, node, deleteNode }: { src: string; shown: 'image' | 'video' } & Pick<ReactNodeViewProps, 'getPos' | 'node' | 'deleteNode'> & { editor: Editor }) {
  const id = /^file:([\w-]+)$/.exec(src)?.[1]
  const doc = useLiveQuery(async () => (id ? (await db.docs.get(id)) ?? null : null), [id])
  if (!doc?.file || doc.deletedAt) return null
  const store = STORES[storeOf(doc)]
  const asChip = () => {
    const at = getPos()
    if (at !== undefined) replaceNode(editor, at, node.nodeSize, [{ type: 'paragraph', content: [{ type: 'fileChip', attrs: { src, name: doc.file?.name ?? doc.title } }] }])
  }
  return (
    <span className="ed-media-kept" contentEditable={false}>
      <FileMenu doc={doc} shown={shown} onShow={editor.schema.nodes.fileChip ? asChip : undefined} onRemove={() => deleteNode()}
        trigger={p => <button type="button" className="ed-media-action" aria-label={`${keptIn(doc)}: more`} title={`${keptIn(doc)}. Click to move it or for more`} onMouseDown={e => e.preventDefault()} {...p}>
          {store.icon}<span>{store.label}</span><ChevronDown size={13} aria-hidden />
        </button>} />
    </span>
  )
}

/* ─────────── Picture ─────────── */

/** Where a live drawing stands in the doc: a slot, filled from the page outside the doc's shadow root. */
function Board({ svg, full, height, outside, onSave, onClose }: { /** The drawing as it was changed somewhere else meanwhile. */ outside: string | null; svg: string | null; full: boolean; height: number; onSave: (svg: string) => Promise<boolean>; onClose: (empty: boolean) => void }) {
  const el = useRef<HTMLDivElement>(null), slot = useId(), mounted = useRef<ReturnType<typeof mountBoard> | null>(null)
  const call = useRef({ onSave, onClose }); call.current = { onSave, onClose }
  useEffect(() => {
    const host = (el.current!.getRootNode() as ShadowRoot).host as HTMLElement
    const board = mounted.current = mountBoard(host, slot, { svg, full, onSave: s => call.current.onSave(s), onClose: e => call.current.onClose(e) })
    return () => board.remove()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (outside) mounted.current?.load(outside) }, [outside])
  return <div ref={el} className="ed-board" contentEditable={false} style={{ height }}><slot name={slot} /></div>
}

/**
 * A part of the app (the player) standing in the doc: a child of the shadow host, in the page itself, shown where its slot
 * is. The app's styles and menus reach it there.
 */
function FromApp({ className, children }: { className: string; children: ReactNode }) {
  const el = useRef<HTMLDivElement>(null), slot = useId()
  const [box, setBox] = useState<HTMLElement | null>(null)
  useEffect(() => {
    const made = document.createElement('div')
    made.className = className
    made.slot = slot
    let frame = 0
    // The editor may draw a block a moment before it is in the page.
    const place = () => {
      const root = el.current?.getRootNode()
      if (root instanceof ShadowRoot) { root.host.appendChild(made); setBox(made) } else frame = requestAnimationFrame(place)
    }
    place()
    return () => { cancelAnimationFrame(frame); made.remove() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={el} contentEditable={false}><slot name={slot} />{box && createPortal(children, box)}</div>
}

function ImageView({ node, updateAttributes, selected, deleteNode, editor, getPos }: ReactNodeViewProps) {
  const from = useSources('image', { node, updateAttributes, editor, getPos })
  const doc = useContext(DocContext), drawn = useContext(DrawnContext)
  const src = String(node.attrs.src ?? '')
  const file = useFileUrl(src)
  const drawing = isDrawing(file.file)
  // The drawing being worked on in place. A new one from the "/" menu opens at once.
  const [board, setBoard] = useState<{ svg: string | null; full: boolean; height: number } | null>(() => (node.attrs.drawing && !src ? { svg: null, full: false, height: 600 } : null))
  const kept = useRef<{ id: string; store?: string } | null>(null)
  const open = async (full: boolean) => {
    if (!file.url || !file.id || board) return
    const tall = (frame.current?.getBoundingClientRect().height ?? 0) + 150
    kept.current = { id: file.id, store: file.file?.store }
    if (file.data) ours.current.add(file.data)
    setBoard({ svg: await (await fetch(file.url)).text(), full, height: Math.round(Math.max(600, Math.min(tall, window.innerHeight * 0.8))) })
  }
  const frame = useRef<HTMLElement>(null)
  // A diagram turned into a drawing by a click opens as soon as it is here.
  const wake = !!node.attrs.drawing && !!src && !!file.url
  useEffect(() => { if (wake) { updateAttributes({ drawing: false }); void open(false) } }, [wake]) // eslint-disable-line react-hooks/exhaustive-deps
  // Every version this board opened or saved. Any other that turns up was made somewhere else: by an agent, or another window.
  const ours = useRef(new Set<string>())
  const outside = useMemo(() => (board && file.data && !ours.current.has(file.data) ? new TextDecoder().decode(Uint8Array.from(atob(file.data), c => c.charCodeAt(0))) : null), [board, file.data])
  const keep = async (svg: string) => {
    if (!doc) return false
    ours.current.add(svgData(svg))
    const before = kept.current ?? (file.id ? { id: file.id, store: file.file?.store } : null)
    const id = await keepDrawing(doc, svg, before)
    if (!id) return false
    kept.current = before?.id === id ? before : { id }
    if (before?.id === id) return true
    const at = editor.isDestroyed ? undefined : getPos()
    // Not a step of its own to undo: undoing a new drawing takes the whole block away.
    if (at !== undefined && editor.state.doc.nodeAt(at)?.type.name === 'image') editor.view.dispatch(editor.state.tr.setNodeAttribute(at, 'src', `file:${id}`).setNodeAttribute(at, 'drawing', false).setMeta('addToHistory', false))
    await drawn(id)
    return true
  }

  // Every hook comes before here: a new drawing becomes a picture in the same view.
  if (board) return (
    <NodeViewWrapper className="ed-media">
      <Board {...board} outside={outside} onSave={keep} onClose={empty => { setBoard(null); if (empty) deleteNode() }} />
    </NodeViewWrapper>
  )
  if (!src) return (
    <NodeViewWrapper className="ed-media" data-selected={selected || undefined}>
      {from.pickers}
      <Ask icon={<ImageIcon size={16} />} title="Add a picture" onRemove={() => deleteNode()} working={from.working} groups={from.groups}
        link="Or paste a link to a picture (https://…)" linkHint="Show" onLink={url => /^https:\/\//.test(url) ? updateAttributes({ src: url }) : toast('Use a link that starts with https://')} />
    </NodeViewWrapper>
  )
  return (
    <NodeViewWrapper as="figure" className="ed-media ed-figure" ref={frame} onPointerEnter={drawing ? warmDrawing : undefined}>
      <Resizable width={widthOf(node.attrs.width)} selected={selected} onSize={({ width }) => updateAttributes({ width })}>
        {file.url ? <img src={file.url} alt={node.attrs.alt ?? ''} draggable={false} className={drawing ? 'drawing' : undefined} title={drawing ? 'Click to draw on it' : undefined} onClick={drawing ? () => void open(false) : undefined} />
          : file.away ? <div className="ed-ask" contentEditable={false}>
            <p className="ed-ask-title"><ImageIcon size={16} />This picture is kept in Google and isn’t on this computer yet</p>
            <div className="ed-ask-row"><button type="button" className="ed-ask-btn primary" disabled={file.fetching === 'yes'} onClick={() => void file.fetchIt()}>{file.fetching === 'yes' ? <Loader2 size={14} className="spin" /> : <ImageIcon size={14} />}Fetch it</button></div>
          </div>
          : file.trashed ? <div className="ed-ask" contentEditable={false}>
            <p className="ed-ask-title"><ImageIcon size={16} />This picture is in Trash</p>
            <div className="ed-ask-row"><button type="button" className="ed-ask-btn primary" onClick={() => void file.restore()}><RotateCcw size={14} />Bring it back</button></div>
          </div>
          : <p className="missing" contentEditable={false}>{file.missing ? 'This picture isn’t on this device yet, or was removed.' : 'No picture'}</p>}
        {drawing && <button type="button" className="ed-media-action" contentEditable={false} onMouseDown={e => e.preventDefault()} onClick={() => void open(true)}>
          <Maximize2 size={13} aria-hidden />Full screen
        </button>}
        {file.id && <Kept src={src} shown="image" editor={editor} getPos={getPos} node={node} deleteNode={deleteNode} />}
      </Resizable>
      <input contentEditable={false} className="ed-title-input ed-caption" value={node.attrs.alt ?? ''} placeholder="Add a caption" aria-label="Caption" onChange={e => updateAttributes({ alt: e.target.value })} />
    </NodeViewWrapper>
  )
}
export const Picture = Image.extend({
  draggable: true,
  // `drawing`: a new drawing from the "/" menu, not drawn yet. Never written to the doc.
  // An attached picture's "file:…" goes in data-src: as a real src the browser would try to open it from the disk.
  addAttributes() { return {
    ...this.parent?.(), width: { default: null }, drawing: { default: false, rendered: false },
    src: { default: null, parseHTML: el => el.getAttribute('data-src') ?? el.getAttribute('src'), renderHTML: a => (/^file:/.test(a.src ?? '') ? { 'data-src': a.src } : { src: a.src }) },
  } },
  parseHTML: () => [{ tag: 'img[data-src]' }, { tag: 'img[src]:not([src^="data:"])' }],
  addNodeView: () => ReactNodeViewRenderer(ImageView),
}).configure({ inline: false, allowBase64: false })

/* ─────────── Video ─────────── */

function VideoView({ node, updateAttributes, selected, deleteNode, editor, getPos }: ReactNodeViewProps) {
  const from = useSources('video', { node, updateAttributes, editor, getPos })
  const src = String(node.attrs.src ?? '')
  const file = useFileUrl(src)
  const save = () => {
    if (file.data && file.file) download(file.file.name, base64ToBytes(file.data) as BlobPart, file.file.mime)
    else window.open(src, '_blank', 'noopener')
  }
  const linkTo = (url: string) => {
    if (/^https:\/\/.+\.(mp4|webm|mov|m4v|ogv)(\?.*)?$/i.test(url)) return updateAttributes({ src: url })
    const e = embedOf(url)
    if (!e) return toast('Use a link that starts with https://')
    // A player (YouTube, Vimeo, Loom …) is an embed.
    const at = getPos()
    if (at !== undefined) editor.chain().insertContentAt({ from: at, to: at + node.nodeSize }, { type: 'embed', attrs: { src: url, width: null, height: null } }).run()
  }
  if (!src) return (
    <NodeViewWrapper className="ed-media" data-selected={selected || undefined}>
      {from.pickers}
      <Ask icon={<VideoIcon size={16} />} title="Add a video" onRemove={() => deleteNode()} working={from.working} groups={from.groups}
        link="Or paste a link (YouTube, Vimeo, Loom, or a video file)" linkHint="Embed" onLink={linkTo} />
    </NodeViewWrapper>
  )
  return (
    <NodeViewWrapper className="ed-media">
      <Resizable width={widthOf(node.attrs.width)} selected={selected} onSize={({ width }) => updateAttributes({ width })}>
        {file.url ? <FromApp className="doc-video"><VideoPlayer src={file.url} title={file.file?.name ?? 'Video'} onDownload={save} /></FromApp>
          : file.trashed ? <div className="ed-ask" contentEditable={false}>
            <p className="ed-ask-title"><VideoIcon size={16} />This video is in Trash</p>
            <div className="ed-ask-row"><button type="button" className="ed-ask-btn primary" onClick={() => void file.restore()}><RotateCcw size={14} />Bring it back</button></div>
          </div>
          : <div className="ed-ask" contentEditable={false}>
            <p className="ed-ask-title"><VideoIcon size={16} />This video isn’t on this computer yet</p>
            <div className="ed-ask-row"><button type="button" className="ed-ask-btn primary" disabled={file.fetching === 'yes'} onClick={() => void file.fetchIt()}>{file.fetching === 'yes' ? <Loader2 size={14} className="spin" /> : <HardDrive size={14} />}Fetch it</button></div>
          </div>}
        {file.id && <Kept src={src} shown="video" editor={editor} getPos={getPos} node={node} deleteNode={deleteNode} />}
      </Resizable>
    </NodeViewWrapper>
  )
}
export const Video = Node.create({
  name: 'video', group: 'block', atom: true, draggable: true, selectable: true,
  // An attached video's "file:…" goes in data-src, as for pictures.
  addAttributes: () => ({
    src: { default: '', parseHTML: el => el.getAttribute('data-src') ?? el.getAttribute('src') ?? '', renderHTML: a => (/^file:/.test(a.src) ? { 'data-src': a.src } : { src: a.src }) },
    width: { default: null },
  }),
  parseHTML: () => [{ tag: 'video[data-src]' }, { tag: 'video[src]' }],
  renderHTML: ({ HTMLAttributes }) => ['video', mergeAttributes(HTMLAttributes, { controls: '' })],
  addNodeView: () => ReactNodeViewRenderer(VideoView),
})

/* ─────────── Embed ─────────── */

/** A YouTube video before YouTube is allowed: its picture, and the one click that lets it play here. */
function YoutubeGate({ src, onAllow }: { src: string; onAllow: () => void }) {
  const id = /\/embed\/([\w-]+)/.exec(src)?.[1]
  const [asking, setAsking] = useState(false)
  return (
    <div className="ed-yt" contentEditable={false}>
      {id && <img src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" draggable={false} />}
      <div className="ed-yt-ask">
        <button type="button" className="ed-ask-btn primary" disabled={asking} onClick={async () => {
          setAsking(true)
          const ok = await allowYoutube().catch(() => false)
          setAsking(false)
          if (ok) onAllow(); else toast('YouTube wasn’t allowed, so the video can only be watched on YouTube.')
        }}><Play size={14} />Play here</button>
        <p>Allow YouTube once, and its videos play here.</p>
      </div>
    </div>
  )
}

function EmbedView({ node, updateAttributes, selected, deleteNode }: ReactNodeViewProps) {
  const src = String(node.attrs.src ?? '')
  const e = src ? embedOf(src) : null
  const [youtube, setYoutube] = useState<boolean | null>(null)
  useEffect(() => { if (e?.provider === 'YouTube' && youtube === null) void youtubeReady().then(setYoutube) }, [e?.provider, youtube])
  if (!src || !e) return (
    <NodeViewWrapper className="ed-media" data-selected={selected || undefined}>
      <Ask icon={<Globe size={16} />} title="Embed a page" onRemove={() => deleteNode()} link="Paste a link: YouTube, Vimeo, Loom, Figma, Google Docs, Sheets, Slides, Maps, CodePen…" linkHint="Embed"
        onLink={url => embedOf(url) ? updateAttributes({ src: url }) : toast('Use a link that starts with https://')} />
    </NodeViewWrapper>
  )
  // Until a height is dragged, it keeps the player's own shape at any width.
  const height = heightOf(node.attrs.height)
  return (
    <NodeViewWrapper className="ed-media ed-embed" style={{ ['--ratio' as string]: String(e.ratio) }}>
      <Resizable width={widthOf(node.attrs.width)} height={height} selected={selected} onSize={s => updateAttributes(s.height !== undefined ? { height: s.height } : { width: s.width })}>
        <div className="ed-embed-bar" contentEditable={false}>
          <Globe size={13} aria-hidden /><span>{e.provider}</span>
          <a href={src} target="_blank" rel="noreferrer noopener" title={src}>Open</a>
          <button type="button" onClick={() => updateAttributes({ src: '' })}>Change</button>
        </div>
        {e.provider === 'YouTube' && !youtube ? <YoutubeGate src={e.src} onAllow={() => setYoutube(true)} />
          : <iframe src={e.src} title={e.provider} loading="lazy" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation allow-forms" />}
      </Resizable>
    </NodeViewWrapper>
  )
}
export const EmbedNode = Node.create({
  name: 'embed', group: 'block', atom: true, draggable: true, selectable: true,
  addAttributes: () => ({ src: { default: '' }, width: { default: null }, height: { default: null } }),
  parseHTML: () => [{ tag: 'div[data-embed]', getAttrs: el => ({ src: (el as HTMLElement).getAttribute('data-embed') }) }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-embed': node.attrs.src })],
  addNodeView: () => ReactNodeViewRenderer(EmbedView),
})
