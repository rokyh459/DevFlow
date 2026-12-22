import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useOnScreen } from '../../../ui/onScreen'
import { Extension, type Editor, type Range } from '@tiptap/core'
import { NodeSelection, TextSelection, type Transaction } from '@tiptap/pm/state'
import Suggestion from '@tiptap/suggestion'
import {
  Bold, ChevronsUpDown, Code, Code2, Copy, GripVertical, Heading1, Heading2, Heading3, Image as ImageIcon, Info, Italic, Link2, List, ListChecks,
  Film, Globe, Paperclip, PenTool, ListOrdered, ListTodo, Map as MapIcon, Minus, Plus, Quote, Rows3, SquareStack, Strikethrough, Table, Trash2, TriangleAlert, Type, LayoutGrid, Lightbulb, Table2 } from 'lucide-react'
import { Pick, type PickOption } from './Pick'

/**
 * The editor's menus, Notion's way: “/” for a block, a bar over selected text, and a handle beside each block that adds a
 * block under it, moves it by dragging, or turns it into another kind.
 */

export interface BlockItem {
  id: string
  label: string
  hint: string
  group: 'Basic' | 'DevFlow' | 'Media'
  keywords?: string
  icon: ReactNode
  /** Turns the empty block the cursor is in into this one. */
  run: (editor: Editor) => void
  /** A text block can become it in place (Turn into). */
  turnInto?: boolean
}

const para = { type: 'paragraph' }

/** Puts a block where the cursor is, with the cursor in its first line, as Notion does. */
function insertBlock(e: Editor, content: Record<string, unknown>) {
  const from = e.state.selection.from
  e.chain().focus().insertContent(content).run()
  const { doc } = e.state
  for (let p = Math.max(0, from - 1); p < Math.min(doc.content.size, from + 40); p++) {
    const $p = doc.resolve(p)
    if ($p.parent.isTextblock && $p.parent.type.name !== 'codeBlock' && $p.parentOffset === 0 && p >= from) { e.commands.setTextSelection(p); return }
  }
}
const h3 = (text: string) => ({ type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text }] })

