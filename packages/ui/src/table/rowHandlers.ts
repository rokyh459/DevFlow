import { INTERACTIVE, type DataTableProps } from './types'
import type { Selection } from './useSelection'

/** What a row does for the mouse and the keyboard, in the table and as a card. */
export function rowHandlersOf<T>({ onRowOpen, selectable = true, rowDrag }: DataTableProps<T>, { selected, shiftHeld, tick }: Selection<T>) {
  return (row: T, id: string) => ({
    tabIndex: onRowOpen || selectable ? 0 : undefined,
    ...(rowDrag?.(row) ? {
      draggable: true,
      onDragStart: (e: React.DragEvent<HTMLElement>) => {
        const d = rowDrag(row)
        if (!d) return
        e.dataTransfer.setData(d.type, d.value); e.dataTransfer.effectAllowed = 'move'
      },
    } : {}),
    onClick: (e: React.MouseEvent<HTMLElement>) => {
      if ((e.target as Element).closest(INTERACTIVE) || window.getSelection()?.toString()) return
      onRowOpen?.(row)
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.target !== e.currentTarget) return
      if (e.key === 'Enter' && onRowOpen) { e.preventDefault(); onRowOpen(row) }
      else if (e.key === ' ' && selectable) { e.preventDefault(); shiftHeld.current = e.shiftKey; tick(id, !selected.has(id)) }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const all = [...(e.currentTarget.parentElement?.closest('.dt')?.querySelectorAll<HTMLElement>('[data-row]') ?? [])]
        all[all.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
      }
    },
  })
}
