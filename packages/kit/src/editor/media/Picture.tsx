import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { Image } from '@tiptap/extension-image'
import { RotateCcw, Image as ImageIcon, Loader2, Maximize2 } from 'lucide-react'
import { widthOf } from '@devflow/core/docs/embed'
import { isDrawing } from '@devflow/core/drawing/scene'
import { warmDrawing } from '../drawing/open'
import { keepDrawing, svgData } from '../drawing/save'
import { useSources, Ask } from './sources'
import { DocContext, DrawnContext, toast } from './context'
import { useFileUrl, Board, Kept } from './Kept'
import { Resizable } from './Resizable'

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
        link="Or paste a picture link" linkHint="Show" onLink={url => /^https:\/\//.test(url) ? updateAttributes({ src: url }) : toast('Use a link that starts with https://')} />
    </NodeViewWrapper>
  )
  return (
    <NodeViewWrapper as="figure" className="ed-media ed-figure" ref={frame} onPointerEnter={drawing ? warmDrawing : undefined}>
      <Resizable width={widthOf(node.attrs.width)} selected={selected} onSize={({ width }) => updateAttributes({ width })}>
        {file.url ? <img src={file.url} alt={node.attrs.alt ?? ''} draggable={false} className={drawing ? 'drawing' : undefined} title={drawing ? 'Click to draw on it' : undefined} onClick={drawing ? () => void open(false) : undefined} />
          : file.away ? <div className="ed-ask" contentEditable={false}>
            <p className="ed-ask-title"><ImageIcon size={16} />Not on this computer yet</p>
            <div className="ed-ask-row"><button type="button" className="ed-ask-btn primary" disabled={file.fetching === 'yes'} onClick={() => void file.fetchIt()}>{file.fetching === 'yes' ? <Loader2 size={14} className="spin" /> : <ImageIcon size={14} />}Fetch it</button></div>
          </div>
          : file.trashed ? <div className="ed-ask" contentEditable={false}>
            <p className="ed-ask-title"><ImageIcon size={16} />This picture is in Trash</p>
            <div className="ed-ask-row"><button type="button" className="ed-ask-btn primary" onClick={() => void file.restore()}><RotateCcw size={14} />Bring it back</button></div>
          </div>
          : <p className="missing" contentEditable={false}>{file.missing ? 'This picture isn’t on this device.' : 'No picture'}</p>}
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