export function blockItems(): BlockItem[] {
  const i = (n: ReactNode) => n
  return [
    { id: 'text', group: 'Basic', label: 'Text', hint: 'Plain writing', icon: i(<Type size={16} />), turnInto: true, run: e => e.chain().focus().setParagraph().run() },
    { id: 'h1', group: 'Basic', label: 'Heading 1', hint: 'Big section heading', keywords: 'title h1', icon: i(<Heading1 size={16} />), turnInto: true, run: e => e.chain().focus().setHeading({ level: 1 }).run() },
    { id: 'h2', group: 'Basic', label: 'Heading 2', hint: 'A section: listed under “On this page”', keywords: 'section h2', icon: i(<Heading2 size={16} />), turnInto: true, run: e => e.chain().focus().setHeading({ level: 2 }).run() },
    { id: 'h3', group: 'Basic', label: 'Heading 3', hint: 'A part of a section', keywords: 'h3', icon: i(<Heading3 size={16} />), turnInto: true, run: e => e.chain().focus().setHeading({ level: 3 }).run() },
    { id: 'bullets', group: 'Basic', label: 'Bulleted list', hint: 'A simple list', keywords: 'ul unordered', icon: i(<List size={16} />), turnInto: true, run: e => e.chain().focus().toggleBulletList().run() },
    { id: 'numbers', group: 'Basic', label: 'Numbered list', hint: 'A list in order', keywords: 'ol ordered', icon: i(<ListOrdered size={16} />), turnInto: true, run: e => e.chain().focus().toggleOrderedList().run() },
    { id: 'todo', group: 'Basic', label: 'To-do list', hint: 'Things to tick off', keywords: 'checkbox task check', icon: i(<ListTodo size={16} />), turnInto: true, run: e => e.chain().focus().toggleTaskList().run() },
    { id: 'quote', group: 'Basic', label: 'Quote', hint: 'Someone else’s words', keywords: 'blockquote', icon: i(<Quote size={16} />), turnInto: true, run: e => e.chain().focus().toggleBlockquote().run() },
    { id: 'code', group: 'Basic', label: 'Code', hint: 'Code with its language', keywords: 'snippet pre', icon: i(<Code2 size={16} />), turnInto: true, run: e => e.chain().focus().setCodeBlock().run() },
    { id: 'table', group: 'Basic', label: 'Table', hint: 'Rows and columns', keywords: 'grid', icon: i(<Table size={16} />), run: e => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
    { id: 'divider', group: 'Basic', label: 'Divider', hint: 'A line between parts', keywords: 'hr rule line', icon: i(<Minus size={16} />), run: e => e.chain().focus().setHorizontalRule().run() },
    { id: 'note', group: 'DevFlow', label: 'Callout: note', hint: 'Something to notice', keywords: 'callout info alert', icon: i(<Info size={16} />), turnInto: true, run: e => e.chain().focus().wrapIn('callout', { kind: 'NOTE' }).run() },
    { id: 'tip', group: 'DevFlow', label: 'Callout: tip', hint: 'A good way to do it', keywords: 'callout success', icon: i(<Lightbulb size={16} />), turnInto: true, run: e => e.chain().focus().wrapIn('callout', { kind: 'TIP' }).run() },
    { id: 'warning', group: 'DevFlow', label: 'Callout: warning', hint: 'What could go wrong', keywords: 'callout caution danger alert', icon: i(<TriangleAlert size={16} />), turnInto: true, run: e => e.chain().focus().wrapIn('callout', { kind: 'WARNING' }).run() },
    { id: 'steps', group: 'DevFlow', label: 'Steps', hint: 'Numbered steps, each a heading', keywords: 'howto guide', icon: i(<ListChecks size={16} />), run: e => insertBlock(e, { type: 'steps', content: [h3('First step'), para, h3('Second step'), para] }) },
    { id: 'toggle', group: 'DevFlow', label: 'Toggle', hint: 'Details that fold away', keywords: 'accordion details collapse', icon: i(<ChevronsUpDown size={16} />), run: e => insertBlock(e, { type: 'accordion', attrs: { title: '' }, content: [para] }) },
    { id: 'tabs', group: 'DevFlow', label: 'Tabs', hint: 'The same thing several ways', keywords: 'tabbed', icon: i(<SquareStack size={16} />), run: e => insertBlock(e, { type: 'tabs', content: [{ type: 'tab', attrs: { title: 'First' }, content: [para] }, { type: 'tab', attrs: { title: 'Second' }, content: [para] }] }) },
    { id: 'cards', group: 'DevFlow', label: 'Cards', hint: 'Links side by side', keywords: 'links grid', icon: i(<LayoutGrid size={16} />), run: e => insertBlock(e, { type: 'cards', content: [{ type: 'card', attrs: { title: 'First', href: '' }, content: [para] }, { type: 'card', attrs: { title: 'Second', href: '' }, content: [para] }] }) },
    { id: 'diagram', group: 'DevFlow', label: 'Diagram', hint: 'Boxes, arrows and sketches; agents can change it too', keywords: 'drawing mermaid graph excalidraw whiteboard sketch diagram draw flowchart chart', icon: i(<PenTool size={16} />), run: e => e.chain().focus().insertContent({ type: 'image', attrs: { src: '', drawing: true } }).run() },
    { id: 'erd', group: 'DevFlow', label: 'ER diagram', hint: 'Tables and how they are related, drawn and as text', keywords: 'erd entity relationship database schema tables sql data model eraser', icon: i(<Table2 size={16} />), run: e => e.chain().focus().insertContent({ type: 'erd', attrs: { fresh: true } }).run() },
    { id: 'roadmap', group: 'DevFlow', label: 'Roadmap', hint: 'The project’s phases and milestones, live', keywords: 'plan phases milestones live', icon: i(<MapIcon size={16} />), run: e => e.chain().focus().insertContent({ type: 'liveBlock', attrs: { name: 'roadmap' } }).run() },
    { id: 'tasks', group: 'DevFlow', label: 'Task table', hint: 'The project’s tasks, live', keywords: 'todo live list', icon: i(<Rows3 size={16} />), run: e => e.chain().focus().insertContent({ type: 'liveBlock', attrs: { name: 'tasks' } }).run() },
    { id: 'image', group: 'Media', label: 'Picture', hint: 'Upload, Google Drive or Photos, or a link', keywords: 'image photo upload google drive photos', icon: i(<ImageIcon size={16} />), run: e => e.chain().focus().insertContent({ type: 'image', attrs: { src: '' } }).run() },
    { id: 'video', group: 'Media', label: 'Video', hint: 'Upload, Google Drive or Photos, or a link', keywords: 'movie clip upload google drive photos youtube vimeo loom', icon: i(<Film size={16} />), run: e => e.chain().focus().insertContent({ type: 'video', attrs: { src: '' } }).run() },
    { id: 'file', group: 'Media', label: 'File', hint: 'Any file: upload to GitHub or Google Drive, or pick one in Drive', keywords: 'attach attachment upload pdf zip document drive paperclip', icon: i(<Paperclip size={16} />), run: e => e.chain().focus().insertContent([{ type: 'fileChip', attrs: { src: '' } }]).run() },
    { id: 'embed', group: 'Media', label: 'Embed', hint: 'YouTube, Figma, Google Docs, Maps or any page', keywords: 'iframe youtube figma maps google sheets slides codepen link', icon: i(<Globe size={16} />), run: e => e.chain().focus().insertContent({ type: 'embed', attrs: { src: '' } }).run() },
  ]
}

const match = (item: BlockItem, query: string) => {
  const q = query.toLowerCase().trim()
  return !q || `${item.label} ${item.keywords ?? ''} ${item.id}`.toLowerCase().split(/\s+/).some(w => w.startsWith(q)) || item.label.toLowerCase().includes(q)
}

/* A small store, so the menus can live outside the editor's own DOM and still follow it. */
export function store<T>(initial: T) {
  let value = initial
  const subs = new Set<() => void>()
  return {
    get: () => value,
    set: (v: T) => { value = v; subs.forEach(s => s()) },
    use: () => useSyncExternalStore(s => { subs.add(s); return () => { subs.delete(s) } }, () => value),
  }
}

/* ═══════════════ “/” for a block ═══════════════ */

/** `at` says where the “/” is now: asked again whenever the page scrolls. */
interface SlashState { /** Whose: several can be open, a note in a window beside a doc. */ editor: Editor; items: BlockItem[]; index: number; at: () => DOMRect | null; pick: (item: BlockItem) => void }
export const slash = store<SlashState | null>(null)

export const SlashCommand = Extension.create<{ items: () => BlockItem[] }>({
  name: 'slashCommand',
  addOptions: () => ({ items: () => [] }),
  addProseMirrorPlugins() {
    return [Suggestion<BlockItem>({
      editor: this.editor, char: '/', allowSpaces: false, startOfLine: false,
      // Not in code, where a slash is a slash.
      allow: ({ state, range }) => state.doc.resolve(range.from).parent.type.name !== 'codeBlock',
      items: ({ query }) => this.options.items().filter(i => match(i, query)),
      command: ({ editor, range, props }) => { editor.chain().focus().deleteRange(range as Range).run(); props.run(editor) },
      render: () => {
        let pick: (item: BlockItem) => void = () => {}
        return {
          onStart: p => { pick = item => p.command(item); slash.set({ editor: p.editor, items: p.items, index: 0, at: () => p.clientRect?.() ?? null, pick }) },
          onUpdate: p => { pick = item => p.command(item); slash.set({ editor: p.editor, items: p.items, index: 0, at: () => p.clientRect?.() ?? null, pick }) },
          onKeyDown: ({ event }) => {
            const s = slash.get()
            if (!s) return false
            if (event.key === 'Escape') { slash.set(null); return true }
            if (!s.items.length) return false
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              slash.set({ ...s, index: (s.index + (event.key === 'ArrowDown' ? 1 : -1) + s.items.length) % s.items.length })
              return true
            }
            if (event.key === 'Enter' || event.key === 'Tab') { s.pick(s.items[s.index]); return true }
            return false
          },
          onExit: () => slash.set(null),
        }
      },
    })]
  },
})

