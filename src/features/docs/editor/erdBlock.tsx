import { lazy, Suspense, useContext, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Node, mergeAttributes } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { Maximize2, Pencil, Table2 } from 'lucide-react'
import type { Places } from '../../../core/erd/block'
import { parseErd } from '../../../core/erd/parse'
import { erdSvg, settle } from '../../../core/erd/svg'
import { modelOfErd } from '../../erd/model'
import { DocContext } from './media'

/** An ER diagram in a doc: shown as a picture, and worked on over the whole page or right in the doc. Its text and places are the block's own. */
const load = () => import('../../erd/ErdEditor')
const Planner = lazy(load)

function ErdView({ node, updateAttributes, selected, editor, getPos }: ReactNodeViewProps) {
  /** How many diagrams the doc has before this one. */
  const before = () => { let n = 0; const at = getPos() ?? 0; editor.state.doc.nodesBetween(0, at, (x, pos) => { if (x.type.name === 'erd' && pos < at) n++ }); return n }
  const doc = useContext(DocContext), button = useRef<HTMLButtonElement>(null)
  const text = String(node.attrs.text ?? ''), places = (node.attrs.places ?? {}) as Places
  // A new one from the "/" menu opens at once.
  const [open, setOpen] = useState(() => !!node.attrs.fresh && !text)
  // Behind the planner nothing is seen, so nothing is drawn.
  const svg = useMemo(() => (open ? null : erdSvg({ text, places })), [open, text, places])
  // It opens as the picture shows it, also when nobody has placed a table yet.
  const start = useMemo(() => { if (!open) return places; const m = modelOfErd(parseErd(text), 'all'); return m.cards.length ? settle(m, places) : places }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const opened = useRef(places)
  if (!open) opened.current = places
  const shownPlaces = places !== opened.current && Object.keys(places).length ? places : start
  // The planner's own element, in the page itself so the app's styles and menus reach it: over everything, or in the doc's slot.
  const [full, setFull] = useState(() => localStorage.getItem('devflow-erd:full') !== 'false'), [box] = useState(() => document.createElement('div')), slot = useId(), spot = useRef<HTMLDivElement>(null)
  /** Large or small, and the same the next time. */
  const size = (f: boolean) => { setFull(f); localStorage.setItem('devflow-erd:full', String(f)) }, show = (f: boolean) => { size(f); setOpen(true) }
  useLayoutEffect(() => {
    if (!open) return
    let frame = 0
    const place = () => {
      if (full) { box.removeAttribute('slot'); box.style.height = ''; document.body.appendChild(box); return }
      const root = spot.current?.getRootNode()
      // The editor may draw a block a moment before it is in the page.
      if (!(root instanceof ShadowRoot)) { frame = requestAnimationFrame(place); return }
      box.slot = slot; box.style.height = '100%'; root.host.appendChild(box)
      spot.current!.scrollIntoView({ block: 'nearest' })
    }
    place()
    return () => { cancelAnimationFrame(frame); box.remove() }
  }, [open, full, box, slot])
  return (
    <NodeViewWrapper className="ed-erd" data-selected={selected || undefined}>
      {open && !full ? <div ref={spot} className="ed-erd-board" contentEditable={false}><slot name={slot} /></div> : <div className="ed-erd-frame" contentEditable={false}>
        <button ref={button} type="button" className="ed-diagram" contentEditable={false} title="Click to change it" aria-label="Change the ER diagram" onPointerEnter={() => void load()} onClick={() => setOpen(true)}>
          {svg ? <span className="diagram" dangerouslySetInnerHTML={{ __html: svg }} /> : <span className="ed-erd-empty"><Table2 size={18} aria-hidden /> {open ? 'ER diagram' : text.trim() ? 'This ER diagram has no table that can be read. Click to fix it.' : 'Empty ER diagram. Click to add tables.'}</span>}
        </button>
        {!open && <div className="ed-erd-actions" onMouseDown={e => e.preventDefault()}>
          <button type="button" onPointerEnter={() => void load()} onClick={() => show(false)}><Pencil size={13} aria-hidden /> Edit here</button>
          <button type="button" onPointerEnter={() => void load()} onClick={() => show(true)}><Maximize2 size={13} aria-hidden /> Full screen</button>
        </div>}
      </div>}
      {!!(svg || node.attrs.title) && !(open && !full) && <input contentEditable={false} className="ed-title-input ed-caption" value={node.attrs.title ?? ''} placeholder="Add a caption" aria-label="Caption" onChange={e => updateAttributes({ title: e.target.value || null })} />}
      {open && doc && createPortal(<Suspense fallback={<div className="erd-page" role="status" aria-label="Opening the diagram" />}>
        <Planner doc={doc} nth={before()} text={text} places={shownPlaces} full={full} onFull={size} onChange={(text, places) => updateAttributes({ text, places, fresh: false })}
          onClose={() => { setOpen(false); requestAnimationFrame(() => button.current?.focus({ preventScroll: true })) }} />
      </Suspense>, box)}
    </NodeViewWrapper>
  )
}

export const ErdNode = Node.create({
  name: 'erd', group: 'block', atom: true, selectable: true, draggable: true,
  addAttributes: () => ({ text: { default: '' }, places: { default: {} }, title: { default: null }, fresh: { default: false } }),
  // Copied and pasted between docs with everything it has.
  parseHTML: () => [{ tag: 'div[data-erd]', getAttrs: el => { try { return JSON.parse((el as HTMLElement).getAttribute('data-erd')!) } catch { return false } } }],
  renderHTML: ({ node, HTMLAttributes: { text: _t, places: _p, title: _n, fresh: _f, ...rest } }) => ['div', mergeAttributes(rest, { 'data-erd': JSON.stringify({ text: node.attrs.text, places: node.attrs.places, title: node.attrs.title }) })],
  // The caption's keys and clicks are its own.
  addNodeView: () => ReactNodeViewRenderer(ErdView, { stopEvent: ({ event }) => !!(event.target as HTMLElement | null)?.closest?.('.ed-diagram, .ed-erd-actions, .ed-erd-board, .ed-caption') && !/^drag/.test(event.type) }),
})
