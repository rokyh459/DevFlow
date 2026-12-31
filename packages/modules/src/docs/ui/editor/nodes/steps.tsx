import { useEffect, useId, useState } from 'react'
import { flushSync } from 'react-dom'
import { ChevronRight, Plus, X } from 'lucide-react'
import { Node, mergeAttributes } from '@tiptap/core'
import { Selection } from '@tiptap/pm/state'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'

/* ─────────── Steps ─────────── */

export const Steps = Node.create({
  name: 'steps', group: 'block', content: 'block+', defining: true,
  parseHTML: () => [{ tag: 'div[data-steps]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-steps': '', class: 'steps' }), 0],
})

/* ─────────── Toggle (accordion) ─────────── */

export function TitleInput({ value, onChange, placeholder, className = 'ed-title-input' }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  return <input contentEditable={false} className={className} value={value} placeholder={placeholder} aria-label={placeholder} onChange={e => onChange(e.target.value)} />
}

function AccordionView({ node, updateAttributes }: ReactNodeViewProps) {
  const [open, setOpen] = useState(true)
  return (
    <NodeViewWrapper className="accordion ed-accordion" data-open={open || undefined}>
      <div className="accordion-summary ed-accordion-summary" contentEditable={false} onClick={e => { if (!(e.target as HTMLElement).closest('input, button')) setOpen(!open) }}>
        <button type="button" className="ed-chevron" aria-expanded={open} aria-label={open ? 'Fold' : 'Unfold'} onClick={() => setOpen(!open)}><ChevronRight size={16} aria-hidden /></button>
        <TitleInput value={node.attrs.title} placeholder="Toggle title" onChange={title => updateAttributes({ title })} />
      </div>
      <div className="ed-accordion-fold"><NodeViewContent className="ed-accordion-body" /></div>
    </NodeViewWrapper>
  )
}

export const Accordion = Node.create({
  name: 'accordion', group: 'block', content: 'block+', defining: true,
  addAttributes: () => ({ title: { default: '' } }),
  parseHTML: () => [{ tag: 'div[data-accordion]', getAttrs: el => ({ title: (el as HTMLElement).getAttribute('data-title') ?? '' }) }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-accordion': '', 'data-title': node.attrs.title }), 0],
  addNodeView: () => ReactNodeViewRenderer(AccordionView),
})

/* ─────────── Tabs ─────────── */

/** Drawn as it is read: a strip of names, one tab open. The open one's name is typed in place. */
function TabsView({ editor, getPos, node }: ReactNodeViewProps) {
  const id = useId()
  const [picked, setOpen] = useState(0)
  const open = Math.min(picked, node.childCount - 1)
  const startOf = (i: number) => { let at = (getPos() ?? 0) + 1; for (let k = 0; k < i; k++) at += editor.state.doc.nodeAt(getPos() ?? 0)!.child(k).nodeSize; return at }
  /** The tab the caret is in, or -1. */
  const caretIn = () => {
    const at = getPos(), { $from } = editor.state.selection
    if (at === undefined) return -1
    for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === 'tabs' && $from.before(d) === at) return $from.index(d)
    return -1
  }
  // The caret can turn up in another tab (undo, a search): that tab opens.
  useEffect(() => {
    const on = () => { const i = caretIn(); if (i >= 0) setOpen(i) }
    editor.on('selectionUpdate', on)
    return () => { editor.off('selectionUpdate', on) }
  }, [editor]) // eslint-disable-line react-hooks/exhaustive-deps
  const write = (i: number) => {
    const { state, view } = editor
    view.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(startOf(i) + 1), 1)))
    view.focus()
  }
  const show = (i: number) => {
    const moves = caretIn() >= 0
    flushSync(() => setOpen(i))
    // What is typed next belongs in the tab that shows.
    if (moves) write(i)
  }
  const add = () => {
    const i = node.childCount
    editor.view.dispatch(editor.state.tr.insert((getPos() ?? 0) + node.nodeSize - 1, editor.schema.nodes.tab.create({ title: `Tab ${i + 1}` }, editor.schema.nodes.paragraph.create())))
    flushSync(() => setOpen(i))
    write(i)
  }
  const remove = (i: number) => {
    const at = startOf(i)
    editor.view.dispatch(editor.state.tr.delete(at, at + node.child(i).nodeSize))
    // As in a browser: the open tab stays open; when it is the one removed, the next takes its place, or the one before.
    setOpen(i < open ? open - 1 : Math.min(open, node.childCount - 2))
  }
  const closer = (tab: typeof node, i: number) => node.childCount > 1 && (
    <button type="button" className="ed-tab-btn x" aria-label={`Remove the tab ${tab.attrs.title}`} title="Remove this tab" onClick={e => { e.stopPropagation(); remove(i) }}><X size={12} aria-hidden /></button>
  )
  return (
    <NodeViewWrapper className="tabs ed-tabs" data-tabs-id={id}>
      {/* The panels are the editor's own elements: which one shows is said from here, not by changing them. */}
      <style>{`[data-tabs-id="${id}"] > .ed-tabs-body > [data-node-view-content-react] > :not(:nth-child(${open + 1})) { display: none; }`}</style>
      <div className="tabs-list" role="tablist" contentEditable={false}>
        {node.children.map((tab, i) => i === open
          ? <div key={i} className="tabs-tab" role="tab" aria-label={tab.attrs.title || 'Untitled'} aria-selected>
            <input className="ed-tab-name" value={tab.attrs.title} placeholder="Tab name" aria-label="Tab name" size={Math.max(4, String(tab.attrs.title).length)}
              onChange={e => editor.view.dispatch(editor.state.tr.setNodeAttribute(startOf(i), 'title', e.target.value))}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); write(i) } }} />
            {closer(tab, i)}
          </div>
          : <div key={i} className="tabs-tab" role="tab" aria-label={tab.attrs.title || 'Untitled'} aria-selected={false} tabIndex={0} onClick={() => show(i)}
            onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); show(i) } }}>
            <span className="ed-tab-label">{tab.attrs.title || 'Untitled'}</span>{closer(tab, i)}
          </div>)}
        <button type="button" className="ed-tab-btn" aria-label="Add a tab" title="Add a tab" onClick={add}><Plus size={15} aria-hidden /></button>
      </div>
      <NodeViewContent className="ed-tabs-body" />
    </NodeViewWrapper>
  )
}
function TabView() {
  return <NodeViewWrapper className="tabs-panel ed-tab"><NodeViewContent className="ed-tab-body" /></NodeViewWrapper>
}
export const Tabs = Node.create({
  name: 'tabs', group: 'block', content: 'tab+', defining: true,
  parseHTML: () => [{ tag: 'div[data-tabs]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-tabs': '' }), 0],
  // The strip is ours alone: the editor would take a click on a tab for one on the text, and move the caret after us.
  addNodeView: () => ReactNodeViewRenderer(TabsView, { stopEvent: ({ event }) => event.target instanceof Element && !!event.target.closest('.tabs-list') }),
})
export const Tab = Node.create({
  name: 'tab', content: 'block+', defining: true, isolating: true,
  addAttributes: () => ({ title: { default: '' } }),
  parseHTML: () => [{ tag: 'div[data-tab]', getAttrs: el => ({ title: (el as HTMLElement).getAttribute('data-title') ?? '' }) }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-tab': '', 'data-title': node.attrs.title }), 0],
  addNodeView: () => ReactNodeViewRenderer(TabView),
})