/**
 * Placed under the cursor; above it when there is no room below and more above. The side is chosen for the full list
 * (`height`), so it doesn't jump while typing; above, its bottom edge is what's fixed, so a short list stays by the cursor.
 */
export function floatAt(rect: DOMRect | null, height: number) {
  if (!rect) return { display: 'none' }
  const gap = 6, edge = 8, view = document.documentElement.clientHeight
  const under = view - rect.bottom - gap - edge, over = rect.top - gap - edge
  const below = under >= height || under >= over
  return {
    position: 'fixed' as const, left: Math.max(edge, Math.min(rect.left, window.innerWidth - 312)), maxHeight: Math.min(height, Math.max(0, below ? under : over)),
    ...(below ? { top: rect.bottom + gap } : { bottom: view - rect.top + gap }),
  }
}

export function SlashMenu({ editor }: { editor: Editor }) {
  const now = slash.use(), s = now?.editor === editor ? now : null
  const list = useRef<HTMLDivElement>(null)
  const [, redraw] = useState(0)
  const open = !!s
  // It goes where the “/” goes: the page can scroll, and the window change size, while it is open.
  useEffect(() => {
    if (!open) return
    const on = () => redraw(n => n + 1)
    window.addEventListener('scroll', on, true); window.addEventListener('resize', on)
    return () => { window.removeEventListener('scroll', on, true); window.removeEventListener('resize', on) }
  }, [open])
  useLayoutEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [s?.index])
  useOnScreen(list, () => (editor.isDestroyed ? null : editor.view.dom))
  if (!s) return null
  const rect = s.at()
  // Scrolled out of sight, the “/” takes the menu with it; back in sight, the menu is as it was.
  const gone = !rect || rect.bottom < scrollEdge(editor.view.dom) || rect.top > window.innerHeight
  const style = { ...floatAt(rect, 336), ...(gone && { visibility: 'hidden' as const }) }
  const groups = [...new Set(s.items.map(i => i.group))]
  return (
    <div className="ed-pop ed-slash" style={style} role="listbox" aria-label="Blocks" ref={list} onMouseDown={e => e.preventDefault()}>
      {!s.items.length ? <p className="ed-pop-empty">No block called that</p> : groups.map(g => (
        <div key={g} role="group" aria-label={g}>
          <p className="ed-pop-group">{g}</p>
          {s.items.filter(i => i.group === g).map(item => {
            const at = s.items.indexOf(item)
            return (
              <button key={item.id} type="button" role="option" aria-selected={at === s.index} className="ed-pop-item"
                onMouseEnter={() => slash.set({ ...s, index: at })} onClick={() => s.pick(item)}>
                <span className="ed-pop-icon">{item.icon}</span>
                <span className="ed-pop-text"><strong>{item.label}</strong><span>{item.hint}</span></span>
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}

/* ═══════════════ The bar over selected text ═══════════════ */

const TEXT_KINDS: PickOption<string>[] = [
  { value: 'p', label: 'Text' }, { value: '1', label: 'Heading 1' }, { value: '2', label: 'Heading 2' }, { value: '3', label: 'Heading 3' },
]

/** Where the part of the page that scrolls begins on the screen: what stays above it isn't covered. */
export function scrollEdge(from: HTMLElement) {
  for (let el: Element | null = from; el;) {
    if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return Math.max(0, el.getBoundingClientRect().top)
    const up: Node | null = el.assignedSlot ?? el.parentNode
    el = up instanceof ShadowRoot ? up.host : up instanceof Element ? up : null
  }
  return 0
}

export function SelectionBar({ editor }: { editor: Editor }) {
  const [, redraw] = useState(0)
  const [linking, setLinking] = useState<string | null>(null)
  const bar = useRef<HTMLDivElement>(null)
  // Its own menu has the keyboard while it is open: the bar stays for that.
  // Known before the editor hears of the blur, as that draws this again at once.
  const held = useRef(false)
  useEffect(() => {
    let dom: HTMLElement | null = null
    const blur = (e: FocusEvent) => { held.current = !!bar.current?.contains(e.relatedTarget as Node | null) }
    const focus = () => { held.current = false }
    const off = () => { dom?.removeEventListener('blur', blur, true); dom?.removeEventListener('focus', focus, true) }
    const on = () => { off(); dom = editor.view.dom; dom.addEventListener('blur', blur, true); dom.addEventListener('focus', focus, true) }
    // It may not be on the page yet: there is nothing to listen to before that.
    if (!editor.isDestroyed) on()
    editor.on('mount', on)
    return () => { off(); editor.off('mount', on) }
  }, [editor])
  useEffect(() => {
    const on = () => redraw(n => n + 1)
    const off = () => { setLinking(null); redraw(n => n + 1) }
    editor.on('selectionUpdate', on); editor.on('transaction', on); editor.on('blur', on); editor.on('focus', on)
    editor.on('selectionUpdate', () => { if (editor.state.selection.empty) off() })
    window.addEventListener('scroll', on, true)
    return () => { editor.off('selectionUpdate', on); editor.off('transaction', on); editor.off('blur', on); editor.off('focus', on); window.removeEventListener('scroll', on, true) }
  }, [editor])
  useOnScreen(bar, () => (editor.isDestroyed ? null : editor.view.dom))
  const { state, view } = editor
  const sel = state.selection
  const show = linking !== null || (!sel.empty && sel instanceof TextSelection && (editor.isFocused || held.current) && sel.$from.parent.type.name !== 'codeBlock')
  if (!show) return null
  const from = view.coordsAtPos(sel.from), to = view.coordsAtPos(sel.to)
  // Above the text, and above the top of the block it is in when that is close (a callout, a toggle and its title), so it
  // covers none of it. From where the selection starts, inside the text's column: the handle beside it stays clear.
  let over = Math.min(from.top, to.top)
  for (let d = sel.$from.depth; d > 0; d--) {
    const edge = (view.nodeDOM(sel.$from.before(d)) as HTMLElement | null)?.getBoundingClientRect?.().top
    if (edge !== undefined && from.top - edge < 80) over = Math.min(over, edge)
  }
  const page = view.dom.getBoundingClientRect(), room = scrollEdge(view.dom)
  const width = bar.current?.offsetWidth ?? 330
  const left = Math.max(Math.max(8, page.left), Math.min(Math.min(from.left, to.left), page.right - width, window.innerWidth - width - 8))
  const below = Math.max(from.bottom, to.bottom)
  // Scrolled out of sight, it has nothing to stand by.
  if (below < room || Math.min(from.top, to.top) > window.innerHeight) return null
  const top = over - 48 < room + 4 ? below + 8 : over - 48
  const block = sel.$from.parent
  const kind = block.type.name === 'heading' ? String(block.attrs.level) : 'p'
  const mark = (name: string, run: () => void, icon: ReactNode, label: string) => (
    <button type="button" className="ed-bar-btn" aria-pressed={editor.isActive(name)} aria-label={label} title={label} onClick={run}>{icon}</button>
  )
  const applyLink = () => {
    const url = (linking ?? '').trim()
    const chain = editor.chain().focus().extendMarkRange('link')
    if (!url) chain.unsetLink().run()
    else chain.setLink({ href: /^(https?:|mailto:|#)/i.test(url) ? url : `https://${url}` }).run()
    setLinking(null)
  }
  return (
    <div ref={bar} className="ed-pop ed-bar" style={{ position: 'fixed', top, left }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) { held.current = false; redraw(n => n + 1) } }} onMouseDown={e => { if (!(e.target as HTMLElement).closest('input, select')) e.preventDefault() }}>
      {linking !== null ? <>
        <input autoFocus className="ed-bar-input" value={linking} placeholder="Paste a link" aria-label="Link"
          onChange={e => setLinking(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); applyLink() } if (e.key === 'Escape') { e.preventDefault(); setLinking(null); editor.commands.focus() } }} />
        <button type="button" className="ed-bar-btn wide" onClick={applyLink}>{linking.trim() ? 'Link' : 'Remove'}</button>
      </> : <>
        {(block.type.name === 'paragraph' || block.type.name === 'heading') && (
          <Pick className="ed-bar-kind" label="Turn into" value={kind} options={TEXT_KINDS} onChange={v => {
            if (v === 'p') editor.chain().focus().setParagraph().run()
            else editor.chain().focus().setHeading({ level: Number(v) as 1 | 2 | 3 }).run()
          }} />
        )}
        {mark('bold', () => editor.chain().focus().toggleBold().run(), <Bold size={15} />, 'Bold (⌘B)')}
        {mark('italic', () => editor.chain().focus().toggleItalic().run(), <Italic size={15} />, 'Italic (⌘I)')}
        {mark('strike', () => editor.chain().focus().toggleStrike().run(), <Strikethrough size={15} />, 'Strikethrough')}
        {mark('code', () => editor.chain().focus().toggleCode().run(), <Code size={15} />, 'Code (⌘E)')}
        {mark('link', () => setLinking(String(editor.getAttributes('link').href ?? '')), <Link2 size={15} />, 'Link (⌘K)')}
      </>}
    </div>
  )
}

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