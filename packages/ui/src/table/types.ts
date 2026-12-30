import { createContext, type ReactNode } from 'react'
import type { ArtName } from '../Art'
import type { MenuEntry } from '../Menu'
import type { SavedView, TableColumn, TableFilter, TableState, TableView } from '../table-model'

/**
 * Where a table under it puts its toolbar, so a screen with a heading of its own has one bar and not two.
 * Undefined: above its rows, as usual. Null: the heading isn't there yet.
 */
export const TableBar = createContext<HTMLElement | null | undefined>(undefined)

export interface BulkAction<T> {
  id: string
  label: string
  icon?: ReactNode
  danger?: boolean
  disabled?: boolean
  /** `clear` empties the selection, for an action that's done with it. */
  run: (rows: T[], clear: () => void, format?: string) => void
  /** What it can be made into: pressing it asks which, and `run` gets the value. */
  formats?: MenuEntry<string>[]
}

/** A way to show the rows that only one screen has (a board, a timeline). It gets what the search and filters leave. */
export interface TableCustomView<T> {
  id: string
  label: string
  icon: ReactNode
  /** Only the rows of the current page, with the pager under it. Without it: every row. */
  paged?: boolean
  /** False when it has an order of its own (a timeline), so none is offered. */
  sortable?: boolean
  /** `narrowed`: a search or filter is on, so this isn't everything there is. */
  render: (rows: T[], info: { narrowed: boolean; sorted: boolean; /** The box that ticks a row, while several are being selected; null otherwise. */ tick: (row: T) => ReactNode }) => ReactNode
}

export type CardTone = 'accent' | 'blue' | 'green' | 'amber' | 'red' | 'violet'

export interface DataTableProps<T> {
  data: T[]
  columns: TableColumn<T>[]
  getRowId: (row: T) => string
  /** The table's accessible name (and its caption). */
  label: string
  /** What a row is, singular and plural, for counts and empty states. */
  noun?: readonly [string, string]
  filters?: TableFilter<T>[]
  searchable?: boolean
  searchPlaceholder?: string
  /** The search is done elsewhere (a server): what is typed goes there, and the rows are shown as they come. */
  remoteSearch?: { value: string; onSearch: (text: string) => void }
  /**
   * The rows come from a server a part at a time, and how many there are isn't known. The pager offers one page past
   * what is here, and `load` is called when a page needs more. Null when everything is here.
   */
  more?: { load: () => void; loading: boolean; failed?: boolean } | null
  /** What the rows are of (a folder, a search): when it changes, the first page is shown. */
  pageKey?: string
  /** Makes rows expandable: the panel opens under the row (or at a card's foot). */
  renderDetail?: (row: T) => ReactNode
  /** Opens a row from a click anywhere on it, or Enter; its own links and buttons keep their clicks. */
  onRowOpen?: (row: T) => void
  /** Rows that can be dragged somewhere (onto a folder): what a drag carries, as a type and a value. */
  rowDrag?: (row: T) => { type: string; value: string } | undefined
  /** The row's own buttons or menu, at the row's end and a card's top. */
  rowActions?: (row: T) => ReactNode
  /** Tick rows (the default), in every view; a dock then offers the bulk actions and a download of them. */
  selectable?: boolean
  bulkActions?: (rows: T[]) => BulkAction<T>[]
  /**
   * Every list can be saved as a table; a 'download' among the bulk actions adds what it makes, and is offered for all
   * rows at once too. This does that instead when no filter is on, for a list that isn't all here: more pages, or
   * folders beside it. It says false for a format it leaves to the bulk action.
   */
  downloadAll?: (format?: string) => unknown
  /** The screen's own buttons, at the toolbar's end ("New issue"). */
  actions?: ReactNode
  /** Rows under headings, in the order each heading first appears on the page. */
  groupBy?: (row: T) => string
  pageSizes?: number[]
  defaultState?: Partial<TableState>
  onStateChange?: (state: TableState) => void
  defaultView?: TableView
  /** Offer the cards view (default true). */
  cards?: boolean
  /** Offer the table view (default true). With `cards` off too and one own view, there is no view switch. */
  table?: boolean
  /** The picture that leads a row's card: what kind of thing it is, in its colour. The title's own icon then steps aside. */
  cardIcon?: (row: T) => { icon: ReactNode; tone?: CardTone }
  /** The screen's own card, in place of the one made of the columns. */
  renderCard?: (row: T, tick: ReactNode) => ReactNode
  /** Class of the list those cards are in: its grid. */
  cardsClassName?: string
  /** The screen's own views, before the table and the cards. */
  views?: TableCustomView<T>[]
  /** Between the toolbar and the rows: the line that adds one. */
  top?: ReactNode
  /** First in the toolbar, before the search: a switch that picks what the table holds. */
  lead?: ReactNode
  /** Names the file of a table download; else the label does. */
  exportName?: string
  /** Remembers view, density and hidden columns in this browser under this key. */
  persistKey?: string
  /** Offer to keep a search with its filters under a name. Needs a persistKey. */
  savable?: boolean
  loading?: boolean
  error?: string | null
  onReload?: () => void
  reloading?: boolean
  /** When there are no rows at all (not "none match"). */
  empty?: { art?: ArtName; title?: string; body?: ReactNode; action?: ReactNode }
  /** Caps the table's height; it then scrolls inside with the header pinned. */
  maxHeight?: string
  className?: string
}

export const plural = (n: number, noun: readonly [string, string]) => `${n.toLocaleString()} ${n === 1 ? noun[0] : noun[1]}`
export const INTERACTIVE = 'a, button, input, select, textarea, label, [role="checkbox"], [role="combobox"], [role="menuitem"]'

export interface SavedProps { list: SavedView[]; now?: SavedView; canSave: boolean; open: (v: SavedView) => void; save: (name: string) => void; remove: (name: string) => void }
