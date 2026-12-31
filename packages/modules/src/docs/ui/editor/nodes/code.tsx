import { useContext, useEffect, useMemo, useState } from 'react'
import { warmDrawing } from '@devflow/kit/editor/drawing/open'
import { keepDrawing } from '@devflow/kit/editor/drawing/save'
import { DocContext, DrawnContext } from '@devflow/kit/editor/media'
import type { Editor } from '@tiptap/core'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { CodeBlock } from '@tiptap/extension-code-block'
import { drawAnywhere } from '@devflow/core/drawing/offscreen'
import { useUi } from '@devflow/kit/data/state'
import { parseDiagram } from '@devflow/core/docs/diagram'
import { diagramHtml } from '@devflow/core/docs/render'

/* ─────────── Code, and diagrams ─────────── */

const LANGUAGES = ['mermaid', 'ts', 'tsx', 'js', 'json', 'bash', 'sh', 'python', 'go', 'rust', 'css', 'html', 'sql', 'yaml', 'md', 'diff', 'text']

/** Whether the caret is in this block. (The page has the focus, not the block, so CSS's :focus-within can't tell.) */
function useCaretIn(editor: Editor, getPos: () => number | undefined) {
  const read = () => {
    const at = getPos()
    if (at === undefined || !editor.isFocused) return false
    // The block as it is now: typing in it changes its size before this view is drawn again.
    const size = editor.state.doc.nodeAt(at)?.nodeSize ?? 0
    const { from, to } = editor.state.selection
    return from > at && to < at + size
  }
  const [inside, setInside] = useState(read)
  useEffect(() => {
    const on = () => setInside(read())
    editor.on('selectionUpdate', on); editor.on('focus', on); editor.on('blur', on); editor.on('transaction', on)
    return () => { editor.off('selectionUpdate', on); editor.off('focus', on); editor.off('blur', on); editor.off('transaction', on) }
  })
  return inside
}

function CodeView({ node, updateAttributes, editor, getPos }: ReactNodeViewProps) {
  const diagram = node.attrs.language === 'mermaid'
  const editing = useCaretIn(editor, getPos)
  const doc = useContext(DocContext)
  const drawn = useContext(DrawnContext)
  const [busy, setBusy] = useState(false)
  const drawable = useMemo(() => diagram && !!parseDiagram(node.textContent), [diagram, node.textContent])
  /** A diagram still written as text becomes a drawing the first time it's worked on, and opens. */
  const toDrawing = async () => {
    if (!doc || busy) return
    setBusy(true)
    try {
      const id = await keepDrawing(doc, await drawAnywhere(node.textContent)), at = getPos()
      if (id && at !== undefined) editor.chain().insertContentAt({ from: at, to: at + node.nodeSize }, { type: 'image', attrs: { src: `file:${id}`, alt: node.attrs.title ?? '', drawing: true } }).run()
      if (id) await drawn(id)
    } catch (e) { useUi.getState().toast({ text: (e as Error).message, tone: 'error' }) }
    setBusy(false)
  }
  if (drawable) return (
    <NodeViewWrapper className="code-block ed-code" data-diagram data-text={editing || undefined}>
      <pre><NodeViewContent<'code'> as="code" spellCheck={false} /></pre>
      <button type="button" className="ed-diagram" contentEditable={false} title="Click to change it" aria-label="Change the diagram" aria-busy={busy} onPointerEnter={warmDrawing} onClick={() => void toDrawing()} dangerouslySetInnerHTML={{ __html: diagramHtml(node.textContent) }} />
      <input contentEditable={false} className="ed-title-input ed-caption" value={node.attrs.title ?? ''} placeholder="Add a caption" aria-label="Caption" onChange={e => updateAttributes({ title: e.target.value || null })} />
    </NodeViewWrapper>
  )
  return (
    <NodeViewWrapper className="code-block ed-code">
      <div className="ed-code-bar" contentEditable={false}>
        <input list="ed-languages" className="ed-code-lang" value={node.attrs.language ?? ''} placeholder="Language" aria-label="Language" spellCheck={false} onChange={e => updateAttributes({ language: e.target.value.trim() || null })} />
        <datalist id="ed-languages">{LANGUAGES.map(l => <option key={l} value={l} />)}</datalist>
        <input className="ed-code-title" value={node.attrs.title ?? ''} placeholder="File name, optional" aria-label="Title" spellCheck={false} onChange={e => updateAttributes({ title: e.target.value || null })} />
      </div>
      <pre><NodeViewContent<'code'> as="code" spellCheck={false} /></pre>
    </NodeViewWrapper>
  )
}
export const Code = CodeBlock.extend({
  addAttributes() { return { ...this.parent?.(), title: { default: null } } },
  // What happens on the drawing and in the fields is theirs; only the text is the doc editor's.
  addNodeView: () => ReactNodeViewRenderer(CodeView, { stopEvent: ({ event }) => !!(event.target as HTMLElement | null)?.closest?.('.ed-diagram, .ed-code-bar, .ed-caption') }),
})
