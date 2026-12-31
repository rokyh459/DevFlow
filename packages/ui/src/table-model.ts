import type { ReactNode } from 'react'

/**
 * The data side of DataTable: columns, filters, the query state, and the pure functions that search, filter,
 * count, sort, page and export rows. No React here, so all of it is unit-tested (packages/ui/test/table-model.test.ts).
 */

export type SortDirection = 'asc' | 'desc'
export interface TableSort { id: string; direction: SortDirection }
/** 'table', 'cards', or the id of one of the screen's own views. */
export type TableView = string
export type TableDensity = 'comfortable' | 'compact'

/** Everything a query depends on. */
export interface TableState {
  search: string
  sort: TableSort | null
  /** Filter id → the values picked; a row passes an option filter when it carries any of them. A date filter holds [from, to]. */
  filters: Record<string, string[]>
  /** One-based. */
  page: number
  pageSize: number
}

type SortKey = string | number | boolean | Date | null | undefined

export interface TableColumn<T> {
  id: string
  /** Plain text: also the card's field label, the column picker's name and the export's heading. */
  header: string
  cell: (row: T) => ReactNode
  /** What the column sorts by; giving one makes it sortable. */
  sortValue?: (row: T) => SortKey
  /** What search reads; defaults to the export value, then the sort value, when they're text. */
  searchValue?: (row: T) => string
  /** What CSV/JSON export writes; defaults to the search value, then the sort value. */
  exportValue?: (row: T) => string | number | boolean | Date | null | undefined
  align?: 'start' | 'center' | 'end'
  /** A CSS width for the column (`8rem`, `20%`). */
  width?: string
  /** False keeps it out of the column picker: it's always shown. */
  hideable?: boolean
  hiddenByDefault?: boolean
  /**
   * Where it goes on a card: `title` leads with `badge` beside it; `subtitle`, then every `meta`, make the quiet line
   * under it (so what they say must be clear without a label); `plain` goes in the row below, unlabelled (pills, a
   * progress bar, a sentence); `hidden` stays off. Else a labelled field.
   */
  card?: 'title' | 'badge' | 'subtitle' | 'meta' | 'plain' | 'field' | 'hidden'
  /** What a card shows in place of `cell` ("3 files", not "3"). Null leaves it out: a card has no empty values. */
  cardCell?: (row: T) => ReactNode
  /** Classes on every cell of the column. */
  className?: string
}

export interface TableFilterOption { value: string; label: string; icon?: ReactNode }

/** Picked from a list; a row passes when it carries any picked value. */
export interface TableOptionFilter<T> {
  kind?: 'options'
  id: string
  label: string
  options: TableFilterOption[]
  value: (row: T) => string | readonly string[] | null | undefined
}

/** A span of days, `[from, to]` as YYYY-MM-DD; either end may be blank. */
export interface TableDateFilter<T> {
  kind: 'date-range'
  id: string
  label: string
  value: (row: T) => Date | string | number | null | undefined
}

export type TableFilter<T> = TableOptionFilter<T> | TableDateFilter<T>

export const isDateFilter = <T>(f: TableFilter<T>): f is TableDateFilter<T> => f.kind === 'date-range'
export const isSortable = <T>(c: TableColumn<T>) => c.sortValue !== undefined

export const PAGE_SIZES = [10, 25, 50, 100]
export const EMPTY_STATE: TableState = { search: '', sort: null, filters: {}, page: 1, pageSize: 10 }

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const pad = (n: number) => String(n).padStart(2, '0')

/** The local calendar day (a late-evening time isn't read as tomorrow in UTC). */
export function dayOf(value: Date | string | number | null | undefined): string | null {
  if (value == null || value === '') return null
  if (typeof value === 'string') return value.slice(0, 10)
  const d = typeof value === 'number' ? new Date(value) : value
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Lower case without accents, so "jose" finds "José". */
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

function searchText<T>(c: TableColumn<T>, row: T): string {
  if (c.searchValue) return c.searchValue(row)
  const e = c.exportValue?.(row)
  if (typeof e === 'string') return e
  const s = c.sortValue?.(row)
  return typeof s === 'string' ? s : ''
}

const haystacks = new WeakMap<readonly unknown[], { columns: unknown; texts: string[] }>()
/** One folded line per row, built once per data and columns, so a keystroke only scans strings. */
function haystacksOf<T>(rows: T[], columns: TableColumn<T>[]) {
  const hit = haystacks.get(rows)
  if (hit && hit.columns === columns) return hit.texts
  const texts = rows.map(r => fold(columns.map(c => searchText(c, r)).join('\n')))
  haystacks.set(rows, { columns, texts })
  return texts
}

/** Every word typed must appear somewhere in the row, in any order. */
export function applySearch<T>(rows: T[], columns: TableColumn<T>[], search: string): T[] {
  const words = fold(search).split(/\s+/).filter(Boolean)
  if (!words.length) return rows
  const texts = haystacksOf(rows, columns)
  return rows.filter((_, i) => words.every(w => texts[i].includes(w)))
}

const valuesOf = <T>(f: TableOptionFilter<T>, row: T): readonly string[] => {
  const v = f.value(row)
  return v == null ? [] : typeof v === 'string' ? [v] : v
}

export function applyFilters<T>(rows: T[], filters: TableFilter<T>[], active: Record<string, string[]>): T[] {
  const live = filters.filter(f => (active[f.id] ?? []).some(Boolean))
  if (!live.length) return rows
  return rows.filter(row => live.every(f => {
    const picked = active[f.id] ?? []
    if (!isDateFilter(f)) return valuesOf(f, row).some(v => picked.includes(v))
    const day = dayOf(f.value(row))
    const [from = '', to = ''] = picked
    return day !== null && (!from || day >= from) && (!to || day <= to)
  }))
}

/** How many rows carry each option, counted with every other filter applied but not this one. */
export function countOptions<T>(rows: T[], f: TableOptionFilter<T>): Map<string, number> {
  const counts = new Map<string, number>()
  for (const row of rows) for (const v of valuesOf(f, row)) counts.set(v, (counts.get(v) ?? 0) + 1)
  return counts
}

const blank = (v: SortKey) => v == null || v === ''
function compare(a: SortKey, b: SortKey) {
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime()
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b)
  return collator.compare(String(a), String(b))
}

