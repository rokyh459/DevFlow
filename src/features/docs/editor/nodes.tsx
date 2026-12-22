import { useContext, useEffect, useId, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import { ChevronRight, Plus, X, Info, Lightbulb, MessageSquareWarning, OctagonAlert, TriangleAlert } from 'lucide-react'
import { warmDrawing } from '../drawing/open'
import { keepDrawing } from '../drawing/save'
import { Pick } from './Pick'
import { LiveContext } from './context'
import { DocContext, DrawnContext, EmbedNode, Picture, Video } from './media'
import { FileChip } from './fileChip'
import { ErdNode } from './erdBlock'
import { Extension, Node, mergeAttributes, type Editor } from '@tiptap/core'
import { Plugin, Selection } from '@tiptap/pm/state'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { CodeBlock } from '@tiptap/extension-code-block'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { TableCells } from './tableCells'
import { Placeholder } from '@tiptap/extensions'
import { drawAnywhere } from '../../../core/drawing/offscreen'
import { useUi } from '../../../app/state'
import { parseDiagram } from '../../../core/docs/diagram'
import { diagramHtml, roadmapHtml, taskTableHtml } from '../../../core/docs/render'
import { calloutHint, sectionHint, type Template } from '../../../core/docs/templates'
import { CALLOUTS, type CalloutKind } from './convert'

/**
 * What a doc is made of in the editor: GitHub's Markdown and DevFlow's own blocks (callouts, steps, tabs, toggles, cards,
 * diagrams, the live roadmap and task table), each drawn the way the reader draws it, with its settings right on it.
 */

export { LiveContext }

export const CALLOUT_LOOK: Record<CalloutKind, { cls: string; label: string; icon: string; hint: string }> = {
  NOTE: { cls: 'info', label: 'Note', icon: 'ℹ', hint: 'Worth knowing' },
  TIP: { cls: 'success', label: 'Tip', icon: '✓', hint: 'A better way, or the answer' },
  IMPORTANT: { cls: 'important', label: 'Important', icon: '!', hint: 'Needed to get it right' },
  WARNING: { cls: 'warning', label: 'Warning', icon: '⚠', hint: 'Can go wrong if missed' },
  CAUTION: { cls: 'danger', label: 'Caution', icon: '⛔', hint: 'Can’t be undone, or unsafe' },
}

const CALLOUT_ICON: Record<CalloutKind, typeof Info> = { NOTE: Info, TIP: Lightbulb, IMPORTANT: MessageSquareWarning, WARNING: TriangleAlert, CAUTION: OctagonAlert }
/** A callout's kind as a small icon in its own colour. */
function CalloutIcon({ kind }: { kind: CalloutKind }) {
  const Icon = CALLOUT_ICON[kind]
  return <Icon size={14} className={`ed-callout-icon tone-${CALLOUT_LOOK[kind].cls}`} aria-hidden />
}

/* ─────────── Callout ─────────── */

function CalloutView({ node, updateAttributes }: ReactNodeViewProps) {
  const kind = (node.attrs.kind as CalloutKind) ?? 'NOTE', look = CALLOUT_LOOK[kind] ?? CALLOUT_LOOK.NOTE
  return (
    <NodeViewWrapper className={`callout callout-${look.cls} ed-callout`}>
      <Pick className="ed-callout-kind" label="Kind of callout" value={kind} onChange={k => updateAttributes({ kind: k })}
        options={CALLOUTS.map(k => ({ value: k, label: CALLOUT_LOOK[k].label, hint: CALLOUT_LOOK[k].hint, icon: <CalloutIcon kind={k} /> }))}><CalloutIcon kind={kind} /></Pick>
      <NodeViewContent className="ed-callout-body" />
    </NodeViewWrapper>
  )
}

export const Callout = Node.create({
  name: 'callout', group: 'block', content: 'block+', defining: true,
  addAttributes: () => ({ kind: { default: 'NOTE', parseHTML: el => el.getAttribute('data-callout') ?? 'NOTE' } }),
  parseHTML: () => [{ tag: 'div[data-callout]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-callout': node.attrs.kind, class: `callout callout-${CALLOUT_LOOK[node.attrs.kind as CalloutKind]?.cls ?? 'info'}` }), 0],
  addNodeView: () => ReactNodeViewRenderer(CalloutView),
})

/* ─────────── Steps ─────────── */

