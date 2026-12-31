import React, { useEffect, useRef, useState } from 'react'
import { sheetCells, sheetRange, sheetTabs } from '@devflow/core/google/api'
import { googleAct, useGoogleData } from '@devflow/kit/google/google'
import { Button, Ghost, ScrollArea } from '@devflow/ui'
import { Trouble } from '@devflow/kit/google/connect'
import { TABS } from './samples'
import { CELLS } from '@devflow/kit/data/samples'

/** 0 → A, 25 → Z, 26 → AA. */
export const columnName = (i: number): string => (i < 26 ? '' : columnName(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26))
const STEP = 200
const MAX_COLUMNS = 78
type Cell = { r: number; c: number }
type Cells = { shown: string[][]; typed: string[][] }

/**
 * A Google Sheet as a grid. Click a cell or move with the arrows; type, or press Enter, to change it; Enter keeps
 * it and goes down, Tab goes right, Escape leaves it as it was. Formulas are typed like in Sheets and worked out by Google.
 */
export function SheetView({ id, canEdit, service }: { id: string; canEdit: boolean; service: 'drive' | 'docs' }) {
  const tabs = useGoogleData('files', `tabs:${id}`, () => sheetTabs(id), TABS)
  const [picked, setPicked] = useState<number | null>(null)
  const tab = tabs.data?.find(t => t.id === picked) ?? tabs.data?.[0]
  if (!tab) return tabs.error ? <Trouble error={tabs.error} service={service} retry={tabs.reload} /> : <Ghost><SheetView id={id} canEdit={canEdit} service={service} /></Ghost>
  return (
    <Ghost on={false}><div className="g-sheet">
      <Grid key={tab.id} id={id} tab={tab} canEdit={canEdit} service={service} />
      <div className="g-sheet-tabs" role="tablist" aria-label="Tabs of this sheet">
        {tabs.data!.map(t => <button key={t.id} type="button" role="tab" aria-selected={t.id === tab.id} onClick={() => setPicked(t.id)}>{t.title}</button>)}
      </div>
    </div></Ghost>
  )
}

