import { parseRange } from '../docs/office'

/** Cells as read, from Google's Sheets API or from an Excel file. */
export interface SheetPage { sheet?: string; sheets?: string[]; firstRow: number; firstColumn: string; rows: string[][]; formulas?: Record<string, string>; merged?: string[]; cut?: boolean }

const HEADINGS = 5, FOUND = 50

/**
 * Cells for an agent, in as few words as they fit in: rows by their number, without empty rows and empty ends.
 * With `find`, only the rows that hold the text (and the rest of a merged block it is in), and the top rows, where the headings are.
 */
export function sheetAnswer(page: SheetPage, find?: string, asked = false) {
  const filled = page.rows.flatMap((cells, i) => {
    let end = cells.length
    while (end && !cells[end - 1]) end--
    return end ? [{ n: page.firstRow + i, cells: cells.slice(0, end) }] : []
  })
  const areas = (page.merged ?? []).map(name => { const a = parseRange(name); return { name, top: a.top + 1, bottom: a.bottom + 1, left: a.left } })
  const left = parseRange(`${page.firstColumn}1`).left
  const keyed = (rows: typeof filled) => Object.fromEntries(rows.map(r => [r.n, r.cells]))
  const base = { ...(page.sheet ? { sheet: page.sheet } : {}), ...(asked ? {} : { sheets: page.sheets }), ...(page.firstColumn === 'A' ? {} : { firstColumn: page.firstColumn }), ...(page.cut ? { cut: true } : {}) }

  let shown = filled, inBlocks = new Set<number>(), extra = {}
  if (find) {
    const text = find.toLowerCase()
    const hits = filled.filter(r => r.cells.some(c => c.toLowerCase().includes(text)))
    if (!hits.length) return { ...base, rows: {}, note: `No cell${page.sheet ? ` on “${page.sheet}”` : ''} has “${find}”. Other sheets need their name as range.` }
    for (const r of hits.slice(0, FOUND)) {
      inBlocks.add(r.n)
      r.cells.forEach((c, i) => {
        if (!c.toLowerCase().includes(text)) return
        const block = areas.find(a => a.top === r.n && a.left === left + i)
        for (let n = r.n; block && n <= Math.min(block.bottom, r.n + FOUND); n++) inBlocks.add(n)
      })
    }
    shown = filled.filter(r => inBlocks.has(r.n))
    extra = { headings: keyed(filled.slice(0, HEADINGS).filter(r => !inBlocks.has(r.n))), ...(hits.length > FOUND ? { note: `${hits.length} rows have it; these are the first ${FOUND}.` } : {}) }
  } else inBlocks = new Set(shown.map(r => r.n))

  const formulas = Object.entries(page.formulas ?? {}).filter(([cell]) => inBlocks.has(Number(cell.replace(/\D/g, ''))))
  // Only worth the words when someone is after certain cells; writing inside a merged block is refused with the right cell anyway.
  const merged = find || asked ? areas.filter(a => [...inBlocks].some(n => n >= a.top && n <= a.bottom)).map(a => a.name) : []
  return { ...base, ...extra, rows: keyed(shown), ...(formulas.length ? { formulas: Object.fromEntries(formulas) } : {}), ...(merged.length ? { merged: merged.join(' ') } : {}) }
}