export const Steps = Node.create({
  name: 'steps', group: 'block', content: 'block+', defining: true,
  parseHTML: () => [{ tag: 'div[data-steps]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-steps': '', class: 'steps' }), 0],
})

/* ─────────── Toggle (accordion) ─────────── */

function TitleInput({ value, onChange, placeholder, className = 'ed-title-input' }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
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

/* ─────────── Cards ─────────── */

function CardsView({ editor, getPos, node }: ReactNodeViewProps) {
  const add = () => {
    const at = (getPos() ?? 0) + node.nodeSize - 1
    editor.chain().insertContentAt(at, { type: 'card', attrs: { title: 'New card', href: '' }, content: [{ type: 'paragraph' }] }).focus(at + 2).run()
  }
  return (
    <NodeViewWrapper className="ed-cards-wrap">
      <NodeViewContent className="cards ed-cards" />
      <button type="button" contentEditable={false} className="ed-add" onClick={add}>+ Add a card</button>
    </NodeViewWrapper>
  )
}
function CardView({ node, updateAttributes }: ReactNodeViewProps) {
  return (
    <NodeViewWrapper className="card ed-card">
      <TitleInput className="ed-title-input card-title" value={node.attrs.title} placeholder="Card title" onChange={title => updateAttributes({ title })} />
      <NodeViewContent className="card-desc" />
      <TitleInput className="ed-title-input ed-card-link" value={node.attrs.href} placeholder="Link (https://…), optional" onChange={href => updateAttributes({ href })} />
    </NodeViewWrapper>
  )
}
export const Cards = Node.create({
  name: 'cards', group: 'block', content: 'card+', defining: true,
  parseHTML: () => [{ tag: 'div[data-cards]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-cards': '' }), 0],
  addNodeView: () => ReactNodeViewRenderer(CardsView),
})
export const Card = Node.create({
  name: 'card', content: 'paragraph+', defining: true, isolating: true,
  addAttributes: () => ({ title: { default: '' }, href: { default: '' } }),
  parseHTML: () => [{ tag: 'div[data-card]', getAttrs: el => ({ title: (el as HTMLElement).getAttribute('data-title') ?? '', href: (el as HTMLElement).getAttribute('data-href') ?? '' }) }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-card': '', 'data-title': node.attrs.title, 'data-href': node.attrs.href }), 0],
  addNodeView: () => ReactNodeViewRenderer(CardView),
})

/* ─────────── Live roadmap and task table ─────────── */

function LiveView({ node, updateAttributes, selected }: ReactNodeViewProps) {
  const live = useContext(LiveContext)
  const tasks = node.attrs.name === 'tasks'
  const html = useMemo(() => (!live ? '' : tasks ? taskTableHtml(live, { show: node.attrs.show, milestone: node.attrs.milestone }) : roadmapHtml(live)), [live, tasks, node.attrs.show, node.attrs.milestone])
  const milestones = live?.plan.flatMap(p => p.milestones.map(m => m.milestone)) ?? []
  return (
    <NodeViewWrapper className="ed-live" data-selected={selected || undefined}>
      <div className="ed-live-bar" contentEditable={false}>
        <span className="ed-live-name">{tasks ? 'Tasks' : 'Roadmap'}<em>live from the project</em></span>
        {tasks && <>
          <Pick label="Which tasks" value={node.attrs.show === 'all' ? 'all' : 'open'} onChange={v => updateAttributes({ show: v === 'all' ? 'all' : '' })}
            options={[{ value: 'open', label: 'Open tasks', hint: 'What is still to do' }, { value: 'all', label: 'All tasks', hint: 'Finished ones too' }]} />
          {milestones.length > 0 && <Pick label="Milestone" value={node.attrs.milestone || 'any'} onChange={v => updateAttributes({ milestone: v === 'any' ? '' : v })}
            options={[{ value: 'any', label: 'Every milestone' }, ...milestones.map(m => ({ value: m.id, label: m.title }))]} />}
        </>}
      </div>
      <div className="live" contentEditable={false} dangerouslySetInnerHTML={{ __html: live?.project ? html : '<p class="empty">Shown once the doc is in a project.</p>' }} />
    </NodeViewWrapper>
  )
}
export const LiveBlock = Node.create({
  name: 'liveBlock', group: 'block', atom: true, selectable: true, draggable: true,
  addAttributes: () => ({ name: { default: 'roadmap' }, show: { default: '' }, milestone: { default: '' } }),
  parseHTML: () => [{ tag: 'div[data-live]', getAttrs: el => ({ name: (el as HTMLElement).getAttribute('data-live') }) }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-live': node.attrs.name })],
  addNodeView: () => ReactNodeViewRenderer(LiveView),
})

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
const Code = CodeBlock.extend({
  addAttributes() { return { ...this.parent?.(), title: { default: null } } },
  // What happens on the drawing and in the fields is theirs; only the text is the doc editor's.
  addNodeView: () => ReactNodeViewRenderer(CodeView, { stopEvent: ({ event }) => !!(event.target as HTMLElement | null)?.closest?.('.ed-diagram, .ed-code-bar, .ed-caption') }),
})

/* ─────────── Everything together ─────────── */

/** The previous heading's text, for the hint of an empty section. */
function headingBefore(editor: Editor, pos: number) {
  // The view's state: the editor's own is still the one before the change being drawn.
  const doc = editor.view.state.doc
  if (pos > doc.content.size) return null
  const $pos = doc.resolve(pos)
  if ($pos.depth !== 0) return null
  const before = $pos.nodeBefore
  return before?.type.name === 'heading' ? before.textContent : null
}

/** For a line inside a block: the block it is in, and the heading of the section that block is in. */
function insideOf(editor: Editor, pos: number) {
  const doc = editor.view.state.doc
  if (pos > doc.content.size) return null
  const $pos = doc.resolve(pos)
  if ($pos.depth === 0) return null
  const type = $pos.parent.type.name
  // The section's heading: the nearest one above the block the line is in.
  const index = $pos.index(0)
  let heading: string | null = null
  for (let i = index - 1; i >= 0 && heading === null; i--) if (doc.child(i).type.name === 'heading') heading = doc.child(i).textContent
  return { type, heading, first: index > 0 && doc.child(index - 1).type.name === 'heading' }
}

/** Markdown aligns whole columns, by their first cell: cells of a new row, or one moved, follow it. */
const ColumnAlign = Extension.create({
  name: 'columnAlign',
  addProseMirrorPlugins: () => [new Plugin({
    appendTransaction(changes, _before, state) {
      if (!changes.some(t => t.docChanged)) return null
      const tr = state.tr
      state.doc.descendants((table, at) => {
        if (table.type.name !== 'table') return
        const column = (table.firstChild?.children ?? []).map(c => c.attrs.align ?? null)
        table.forEach((row, rowAt) => row.forEach((cell, cellAt, i) => {
          if (i < column.length && (cell.attrs.align ?? null) !== column[i]) tr.setNodeAttribute(at + rowAt + cellAt + 2, 'align', column[i])
        }))
        return false
      })
      return tr.docChanged ? tr : null
    },
  })],
})

export function docExtensions(template: Template) {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4] }, codeBlock: false, underline: false,
      link: { openOnClick: false, autolink: true, linkOnPaste: true, protocols: ['mailto'], HTMLAttributes: { rel: 'noreferrer noopener', target: '_blank' } },
    }),
    Code, Picture, Video, EmbedNode, FileChip, Callout, Steps, Accordion, Tabs, Tab, Cards, Card, LiveBlock, ErdNode,
    TaskList, TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: true, cellMinWidth: 64, lastColumnResizable: true } }), TableCells, ColumnAlign,
    Placeholder.configure({
      showOnlyCurrent: false, includeChildren: true,
      placeholder: ({ editor, node, pos, hasAnchor }) => {
        if (node.type.name === 'heading') return hasAnchor ? `Heading ${node.attrs.level}` : ''
        if (node.type.name !== 'paragraph') return ''
        const inside = insideOf(editor, pos)
        if (inside) {
          if (inside.type === 'taskItem') return 'To-do'
          if (inside.type === 'listItem') return 'List'
          // An empty callout says what goes in its section.
          if (inside.type === 'callout') return (inside.heading && calloutHint(template, inside.heading, inside.first)) || (hasAnchor ? 'Write, or type “/” for blocks' : '')
          return ''
        }
        const heading = headingBefore(editor, pos)
        const hint = heading && sectionHint(template, heading)
        if (hint) return hint
        return hasAnchor ? 'Write, or type “/” for blocks' : ''
      },
    }),
  ]
}