/** Stable; blanks sink to the end whichever way the column runs. */
export function applySort<T>(rows: T[], columns: TableColumn<T>[], sort: TableSort | null): T[] {
  const read = sort ? columns.find(c => c.id === sort.id)?.sortValue : undefined
  if (!sort || !read) return rows
  const sign = sort.direction === 'asc' ? 1 : -1
  return rows
    .map((row, i) => ({ row, i, k: read(row) }))
    .sort((a, b) => (blank(a.k) || blank(b.k) ? Number(blank(a.k)) - Number(blank(b.k)) || a.i - b.i : sign * compare(a.k, b.k) || a.i - b.i))
    .map(x => x.row)
}

/** A header click: ascending, then descending, then off. */
export function nextSort(sort: TableSort | null, id: string): TableSort | null {
  if (sort?.id !== id) return { id, direction: 'asc' }
  return sort.direction === 'asc' ? { id, direction: 'desc' } : null
}

export const pageCountOf = (total: number, size: number) => Math.max(1, Math.ceil(total / size))

/** Page numbers to show, null for an ellipsis; always seven slots, so the pager keeps its width. */
export function pageWindow(page: number, count: number): (number | null)[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1)
  if (page <= 4) return [1, 2, 3, 4, 5, null, count]
  if (page >= count - 3) return [1, null, count - 4, count - 3, count - 2, count - 1, count]
  return [1, null, page - 1, page, page + 1, null, count]
}

export function isDefaultState(s: TableState, initial: TableState) {
  const picked = (f: Record<string, string[]>) => Object.entries(f).filter(([, v]) => v.some(Boolean)).map(([k, v]) => `${k}=${[...v].sort().join('|')}`).sort().join('&')
  return s.search === initial.search && s.sort?.id === initial.sort?.id && s.sort?.direction === initial.sort?.direction
    && picked(s.filters) === picked(initial.filters)
}

/* ── Export ─────────────────────────────────────── */

/** What a cell says, for a file: words before the number or date it is sorted by, but a number or date when that is what it is. */
const exported = <T>(c: TableColumn<T>, row: T): unknown => {
  const own = c.exportValue?.(row)
  if (own !== undefined) return own
  const sort = c.sortValue?.(row), words = c.searchValue?.(row)
  return sort instanceof Date || typeof sort === 'string' ? sort : words || (sort ?? words)
}
/** The rows for a file, the first with the names. */
export const tableRows = <T>(rows: T[], columns: TableColumn<T>[]): unknown[][] => [columns.map(c => c.header), ...rows.map(r => columns.map(c => exported(c, r)))]

export function csvCell(value: unknown): string {
  const text = value == null ? '' : value instanceof Date ? value.toISOString() : String(value)
  // A leading = + - @ would run as a formula in a spreadsheet.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

export function download(name: string, content: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/* ── Remembered per table: view, density, hidden columns ─────────────── */

/** A search, filters and order kept under a name, to come back to with a click. */
export interface SavedView { name: string; search: string; filters: Record<string, string[]>; sort: TableSort | null }
export interface TablePrefs { view: TableView; density: TableDensity; hidden: string[]; saved?: SavedView[] }

/** What was kept, without anything that isn't a saved view (written by hand, or by another version). */
export function readSaved(raw: unknown): SavedView[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((v): SavedView[] => {
    if (typeof v?.name !== 'string' || !v.name.trim()) return []
    const filters = Object.fromEntries(Object.entries(v.filters && typeof v.filters === 'object' ? v.filters : {})
      .filter((e): e is [string, string[]] => Array.isArray(e[1]) && e[1].every(x => typeof x === 'string')))
    const sort = typeof v.sort?.id === 'string' && (v.sort.direction === 'asc' || v.sort.direction === 'desc') ? { id: v.sort.id, direction: v.sort.direction } : null
    return [{ name: v.name, search: typeof v.search === 'string' ? v.search : '', filters, sort }]
  })
}
const PREFIX = 'devflow-table:'

/** The `persistKey` of a list that every project has: each project's page remembers its own view. */
export const pageViewKey = (list: string, projectId?: string | null) => (projectId ? `${list}:${projectId}` : list)

export function readPrefs(key: string): Partial<TablePrefs> {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFIX + key) ?? '{}') as Partial<TablePrefs>
    return {
      ...(typeof raw.view === 'string' ? { view: raw.view } : {}),
      ...(raw.density === 'comfortable' || raw.density === 'compact' ? { density: raw.density } : {}),
      ...(Array.isArray(raw.hidden) ? { hidden: raw.hidden.filter(x => typeof x === 'string') } : {}),
      ...(raw.saved ? { saved: readSaved(raw.saved) } : {}),
    }
  } catch { return {} }
}

export function writePrefs(key: string, prefs: TablePrefs) {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(prefs)) } catch { /* storage is a convenience */ }
}
