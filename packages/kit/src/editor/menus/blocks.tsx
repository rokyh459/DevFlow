import type { ReactNode } from 'react'
import type { Editor } from '@tiptap/core'
import { ChevronsUpDown, Code2, Heading1, Heading2, Heading3, Image as ImageIcon, Info, List, ListChecks, Film, Globe, Paperclip, PenTool, ListOrdered, ListTodo, Map as MapIcon, Minus, Quote, Rows3, SquareStack, Table, TriangleAlert, Type, LayoutGrid, Lightbulb, Table2 } from 'lucide-react'
import { isOn } from '@devflow/core/modules/flags'

export interface BlockItem {
  id: string
  label: string
  hint: string
  group: 'Basic' | 'DevFlow' | 'Media'
  keywords?: string
  icon: ReactNode
  /** Turns the empty block the cursor is in into this one. */
  run: (editor: Editor) => void
  /** Offered only while this part is on. What is in a doc already is always shown. */
  module?: string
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
  const all: BlockItem[] = [
    { id: 'text', group: 'Basic', label: 'Text', hint: 'Plain writing', icon: i(<Type size={16} />), turnInto: true, run: e => e.chain().focus().setParagraph().run() },
    { id: 'h1', group: 'Basic', label: 'Heading 1', hint: 'Big section heading', keywords: 'title h1', icon: i(<Heading1 size={16} />), turnInto: true, run: e => e.chain().focus().setHeading({ level: 1 }).run() },
    { id: 'h2', group: 'Basic', label: 'Heading 2', hint: 'A section', keywords: 'section h2', icon: i(<Heading2 size={16} />), turnInto: true, run: e => e.chain().focus().setHeading({ level: 2 }).run() },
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
    { id: 'diagram', module: 'docs.drawings', group: 'DevFlow', label: 'Diagram', hint: 'Boxes, arrows and sketches', keywords: 'drawing mermaid graph excalidraw whiteboard sketch diagram draw flowchart chart', icon: i(<PenTool size={16} />), run: e => e.chain().focus().insertContent({ type: 'image', attrs: { src: '', drawing: true } }).run() },
    { id: 'erd', module: 'docs.erd', group: 'DevFlow', label: 'ER diagram', hint: 'Tables and relations', keywords: 'erd entity relationship database schema tables sql data model eraser', icon: i(<Table2 size={16} />), run: e => e.chain().focus().insertContent({ type: 'erd', attrs: { fresh: true } }).run() },
    { id: 'roadmap', module: 'roadmap', group: 'DevFlow', label: 'Roadmap', hint: 'The project’s phases and milestones, live', keywords: 'plan phases milestones live', icon: i(<MapIcon size={16} />), run: e => e.chain().focus().insertContent({ type: 'liveBlock', attrs: { name: 'roadmap' } }).run() },
    { id: 'tasks', module: 'tasks', group: 'DevFlow', label: 'Task table', hint: 'The project’s tasks, live', keywords: 'todo live list', icon: i(<Rows3 size={16} />), run: e => e.chain().focus().insertContent({ type: 'liveBlock', attrs: { name: 'tasks' } }).run() },
    { id: 'image', group: 'Media', label: 'Picture', hint: isOn('google') ? 'Upload, Google or a link' : 'Upload or a link', keywords: 'image photo upload google drive photos', icon: i(<ImageIcon size={16} />), run: e => e.chain().focus().insertContent({ type: 'image', attrs: { src: '' } }).run() },
    { id: 'video', group: 'Media', label: 'Video', hint: isOn('google') ? 'Upload, Google or a link' : 'Upload or a link', keywords: 'movie clip upload google drive photos youtube vimeo loom', icon: i(<Film size={16} />), run: e => e.chain().focus().insertContent({ type: 'video', attrs: { src: '' } }).run() },
    { id: 'file', group: 'Media', label: 'File', hint: isOn('google.drive') ? 'Upload or Google Drive' : 'From this computer', keywords: 'attach attachment upload pdf zip document drive paperclip', icon: i(<Paperclip size={16} />), run: e => e.chain().focus().insertContent([{ type: 'fileChip', attrs: { src: '' } }]).run() },
    { id: 'embed', group: 'Media', label: 'Embed', hint: 'YouTube, Figma, Maps or any page', keywords: 'iframe youtube figma maps google sheets slides codepen link', icon: i(<Globe size={16} />), run: e => e.chain().focus().insertContent({ type: 'embed', attrs: { src: '' } }).run() },
  ]
  return all.filter(b => !b.module || isOn(b.module))
}

export const match = (item: BlockItem, query: string) => {
  const q = query.toLowerCase().trim()
  return !q || `${item.label} ${item.keywords ?? ''} ${item.id}`.toLowerCase().split(/\s+/).some(w => w.startsWith(q)) || item.label.toLowerCase().includes(q)
}
