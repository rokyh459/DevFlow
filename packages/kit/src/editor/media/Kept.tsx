import { useContext, useEffect, useMemo, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import type { ReactNodeViewProps } from '@tiptap/react'
import { ChevronDown } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@devflow/core/database/db'
import { act } from '../../data/hooks'
import { keptIn, storeOf } from '@devflow/core/model/store'
import { FileMenu, STORES } from '../fileMenu'
import { replaceNode } from '../fileChip'
import { loadFromGoogle } from '@devflow/core/google/files'
import { LiveContext } from '../context'
import { mountBoard } from '../drawing/open'
import { toast } from './context'

/** An attached file's bytes as an address the page can show, fetched from Google first when it is kept there. */
export function useFileUrl(src: string) {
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
    const { db } = await import('@devflow/core/database/db')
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
export function Kept({ src, shown, editor, getPos, node, deleteNode }: { src: string; shown: 'image' | 'video' } & Pick<ReactNodeViewProps, 'getPos' | 'node' | 'deleteNode'> & { editor: Editor }) {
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
export function Board({ svg, full, height, outside, onSave, onClose }: { /** The drawing as it was changed somewhere else meanwhile. */ outside: string | null; svg: string | null; full: boolean; height: number; onSave: (svg: string) => Promise<boolean>; onClose: (empty: boolean) => void }) {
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
export function FromApp({ className, children }: { className: string; children: ReactNode }) {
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
