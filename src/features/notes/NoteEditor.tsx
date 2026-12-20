import { useEffect, useMemo, useRef, useState } from 'react'
import { Extension, InputRule } from '@tiptap/core'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { Placeholder } from '@tiptap/extensions'
import { Portal } from '../../ui/core'
import { docToNote, noteToDoc } from '../docs/editor/convert'
import { blockItems, SelectionBar, SlashCommand, SlashMenu, slash, TableBar, type BlockItem } from '../docs/editor/menus'
import type { NoteTextProps } from './NoteText'
import '../docs/editor/menus.css'
import './note-text.css'

/** What a note can hold: what its Markdown shows when it is read. */
const BLOCKS = ['text', 'h1', 'h2', 'h3', 'bullets', 'numbers', 'todo', 'quote', 'code', 'table', 'divider']
const HINTS: Record<string, string> = { h1: '# and a space', h2: '## and a space', h3: '### and a space', bullets: '- and a space', numbers: '1. and a space', todo: '[] and a space', quote: '> and a space', code: '``` and a space', divider: '--- on a line' }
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

export function NoteEditor({ value, onChange, placeholder, autoFocus, className = '' }: NoteTextProps) {
  // Written last, here: any other value comes from outside (cleared after adding, or changed on another device).
  const wrote = useRef(value)
  const call = useRef(onChange); call.current = onChange
  // Someone was already typing in the plain field: they go on here.
  const [typing] = useState(() => !!(document.activeElement as HTMLElement | null)?.matches('.note-stand-in'))
  const items = useMemo(noteBlocks, [])
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3, 4] }, underline: false,
        // A line to go on under what can't be left by typing.
        trailingNode: { notAfter: ['paragraph', 'heading', 'bulletList', 'orderedList', 'taskList', 'blockquote'] }, link: { openOnClick: false, autolink: true, linkOnPaste: true, HTMLAttributes: { rel: 'noreferrer noopener', target: '_blank' } } }),
      BulletToCheck, TaskList, TaskItem.configure({ nested: true }), TableKit.configure({ table: { resizable: false } }),
      SlashCommand.configure({ items: () => items }),
      Placeholder.configure({
        includeChildren: true, showOnlyCurrent: true,
        placeholder: ({ editor, node }) => editor.isEmpty ? placeholder ?? '' : node.type.name === 'heading' ? `Heading ${node.attrs.level}` : '',
      }),
    ],
    content: noteToDoc(value),
    immediatelyRender: true,
    autofocus: autoFocus || typing ? 'end' : false,
    editorProps: {
      attributes: { class: 'markdown', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Note', ...(autoFocus ? { 'data-autofocus': '' } : {}) },
      // ⌘↵ is the form's: it saves.
      handleKeyDown: (_, e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey),
      handlePaste: (view, e) => {
        const text = e.clipboardData?.getData('text/plain') ?? ''
        if (e.clipboardData?.getData('text/html') || !MARKDOWN.test(text) || view.state.selection.$from.parent.type.name === 'codeBlock') return false
        editorRef.current?.commands.insertContent(noteToDoc(text).content ?? [])
        return true
      },
    },
    onUpdate: ({ editor }) => { wrote.current = docToNote(editor.getJSON()); call.current(wrote.current) },
  })
  const menu = useRef(false)
  const editorRef = useRef(editor); editorRef.current = editor
  useEffect(() => {
    if (value === wrote.current) return
    wrote.current = value
    editor.commands.setContent(noteToDoc(value), { emitUpdate: false })
  }, [value, editor])
  useEffect(() => () => { if (slash.get()?.editor === editor) slash.set(null) }, [editor])
  return (
    // Escape on one of its menus closes the menu, not the note around it. (The editor claims every Escape, so that says nothing.)
    <div className={`note-rich ${className}`} data-written={value.trim() ? '' : undefined} onKeyDownCapture={() => { menu.current = slash.get()?.editor === editor }}
      onKeyDown={e => { if (e.key === 'Escape' && (menu.current || (e.defaultPrevented && !editor.view.dom.contains(e.target as Node)))) e.stopPropagation() }}
      onMouseDown={e => { if (e.target === e.currentTarget) { e.preventDefault(); editor.commands.focus('end') } }}>
      <EditorContent editor={editor} className="note-rich-in" />
      <Portal><div className="note-menus"><SlashMenu editor={editor} /><SelectionBar editor={editor} /><TableBar editor={editor} /></div></Portal>
    </div>
  )
}
