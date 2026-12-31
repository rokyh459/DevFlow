import { describe, expect, it } from 'vitest'
import {
  applyFilters, applySearch, applySort, countOptions, isDefaultState, nextSort, pageWindow, tableRows,
  EMPTY_STATE, type TableColumn, type TableFilter, type TableOptionFilter,
} from '@devflow/ui/table-model'
import { tableFile } from '@devflow/core/export/table'

interface Row { id: string; name: string; status: string; tags: string[]; points: number | null; due: string | null }
const rows: Row[] = [
  { id: '1', name: 'José merge', status: 'open', tags: ['sync'], points: 3, due: '2026-12-01' },
  { id: '2', name: 'Write docs', status: 'done', tags: ['docs', 'sync'], points: null, due: '2026-12-10' },
  { id: '3', name: 'item 10', status: 'open', tags: [], points: 1, due: null },
  { id: '4', name: 'item 9', status: 'blocked', tags: ['docs'], points: 8, due: '2026-12-20' },
]
const columns: TableColumn<Row>[] = [
  { id: 'name', header: 'Name', cell: r => r.name, sortValue: r => r.name },
  { id: 'points', header: 'Points', cell: r => r.points, sortValue: r => r.points },
  { id: 'status', header: 'Status', cell: r => r.status, searchValue: r => r.status },
]
const status: TableOptionFilter<Row> = { id: 'status', label: 'Status', options: [], value: r => r.status }
const tags: TableOptionFilter<Row> = { id: 'tags', label: 'Tags', options: [], value: r => r.tags }
const due: TableFilter<Row> = { kind: 'date-range', id: 'due', label: 'Due', value: r => r.due }
const ids = (rs: Row[]) => rs.map(r => r.id)

describe('table model', () => {
  it('searches every word, in any order, ignoring case and accents', () => {
    expect(ids(applySearch(rows, columns, 'jose'))).toEqual(['1'])
    expect(ids(applySearch(rows, columns, 'OPEN item'))).toEqual(['3'])
    expect(ids(applySearch(rows, columns, '  '))).toEqual(['1', '2', '3', '4'])
  })

  it('filters: any picked value within a filter, every filter must pass', () => {
    expect(ids(applyFilters(rows, [status], { status: ['open', 'blocked'] }))).toEqual(['1', '3', '4'])
    expect(ids(applyFilters(rows, [status, tags], { status: ['open', 'done'], tags: ['sync'] }))).toEqual(['1', '2'])
    expect(ids(applyFilters(rows, [status], { status: [] }))).toEqual(['1', '2', '3', '4'])
  })

  it('filters a date range, either end open, rows without a date drop out', () => {
    expect(ids(applyFilters(rows, [due], { due: ['2026-12-05', ''] }))).toEqual(['2', '4'])
    expect(ids(applyFilters(rows, [due], { due: ['', '2026-12-10'] }))).toEqual(['1', '2'])
  })

  it('counts each option, multi-valued rows counting once per value', () => {
    expect([...countOptions(rows, tags)]).toEqual([['sync', 2], ['docs', 2]])
  })

  it('sorts naturally and stably, blanks last either way', () => {
    expect(applySort(rows, columns, { id: 'name', direction: 'asc' }).map(r => r.name)).toEqual(['item 9', 'item 10', 'José merge', 'Write docs'])
    expect(ids(applySort(rows, columns, { id: 'points', direction: 'asc' }))).toEqual(['3', '1', '4', '2'])
    expect(ids(applySort(rows, columns, { id: 'points', direction: 'desc' }))).toEqual(['4', '1', '3', '2'])
  })

  it('cycles a header: ascending, descending, off', () => {
    expect(nextSort(null, 'a')).toEqual({ id: 'a', direction: 'asc' })
    expect(nextSort({ id: 'a', direction: 'asc' }, 'a')).toEqual({ id: 'a', direction: 'desc' })
    expect(nextSort({ id: 'a', direction: 'desc' }, 'a')).toBeNull()
    expect(nextSort({ id: 'a', direction: 'desc' }, 'b')).toEqual({ id: 'b', direction: 'asc' })
  })

  it('keeps the pager at seven slots', () => {
    expect(pageWindow(1, 5)).toEqual([1, 2, 3, 4, 5])
    expect(pageWindow(2, 20)).toEqual([1, 2, 3, 4, 5, null, 20])
    expect(pageWindow(10, 20)).toEqual([1, null, 9, 10, 11, null, 20])
    expect(pageWindow(19, 20)).toEqual([1, null, 16, 17, 18, 19, 20])
  })

  it('exports CSV safely and JSON by heading', () => {
    const tricky: Row[] = [{ id: 'x', name: '=SUM(A1), "quoted"', status: 'open', tags: [], points: 2, due: null }]
    expect(tableFile('t', tableRows(tricky, columns), 'csv').read()).toBe('\uFEFFName,Points,Status\r\n"\'=SUM(A1), ""quoted""",2,open')
    expect(JSON.parse(tableFile('t', tableRows(tricky, columns), 'json').read() as string)).toEqual([{ Name: '=SUM(A1), "quoted"', Points: 2, Status: 'open' }])
  })

  it('knows when the query is back to where it started', () => {
    expect(isDefaultState({ ...EMPTY_STATE, filters: { status: [] }, page: 3 }, EMPTY_STATE)).toBe(true)
    expect(isDefaultState({ ...EMPTY_STATE, search: 'x' }, EMPTY_STATE)).toBe(false)
  })
})
