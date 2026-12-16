import type JSZip from 'jszip'

/*
 * The cells of an Excel file (.xlsx), read on this device: what each sheet says, not how it looks. Formulas show the
 * result Excel saved with them. Colours, charts and pictures are left out; Google's or Excel's own view has those.
 */

export interface XlsxSheet { name: string; /** Row by row, every row as wide as the widest. */ rows: string[][]; /** There were more rows or columns than are read. */ cut: boolean }
export const MAX_ROWS = 20_000, MAX_COLUMNS = 200

const all = (from: Document | Element, tag: string) => [...from.getElementsByTagNameNS('*', tag)]
/** A sheet's text, without the reading aids some Japanese files carry beside it. */
const textOf = (el: Element) => all(el, 't').filter(t => (t.parentNode as Element).localName !== 'rPh').map(t => t.textContent ?? '').join('')

/** "BC12" → 54: the column, from 0. */
export const columnOf = (ref: string) => [...(/^[A-Z]+/.exec(ref)?.[0] ?? 'A')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
/** 54 → "BC". */
export const columnName = (i: number): string => (i < 0 ? '' : columnName(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)))

type Kind = 'date' | 'time' | 'both' | 'elapsed' | 'percent' | null
const BUILT_IN: Record<number, Kind> = { 9: 'percent', 10: 'percent', 14: 'date', 15: 'date', 16: 'date', 17: 'date', 18: 'time', 19: 'time', 20: 'time', 21: 'time', 22: 'both', 45: 'time', 46: 'elapsed', 47: 'time' }
/** What a number format makes of a number. Text in quotes, colours and escaped letters don't count. */
export function kindOfFormat(code: string): Kind {
  const c = code.replace(/"[^"]*"|\\.|_.|\*./g, '').replace(/\[(?![hms]+\])[^\]]*\]/gi, '').split(';')[0].toLowerCase()
  if (c.includes('%')) return 'percent'
  if (/\[[hms]+\]/.test(c)) return 'elapsed'
  const day = /[yd]|mmm/.test(c), time = /[hs]/.test(c)
  return day && time ? 'both' : day ? 'date' : time ? 'time' : /^m+$/.test(c) ? 'date' : null
}

export function showNumber(raw: string, kind: Kind, from1904 = false): string {
  const n = Number(raw)
  if (raw === '' || Number.isNaN(n)) return raw
  if (kind === 'percent') return `${Number((n * 100).toFixed(2))}%`
  if (!kind || n < 0) return String(Number(n.toPrecision(12)))
  // Hours worked and the like: they go on past 24.
  if (kind === 'elapsed') { const m = Math.round(n * 1440); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` }
  // Excel counts days from 30 December 1899 (or 1904, in old files from a Mac); the time is the part of a day.
  const at = new Date(Math.round((n - 25569 + (from1904 ? 1462 : 0)) * 86_400) * 1000)
  if (Number.isNaN(at.getTime())) return raw
  const day = at.toLocaleDateString(undefined, { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' })
  const time = at.toLocaleTimeString(undefined, { timeZone: 'UTC', hour: '2-digit', minute: '2-digit' })
  return kind === 'date' ? day : kind === 'time' ? time : `${day}, ${time}`
}

export async function readXlsx(bytes: Uint8Array): Promise<XlsxSheet[]> {
  const { default: Zip } = await import('jszip')
  const zip: JSZip = await Zip.loadAsync(bytes)
  const xml = async (path: string) => { const f = zip.file(path); return f && new DOMParser().parseFromString(await f.async('string'), 'application/xml') }
  const book = await xml('xl/workbook.xml'), rels = await xml('xl/_rels/workbook.xml.rels')
  if (!book || !rels) throw new Error('Not an Excel workbook')
  const from1904 = all(book, 'workbookPr').some(p => ['1', 'true'].includes(p.getAttribute('date1904') ?? ''))
  const paths = new Map(all(rels, 'Relationship').map(r => { const to = r.getAttribute('Target') ?? ''; return [r.getAttribute('Id'), to.startsWith('/') ? to.slice(1) : `xl/${to}`] }))
  const strings = all((await xml('xl/sharedStrings.xml')) ?? new Document(), 'si').map(textOf)
  const styles = await xml('xl/styles.xml')
  const custom = new Map(styles ? all(styles, 'numFmt').map(f => [Number(f.getAttribute('numFmtId')), kindOfFormat(f.getAttribute('formatCode') ?? '')]) : [])
  const kinds = styles ? all(styles, 'cellXfs').flatMap(x => all(x, 'xf')).map(x => { const id = Number(x.getAttribute('numFmtId')); return custom.get(id) ?? BUILT_IN[id] ?? null }) : []

  const sheets: XlsxSheet[] = []
  for (const s of all(book, 'sheet')) {
    if (s.getAttribute('state')?.toLowerCase().includes('hidden')) continue
    const doc = await xml(paths.get([...s.attributes].find(a => a.localName === 'id')?.value ?? null) ?? '')
    if (!doc) continue // a chart on a sheet of its own
    const rows: string[][] = []
    let cut = false, wide = 0
    for (const r of all(doc, 'row')) {
      const at = Number(r.getAttribute('r') ?? rows.length + 1) - 1
      if (at >= MAX_ROWS) { cut = true; break }
      const row: string[] = []
      for (const c of all(r, 'c')) {
        const ref = c.getAttribute('r'), i = ref ? columnOf(ref) : row.length
        if (i >= MAX_COLUMNS) { cut = true; break }
        const v = all(c, 'v')[0]?.textContent ?? '', type = c.getAttribute('t')
        row[i] = type === 's' ? strings[Number(v)] ?? '' : type === 'inlineStr' ? textOf(c) : type === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : type === 'str' || type === 'e' ? v : showNumber(v, kinds[Number(c.getAttribute('s') ?? 0)] ?? null, from1904)
      }
      // Formatting alone makes cells: only what says something counts.
      const last = row.reduce((l, v, i) => (v ? i : l), -1)
      if (last < 0) continue
      wide = Math.max(wide, last + 1)
      rows[at] = row
    }
    sheets.push({ name: s.getAttribute('name') ?? `Sheet ${sheets.length + 1}`, cut, rows: Array.from(rows, r => Array.from({ length: wide }, (_, i) => r?.[i] ?? '')) })
  }
  return sheets
}
