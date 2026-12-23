import { useEffect, useMemo, useRef, useState } from 'react'
import { Extension, InputRule } from '@tiptap/core'
import { EditorContent, useEditor } from '@tiptap/react'
import { Selection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import StarterKit from '@tiptap/starter-kit'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { TableCells } from '../docs/editor/tableCells'
import { Placeholder } from '@tiptap/extensions'
import { Portal } from '../../ui/core'
import { docToNote, noteToDoc } from '../docs/editor/convert'
import { blockItems, SelectionBar, SlashCommand, SlashMenu, slash, TableBar, type BlockItem } from '../docs/editor/menus'
import { useLiveQuery } from 'dexie-react-hooks'
import { liveData } from '../../core/docs/load'
import { LinkCommand, linking, LinkMenu, TaskKeys } from '../docs/editor/links'
import { DocContext, Picture } from '../docs/editor/media'
import { LiveContext } from '../docs/editor/context'
import { FileChip } from '../docs/editor/fileChip'
import { fileHandlers, filesIn, noteFiles, trashUnused } from '../docs/editor/fileDrop'
import type { NoteTextProps } from './NoteText'
import '../docs/editor/menus.css'
import '../docs/editor/media.css'
import './note-text.css'

/** What a note can hold: what its Markdown shows when it is read. */
const BLOCKS = ['text', 'h1', 'h2', 'h3', 'bullets', 'numbers', 'todo', 'quote', 'code', 'table', 'divider', 'image', 'file']
const HINTS: Record<string, string> = { image: 'Or drop or paste one in', file: 'Or drop any file in',  h1: '# and a space', h2: '## and a space', h3: '### and a space', bullets: '- and a space', numbers: '1. and a space', todo: '[] and a space', quote: '> and a space', code: '``` and a space', divider: '--- on a line' }
const noteBlocks = (): BlockItem[] => blockItems().filter(i => BLOCKS.includes(i.id)).map(i => ({ ...i, hint: HINTS[i.id] ?? i.hint }))

/** “- [ ] ” as it is written in Markdown: the bullet that “- ” made becomes a checklist. */
const BulletToCheck = Extension.create({
  name: 'bulletToCheck', priority: 1000,
  addInputRules: () => [new InputRule({
    find: /^\[([ xX]?)\]\s$/,
    handler: ({ state, range, match, chain }) => {
      if (state.doc.resolve(range.from).node(-1)?.type.name !== 'listItem') return null
      chain().deleteRange(range).toggleTaskList().updateAttributes('taskItem', { checked: /x/i.test(match[1]) }).run()
    },
  })],
})

/** Text that was written as Markdown somewhere else. */
const MARKDOWN = /^ {0,3}(#{1,6} |[-*+] |\d+[.)] |> |```|\|.+\|)/m

/** Pressed on the box's own scrollbar, which counts as the box itself. */
const onScrollbar = ({ currentTarget: box, clientX }: React.MouseEvent<HTMLElement>) => clientX >= box.getBoundingClientRect().left + box.clientLeft + box.clientWidth

/** A click in the space around the text: beside a line it goes to that line, under the last one to the end. What is in view stays. */
function writeAt(view: EditorView, x: number, y: number) {
  const { doc, tr } = view.state, text = view.dom.getBoundingClientRect()
  const inside = (n: number, from: number, to: number) => Math.max(from + 1, Math.min(n, to - 1))
  const at = y < text.bottom ? view.posAtCoords({ left: inside(x, text.left, text.right), top: inside(y, text.top, text.bottom) }) : null
  view.dispatch(tr.setSelection(at ? Selection.near(doc.resolve(at.pos)) : Selection.atEnd(doc)))
  view.focus()
}

export function NoteEditor({ label, value, onChange, placeholder, autoFocus, className = '', place, noteId, noFiles }: NoteTextProps) {
  const projectId = place?.projectId ?? null, folderId = place?.folderId ?? null
  // Pictures in it are shown from the project's files, as in a doc.
  const live = useLiveQuery(() => liveData(projectId), [projectId])
  const where = useMemo(() => ({ id: noteId ?? 'new-note', title: 'Note', projectId, folderId }), [noteId, projectId, folderId])
  const placeRef = useRef(where); placeRef.current = where
  const files = useMemo(() => fileHandlers(() => placeRef.current, { videos: false }), [])
  // Every file it has shown while written: one taken out again, put in from a doc or note, goes to Trash on leaving.
  const seen = useRef(filesIn(value))
  // Written last, here: any other value comes from outside (cleared after adding, or changed on another device).
  const wrote = useRef(value)
  const call = useRef(onChange); call.current = onChange
  // Someone was already typing in the plain field: they go on here.
  const [typing] = useState(() => !!(document.activeElement as HTMLElement | null)?.matches('.note-stand-in'))
  const items = useMemo(() => noteBlocks().filter(i => !noFiles || (i.id !== 'image' && i.id !== 'file')), [noFiles])
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3, 4] }, underline: false,
        // A line to go on under what can't be left by typing.
        trailingNode: { notAfter: ['paragraph', 'heading', 'bulletList', 'orderedList', 'taskList', 'blockquote'] }, link: { openOnClick: false, autolink: true, linkOnPaste: true, HTMLAttributes: { rel: 'noreferrer noopener', target: '_blank' } } }),
      BulletToCheck, Picture, FileChip, TaskList, TaskItem.configure({ nested: true }), TableKit.configure({ table: { resizable: true, cellMinWidth: 64, lastColumnResizable: true } }), TableCells,
      SlashCommand.configure({ items: () => items }), LinkCommand, TaskKeys,
      Placeholder.configure({
        includeChildren: true, showOnlyCurrent: true,
        // Only on an empty first line: not in the cells of a table that is all there is.
        placeholder: ({ editor, node }) => editor.isEmpty ? (editor.state.doc.firstChild === node ? placeholder ?? '' : '') : node.type.name === 'heading' ? `Heading ${node.attrs.level}` : '',
      }),
    ],
    content: noteToDoc(value),
    immediatelyRender: true,
    autofocus: autoFocus || typing ? 'end' : false,
    editorProps: {
      attributes: { class: 'markdown', role: 'textbox', 'aria-multiline': 'true', 'aria-label': label ?? 'Note', ...(autoFocus ? { 'data-autofocus': '' } : {}) },
      // ⌘↵ is the form's: it saves.
      handleKeyDown: (_, e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey),
      handleDrop: (...drop) => (noFiles ? !!drop[1].dataTransfer?.files.length : files.handleDrop(...drop)),
      handlePaste: (view, e) => {
        if (noFiles ? !!e.clipboardData?.files.length && !e.clipboardData.getData('text/plain') : files.handlePaste(view, e)) return true
        const text = e.clipboardData?.getData('text/plain') ?? ''
        if (e.clipboardData?.getData('text/html') || !MARKDOWN.test(text) || view.state.selection.$from.parent.type.name === 'codeBlock') return false
        editorRef.current?.commands.insertContent(noteToDoc(text).content ?? [])
        return true
      },
    },
    onUpdate: ({ editor }) => { noteFiles(editor.state.doc, seen.current); wrote.current = docToNote(editor.getJSON()); call.current(wrote.current) },
  })
  const menu = useRef(false)
  const editorRef = useRef(editor); editorRef.current = editor
  useEffect(() => {
    if (value === wrote.current) return
    wrote.current = value
    editor.commands.setContent(noteToDoc(value), { emitUpdate: false })
  }, [value, editor])
  useEffect(() => () => { if (slash.get()?.editor === editor) slash.set(null); if (linking.get()?.editor === editor) linking.set(null); trashUnused(seen.current) }, [editor])
  return (
    // Escape on one of its menus closes the menu, not the note around it. (The editor claims every Escape, so that says nothing.)
    <div className={`note-rich ${className}`} data-written={value.trim() ? '' : undefined} onKeyDownCapture={() => { menu.current = slash.get()?.editor === editor || linking.get()?.editor === editor }}
      onKeyDown={e => { if (e.key === 'Escape' && (menu.current || (e.defaultPrevented && !editor.view.dom.contains(e.target as Node)))) e.stopPropagation() }}
      onMouseDown={e => { if (e.target === e.currentTarget && !onScrollbar(e)) { e.preventDefault(); writeAt(editor.view, e.clientX, e.clientY) } }}>
      <LiveContext.Provider value={live ?? null}><DocContext.Provider value={where}><EditorContent editor={editor} className="note-rich-in" /></DocContext.Provider></LiveContext.Provider>
      <Portal><div className="note-menus"><SlashMenu editor={editor} /><LinkMenu editor={editor} /><SelectionBar editor={editor} /><TableBar editor={editor} /></div></Portal>
    </div>
  )
}
