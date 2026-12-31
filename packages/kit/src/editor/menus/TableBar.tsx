import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useOnScreen } from '@devflow/ui/onScreen'
import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { Trash2 } from 'lucide-react'
import { scrollEdge } from './SelectionBar'

/** While the cursor is in a table: rows and columns added or removed. Sits above the table's right end, clear of a heading over it. */
export function TableBar({ editor }: { editor: Editor }) {
  const [, redraw] = useState(0)
  const bar = useRef<HTMLDivElement>(null)
  useOnScreen(bar, () => (editor.isDestroyed ? null : editor.view.dom))
  useEffect(() => {
    const on = () => redraw(n => n + 1)
    editor.on('selectionUpdate', on); editor.on('transaction', on); editor.on('blur', on); editor.on('focus', on)
    window.addEventListener('scroll', on, true)
    return () => { editor.off('selectionUpdate', on); editor.off('transaction', on); editor.off('blur', on); editor.off('focus', on); window.removeEventListener('scroll', on, true) }
  }, [editor])
  const sel = editor.state.selection
  // A text selection inside the table shows the text toolbar instead.
  if (!editor.isFocused || !editor.isActive('table') || (!sel.empty && sel instanceof TextSelection)) return null
  let depth = sel.$from.depth
  while (depth > 0 && sel.$from.node(depth).type.name !== 'table') depth--
  if (!depth) return null
  const dom = editor.view.nodeDOM(sel.$from.before(depth)) as HTMLElement | null
  const table = (dom?.querySelector?.('table') ?? dom) as HTMLElement | null
  if (!table?.getBoundingClientRect) return null
  const box = table.getBoundingClientRect(), room = scrollEdge(editor.view.dom)
  // Over the table while any of it shows, and gone with it.
  if (box.bottom < room + 46 || box.top > window.innerHeight) return null
  // Its bottom edge just above the table, so when it wraps in a narrow window it grows up, off the table.
  const tall = bar.current?.offsetHeight ?? 40
  const roomAbove = box.top - 6 - tall >= Math.max(8, room + 4)
  const run = (fn: (c: ReturnType<Editor['chain']>) => ReturnType<Editor['chain']>) => () => fn(editor.chain().focus()).run()
  const btn = (label: string, icon: ReactNode, onClick: () => void, danger?: boolean) => (
    <button type="button" className="ed-bar-btn" data-danger={danger || undefined} aria-label={label} title={label} onClick={onClick}>{icon}</button>
  )
  return (
    <div ref={bar} className="ed-pop ed-bar ed-table-bar" role="toolbar" aria-label="Table" style={{ position: 'fixed', right: Math.max(8, document.documentElement.clientWidth - box.right), ...(roomAbove ? { bottom: document.documentElement.clientHeight - box.top + 6 } : { top: Math.max(8, room + 4) }) }} onMouseDown={e => e.preventDefault()}>
      {btn('Add a row above', <span className="ed-tb">↑ Row</span>, run(c => c.addRowBefore()))}
      {btn('Add a row below', <span className="ed-tb">↓ Row</span>, run(c => c.addRowAfter()))}
      {btn('Add a column to the left', <span className="ed-tb">← Column</span>, run(c => c.addColumnBefore()))}
      {btn('Add a column to the right', <span className="ed-tb">→ Column</span>, run(c => c.addColumnAfter()))}
      <span className="ed-bar-sep" aria-hidden />
      {btn('Delete this row', <span className="ed-tb">Delete row</span>, run(c => c.deleteRow()), true)}
      {btn('Delete this column', <span className="ed-tb">Delete column</span>, run(c => c.deleteColumn()), true)}
      <span className="ed-bar-sep" aria-hidden />
      {btn('Delete the table', <Trash2 size={15} />, run(c => c.deleteTable()), true)}
    </div>
  )
}
