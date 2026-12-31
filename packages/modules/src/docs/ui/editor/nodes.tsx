import { LiveContext } from '@devflow/kit/editor/context'
import { EmbedNode, Picture, Video } from '@devflow/kit/editor/media'
import { FileChip } from '@devflow/kit/editor/fileChip'
import { ErdNode } from './erdBlock'
import { Extension, type Editor } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import StarterKit from '@tiptap/starter-kit'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { TableCells } from '@devflow/kit/editor/tableCells'
import { Placeholder } from '@tiptap/extensions'
import { calloutHint, sectionHint, type Template } from '@devflow/core/docs/templates'
import { Code } from './nodes/code'
import { Callout } from './nodes/callout'
import { Steps, Accordion, Tabs, Tab } from './nodes/steps'
import { Cards, Card } from './nodes/cards'
import { LiveBlock } from './nodes/live'

/**
 * What a doc is made of in the editor: GitHub's Markdown and DevFlow's own blocks (callouts, steps, tabs, toggles, cards,
 * diagrams, the live roadmap and task table), each drawn the way the reader draws it, with its settings right on it.
 */

export { LiveContext }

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
