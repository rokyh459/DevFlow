import { Extension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

/**
 * Table cells stay one line, cut off with a fade; the cell being written in opens to its whole text, wrapped.
 * Pointing at a cut-off cell shows its whole text (the app's own tooltip for clipped text, ui/Tooltip.tsx).
 */
export const TableCells = Extension.create({
  name: 'tableCells',
  addProseMirrorPlugins: () => [new Plugin({
    props: {
      decorations(state) {
        const { $from } = state.selection
        for (let d = $from.depth; d > 0; d--) {
          const n = $from.node(d)
          if (n.type.name === 'tableCell' || n.type.name === 'tableHeader') {
            const at = $from.before(d)
            return DecorationSet.create(state.doc, [Decoration.node(at, at + n.nodeSize, { class: 'cell-writing' })])
          }
        }
        return DecorationSet.empty
      },
    },
  })],
})