function Grid({ id, tab, canEdit, service }: { id: string; tab: { title: string; rows: number; columns: number }; canEdit: boolean; service: 'drive' | 'docs' }) {
  const [limit, setLimit] = useState(STEP)
  const columns = Math.min(tab.columns, MAX_COLUMNS)
  const rows = Math.min(tab.rows, limit)
  const { data, error, reload, patch } = useGoogleData<Cells>('files', `cells:${id}:${tab.title}:${rows}`, () => sheetCells(id, sheetRange(tab.title, `A1:${columnName(columns - 1)}${rows}`)), CELLS)
  // While more rows load, what was there stays.
  const last = useRef<Cells | undefined>(undefined)
  if (data) last.current = data
  const cells = data ?? last.current
  const [at, setAt] = useState<Cell>({ r: 0, c: 0 })
  const [draft, setDraft] = useState<string | null>(null)
  const grid = useRef<HTMLTableElement>(null)
  const moved = useRef(false)
  /** The field was closed with a key, which settled its value: the blur that follows must not write it again. */
  const settled = useRef(false)
  useEffect(() => {
    if (!moved.current || draft !== null) return
    grid.current?.querySelector<HTMLElement>(`[data-at="${at.r}:${at.c}"]`)?.focus()
  }, [at, draft])
  if (!cells) return error ? <Trouble error={error} service={service} retry={reload} /> : <Ghost><Grid id={id} tab={tab} canEdit={canEdit} service={service} /></Ghost>

  // Some empty room around what is filled in, not the sheet's thousand empty rows.
  const used = Math.max(0, ...cells.typed.map(r => r.length))
  const shownRows = Math.min(rows, Math.max(cells.typed.length + 5, 20))
  const shownColumns = Math.min(columns, Math.max(used + 2, 8))
  const typed = (c: Cell) => cells.typed[c.r]?.[c.c] ?? ''
  const go = (r: number, c: number) => { moved.current = true; setAt({ r: Math.max(0, Math.min(shownRows - 1, r)), c: Math.max(0, Math.min(shownColumns - 1, c)) }) }
  const write = (cell: Cell, value: string) => {
    if (value === typed(cell)) return
    const put = (grid: string[][]) => { const next = grid.map(r => [...r]); while (next.length <= cell.r) next.push([]); while (next[cell.r].length < cell.c) next[cell.r].push(''); next[cell.r][cell.c] = value; return next }
    patch(d => ({ shown: put(d.shown), typed: put(d.typed) }))
    void googleAct('sheets.write', { spreadsheetId: id, range: sheetRange(tab.title, `${columnName(cell.c)}${cell.r + 1}`), rows: [[value]] }, { quiet: true })
  }
  const done = (r: number, c: number) => { settled.current = true; write(at, draft!); setDraft(null); go(r, c) }
  const onKey = (e: React.KeyboardEvent) => {
    const { r, c } = at
    if (draft !== null) {
      if (e.key === 'Enter') { e.preventDefault(); done(r + (e.shiftKey ? -1 : 1), c) }
      else if (e.key === 'Tab') { e.preventDefault(); done(r, c + (e.shiftKey ? -1 : 1)) }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); settled.current = true; moved.current = true; setDraft(null) }
      return
    }
    const to = { ArrowUp: [r - 1, c], ArrowDown: [r + 1, c], ArrowLeft: [r, c - 1], ArrowRight: [r, c + 1], Home: [r, 0], End: [r, shownColumns - 1] }[e.key]
    if (to) { e.preventDefault(); go(to[0], to[1]) }
    else if (!canEdit || e.metaKey || e.ctrlKey || e.altKey) return
    else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); setDraft(typed(at)) }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); write(at, '') }
    else if (e.key.length === 1) { e.preventDefault(); setDraft(e.key) }
  }
  return <Ghost on={false}>
    {error && <Trouble error={error} service={service} retry={reload} />}
    {/* Like the bar in Sheets: which cell, and what was typed into it when that isn't what it shows. */}
    <div className="g-cell-bar"><span className="key">{columnName(at.c)}{at.r + 1}</span><span className="g-cell-text">{typed(at) || <span className="faint">{canEdit ? 'Empty. Type to fill it in.' : 'Empty'}</span>}</span></div>
    <ScrollArea axis="both" className="g-grid" focusable={false}>
      <table ref={grid} role="grid" aria-label={tab.title} onKeyDown={onKey}>
        <thead><tr><th aria-label="Row" />{Array.from({ length: shownColumns }, (_, c) => <th key={c} scope="col" data-on={c === at.c || undefined}>{columnName(c)}</th>)}</tr></thead>
        <tbody>{Array.from({ length: shownRows }, (_, r) => (
          <tr key={r}><th scope="row" data-on={r === at.r || undefined}>{r + 1}</th>
            {Array.from({ length: shownColumns }, (_, c) => {
              const here = r === at.r && c === at.c
              const value = cells.shown[r]?.[c] ?? ''
              return (
                <td key={c} data-at={`${r}:${c}`} role="gridcell" aria-selected={here} tabIndex={here ? 0 : -1} data-number={(value !== '' && /^[-+(]?[^\w\s]?\s?[\d.,]+\s?[%)]?$/.test(value)) || undefined}
                  onFocus={() => { if (!here) setAt({ r, c }) }} onDoubleClick={() => { if (canEdit) setDraft(typed({ r, c })) }}>
                  {here && draft !== null
                    ? <input autoFocus value={draft} aria-label={`${columnName(c)}${r + 1}`} onFocus={() => { settled.current = false }} onChange={e => setDraft(e.target.value)} onBlur={() => { if (!settled.current) { write({ r, c }, draft); setDraft(null) } }} />
                    : value && <span className="fade-end">{value}</span>}
                </td>
              )
            })}</tr>
        ))}</tbody>
      </table>
    </ScrollArea>
    {tab.rows > rows && cells.typed.length >= rows - 5 && <div className="g-more"><Button size="s" onClick={() => setLimit(limit + STEP)}>Show more rows</Button></div>}
    {tab.columns > MAX_COLUMNS && <p className="faint g-note">Columns after {columnName(MAX_COLUMNS - 1)} are only shown in Google Sheets.</p>}
  </Ghost>
}
