import { useEffect, useRef, useState } from 'react'
import { useOnScreen } from '@devflow/ui/onScreen'
import type { Editor } from '@tiptap/core'
import { NodeSelection, type Transaction } from '@tiptap/pm/state'
import { Copy, GripVertical, Plus, Trash2 } from 'lucide-react'
import type { BlockItem } from './blocks'

/* ═══════════════ The handle beside each block ═══════════════ */

interface Hovered { pos: number; top: number; dom: HTMLElement }

/** The block under the pointer, at the top level of the doc. */
function blockAt(editor: Editor, y: number): Omit<Hovered, 'top'> | null {
  const view = editor.view
  for (const child of Array.from(view.dom.children) as HTMLElement[]) {
    const r = child.getBoundingClientRect()
    if (y < r.top - 4 || y > r.bottom + 4) continue
    let pos: number
    try { pos = view.posAtDOM(child, 0) } catch { return null }
    const $pos = view.state.doc.resolve(pos)
    return { pos: $pos.depth ? $pos.before(1) : pos, dom: child }
  }
  return null
}

export function BlockHandle({ editor, surface, items }: { editor: Editor; surface: HTMLElement | null; items: BlockItem[] }) {
  const [hover, setHover] = useState<Hovered | null>(null)
  const [menu, setMenu] = useState(false)
  const blockMenu = useRef<HTMLDivElement>(null)
  useOnScreen(blockMenu)
  useEffect(() => {
    if (!surface) return
    const move = (e: MouseEvent) => {
      if (menu) return
      const found = blockAt(editor, e.clientY)
      if (!found) return
      const box = surface.getBoundingClientRect(), r = found.dom.getBoundingClientRect()
      // Level with the first line of the block, however tall it is.
      const line = parseFloat(getComputedStyle(found.dom).lineHeight) || 24
      // A block with a head of its own (a callout's icon, a toggle's title, the tabs): level with that.
      const head = found.dom.querySelector('.ed-callout-kind, .ed-accordion-summary, .tabs-list, .ed-code-bar')?.getBoundingClientRect()
      setHover({ ...found, top: head && head.top - r.top < 40 ? (head.top + head.bottom) / 2 - box.top : r.top - box.top + Math.min(r.height, line) / 2 })
    }
    const leave = () => { if (!menu) setHover(null) }
    surface.addEventListener('mousemove', move)
    surface.addEventListener('mouseleave', leave)
    return () => { surface.removeEventListener('mousemove', move); surface.removeEventListener('mouseleave', leave) }
  }, [editor, surface, menu])
  // The doc changed under the pointer: the handle goes with its block, and away with it.
  useEffect(() => {
    const on = ({ transaction: t }: { transaction: Transaction }) => {
      if (!t.docChanged) return
      setHover(h => { const r = h && t.mapping.mapResult(h.pos); return h && r && !r.deletedAfter ? { ...h, pos: r.pos } : null })
    }
    editor.on('transaction', on)
    return () => { editor.off('transaction', on) }
  }, [editor])
  useEffect(() => { if (!hover) setMenu(false) }, [hover])
  // Drawn a moment before it hears of a change, its place may not be there any more.
  if (!hover || hover.pos >= editor.state.doc.content.size) return null
  const node = editor.state.doc.nodeAt(hover.pos)
  if (!node) return null
  const after = hover.pos + node.nodeSize
  const add = () => {
    // An empty line is used as it is; otherwise a new one comes under the block. Either way “/” is typed for you.
    if (node.type.name === 'paragraph' && !node.content.size) editor.chain().focus(hover.pos + 1).insertContent('/').run()
    else editor.chain().insertContentAt(after, { type: 'paragraph' }).focus(after + 1).insertContent('/').run()
  }
  const select = () => editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, hover.pos)))
  const textual = node.type.name === 'paragraph' || node.type.name === 'heading'
  const act = (v: string) => {
    setMenu(false)
    if (v === 'delete') editor.chain().focus().deleteRange({ from: hover.pos, to: after }).run()
    else if (v === 'copy') editor.chain().insertContentAt(after, node.toJSON()).focus(after + 1).run()
    else { const item = items.find(i => i.id === v); if (item) { editor.chain().focus(hover.pos + 1).run(); item.run(editor) } }
    setHover(null)
  }
  return (
    <div className="ed-handle" style={{ top: hover.top }} contentEditable={false}>
      <button type="button" className="ed-handle-btn" aria-label="Add a block below" title="Add a block below" onClick={add}><Plus size={16} /></button>
      <button type="button" className="ed-handle-btn grip" aria-label="Drag to move, or click for more" title="Drag to move · click for more" draggable
        onDragStart={e => {
          select()
          const slice = editor.state.selection.content()
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('text/plain', node.textContent)
          e.dataTransfer.setDragImage(hover.dom, 0, 0)
          editor.view.dragging = { slice, move: true }
        }}
        onClick={() => { select(); setMenu(m => !m) }}><GripVertical size={16} /></button>
      {menu && (
        <div ref={blockMenu} className="ed-pop ed-block-menu" role="menu" onMouseLeave={() => setMenu(false)}>
          {textual && <>
            <p className="ed-pop-group">Turn into</p>
            {items.filter(i => i.turnInto).map(i => <button key={i.id} type="button" role="menuitem" className="ed-pop-item small" onClick={() => act(i.id)}><span className="ed-pop-icon">{i.icon}</span><span className="ed-pop-text"><strong>{i.label}</strong></span></button>)}
            <hr />
          </>}
          <button type="button" role="menuitem" className="ed-pop-item small" onClick={() => act('copy')}><span className="ed-pop-icon"><Copy size={15} /></span><span className="ed-pop-text"><strong>Duplicate</strong></span></button>
          <button type="button" role="menuitem" className="ed-pop-item small danger" onClick={() => act('delete')}><span className="ed-pop-icon"><Trash2 size={15} /></span><span className="ed-pop-text"><strong>Delete</strong></span></button>
        </div>
      )}
    </div>
  )
}
