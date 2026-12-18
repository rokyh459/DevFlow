import JSZip from 'jszip'
import { columnName, columnOf, kindOfFormat, showNumber } from './xlsx'

/*
 * Office files for agents: cells of an Excel workbook read and changed, the text of Word and PowerPoint files read.
 * Agents' tools run in the service worker, which has no DOMParser, so the XML is read as text. A change rewrites only
 * the cells it names: everything else in the file (looks, dropdowns, charts, other sheets) is kept byte for byte.
 */

export type CellValue = string | number | boolean | null
export class OfficeError extends Error {}

const MAX_CELLS = 20_000
const attr = (attrs: string, name: string) => new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs)?.slice(1).find(v => v !== undefined)
const decode = (s: string) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|quot|apos|amp));/gi, (_, hex, dec, name) =>
  name ? ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' } as Record<string, string>)[name.toLowerCase()] : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec)))
// Control characters can't be in XML at all.
const encode = (s: string) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

interface Tag { attrs: string; inner: string; at: number; end: number; prefix: string }
/** Every element of a name (which must not hold another of the same name), with or without a namespace prefix. */
function tags(xml: string, name: string): Tag[] {
  return [...xml.matchAll(new RegExp(`<((?:\\w+:)?)${name}(?=[\\s/>])([^>]*?)(?:/>|>([\\s\\S]*?)</\\1${name}\\s*>)`, 'g'))]
    .map(m => ({ prefix: m[1], attrs: m[2], inner: m[3] ?? '', at: m.index, end: m.index + m[0].length }))
}
const plainText = (xml: string) => tags(xml.replace(/<((?:\w+:)?)rPh[\s>][\s\S]*?<\/\1rPh>/g, ''), 't').map(t => decode(t.inner)).join('')

async function unzip(bytes: Uint8Array) {
  // The older .doc, .xls and .ppt, and files with a password, are another format altogether.
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new OfficeError('This is an old Office file (.xls, .doc, .ppt) or one with a password. Open it in Google and save it as a newer one first.')
  try { return await JSZip.loadAsync(bytes) } catch { throw new OfficeError('This file isn’t a readable Office file.') }
}
const part = async (zip: JSZip, path: string) => (await zip.file(path)?.async('string')) ?? ''
const targets = (rels: string, base: string) => new Map(tags(rels, 'Relationship').map(r => { const to = decode(attr(r.attrs, 'Target') ?? ''); return [attr(r.attrs, 'Id'), to.startsWith('/') ? to.slice(1) : `${base}/${to}`] as const }))

/* ── Excel ── */

export interface Area { sheet: string | null; top: number; left: number; bottom: number; right: number }
/** "'Day 1'!B2:D9", "B2" or "Sheet1" (all of it). Rows and columns count from 0. */
export function parseRange(range: string): Area {
  const cells = /^(?:(?:'((?:[^']|'')+)'|([^'!]+))!)?\$?([A-Z]{1,3})\$?([1-9]\d*)(?::\$?([A-Z]{1,3})\$?([1-9]\d*))?$/i.exec(range.trim())
  if (!cells) {
    const name = /^'((?:[^']|'')+)'!?$/.exec(range.trim())?.[1].replace(/''/g, "'") ?? range.trim().replace(/!$/, '')
    if (!name || name.includes('!')) throw new OfficeError(`“${range}” isn’t a range. Write it like 'Sheet name'!A1:F50.`)
    return { sheet: name, top: 0, left: 0, bottom: Infinity, right: Infinity }
  }
  const [, quoted, bare, c1, r1, c2 = c1, r2 = r1] = cells
  const a = columnOf(c1.toUpperCase()), b = columnOf(c2.toUpperCase()), t = Number(r1) - 1, u = Number(r2) - 1
  return { sheet: quoted?.replace(/''/g, "'") ?? bare ?? null, top: Math.min(t, u), left: Math.min(a, b), bottom: Math.max(t, u), right: Math.max(a, b) }
}
const refOf = (row: number, column: number) => `${columnName(column)}${row + 1}`

async function openBook(bytes: Uint8Array) {
  const zip = await unzip(bytes)
  const book = await part(zip, 'xl/workbook.xml')
  if (!book) throw new OfficeError('This isn’t an Excel workbook (.xlsx).')
  const paths = targets(await part(zip, 'xl/_rels/workbook.xml.rels'), 'xl')
  const sheets = tags(book, 'sheet').map(s => ({ name: decode(attr(s.attrs, 'name') ?? ''), path: paths.get(attr(s.attrs, '(?:\\w+:)id')) ?? '', hidden: /hidden/i.test(attr(s.attrs, 'state') ?? '') })).filter(s => zip.file(s.path) && s.path.includes('worksheets'))
  if (!sheets.length) throw new OfficeError('This workbook has no sheets with cells.')
  const styles = await part(zip, 'xl/styles.xml')
  const custom = new Map(tags(styles, 'numFmt').map(f => [Number(attr(f.attrs, 'numFmtId')), decode(attr(f.attrs, 'formatCode') ?? '')]))
  const builtIn: Record<number, string> = { 9: '0%', 10: '0%', 14: 'd/m/yy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm', 19: 'h:mm:ss', 20: 'h:mm', 21: 'h:mm:ss', 22: 'd/m/yy h:mm', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss' }
  const kinds = tags(tags(styles, 'cellXfs')[0]?.inner ?? '', 'xf').map(x => { const id = Number(attr(x.attrs, 'numFmtId')); return kindOfFormat(custom.get(id) ?? builtIn[id] ?? '') })
  return { zip, book, sheets, kinds, from1904: /<(?:\w+:)?workbookPr[^>]*date1904\s*=\s*["'](?:1|true)/.test(book), strings: tags(await part(zip, 'xl/sharedStrings.xml'), 'si').map(s => plainText(s.inner)) }
}
type Book = Awaited<ReturnType<typeof openBook>>
function sheetOf(book: Book, name: string | null) {
  const found = name === null ? book.sheets.find(s => !s.hidden) ?? book.sheets[0] : book.sheets.find(s => s.name === name) ?? book.sheets.find(s => s.name.toLowerCase() === name.toLowerCase())
  if (!found) throw new OfficeError(`There is no sheet “${name}”. The sheets are: ${book.sheets.map(s => s.name).join(', ')}.`)
  return found
}

interface Row { tag: Tag; n: number; cells: { tag: Tag; column: number }[] }
function rowsOf(data: string): Row[] {
  let n = -1
  return tags(data, 'row').map(tag => {
    n = Number(attr(tag.attrs, 'r') ?? n + 2) - 1
    let column = -1
    return { tag, n, cells: tags(tag.inner, 'c').map(c => { const ref = attr(c.attrs, 'r'); column = ref ? columnOf(ref) : column + 1; return { tag: c, column } }) }
  })
}
function shown(book: Book, c: Tag): string {
  const v = decode(tags(c.inner, 'v')[0]?.inner ?? ''), type = attr(c.attrs, 't')
  return type === 's' ? (v === '' ? '' : book.strings[Number(v)] ?? '') : type === 'inlineStr' ? plainText(c.inner) : type === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : type === 'str' || type === 'e' || type === 'd' ? v
    : showNumber(v, book.kinds[Number(attr(c.attrs, 's') ?? 0)] ?? null, book.from1904)
}
const formulaOf = (c: Tag) => { const f = tags(c.inner, 'f')[0]; return f ? `=${decode(f.inner) || '(shared)'}` : undefined }
const mergesOf = (xml: string) => tags(xml, 'mergeCell').map(m => parseRange(attr(m.attrs, 'ref') ?? 'A1'))

export interface ExcelPage { sheet: string; sheets: string[]; firstRow: number; firstColumn: string; rows: string[][]; formulas?: Record<string, string>; merged?: string[]; cut?: boolean }
/** Cells as they show in Excel, with the formulas behind them and which cells are merged (a merged block's value is in its first cell). */
export const readExcel = async (bytes: Uint8Array, range = ''): Promise<ExcelPage> => readPage(await openBook(bytes), range)
async function readPage(book: Book, range: string): Promise<ExcelPage> {
  // A name of a sheet that reads like a cell ("Q4") is still a sheet.
  const whole = book.sheets.find(s => s.name === range.trim())
  const area: Area = !range.trim() || whole ? { sheet: whole?.name ?? null, top: 0, left: 0, bottom: Infinity, right: Infinity } : parseRange(range)
  const sheet = sheetOf(book, area.sheet)
  const xml = await part(book.zip, sheet.path)
  const rows: string[][] = [], formulas: Record<string, string> = {}
  let cells = 0, cut = false
  for (const r of rowsOf(tags(xml, 'sheetData')[0]?.inner ?? '')) {
    if (r.n < area.top || r.n > area.bottom || cut) continue
    for (const { tag, column } of r.cells) {
      if (column < area.left || column > area.right) continue
      const value = shown(book, tag), formula = formulaOf(tag)
      if (!value && !formula) continue // looks only
      if (++cells > MAX_CELLS) { cut = true; break }
      if (formula) formulas[refOf(r.n, column)] = formula
      const row = (rows[r.n - area.top] ??= [])
      row[column - area.left] = value
    }
  }
  const merged = mergesOf(xml).filter(m => m.bottom >= area.top && m.top <= Math.min(area.bottom, area.top + rows.length - 1) && m.right >= area.left && m.left <= area.right).slice(0, 500).map(m => `${refOf(m.top, m.left)}:${refOf(m.bottom, m.right)}`)
  return {
    sheet: sheet.name, sheets: book.sheets.map(s => s.name), firstRow: area.top + 1, firstColumn: columnName(area.left),
    rows: Array.from(rows, r => Array.from(r ?? [], v => v ?? '')), ...(Object.keys(formulas).length ? { formulas } : {}), ...(merged.length ? { merged } : {}), ...(cut ? { cut } : {}),
  }
}

/** 2026-12-17 or 2026-12-17T09:30 as the number Excel keeps for it; null for anything else. */
function dateNumber(v: string, from1904: boolean) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?$/.exec(v)
  if (!m) return null
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0))
  return new Date(ms).toISOString().slice(0, 10) === v.slice(0, 10) ? ms / 86_400_000 + 25569 - (from1904 ? 1462 : 0) : null
}

export interface CellChange { cell: string; before: string; after: string }
/** Write rows from the range's first cell on. `null` empties a cell. Each cell keeps its look. */
export async function writeExcel(bytes: Uint8Array, range: string, values: CellValue[][]): Promise<{ bytes: Uint8Array; sheet: string; changes: CellChange[] }> {
  const book = await openBook(bytes)
  const area = parseRange(range)
  if (area.bottom === Infinity || book.sheets.some(s => s.name === range.trim())) throw new OfficeError(`Say which cell to start from, like '${range.trim()}'!A1.`)
  const tall = values.length, wide = Math.max(0, ...values.map(r => r.length))
  if (!tall || !wide) throw new OfficeError('There are no cells to write.')
  if ((area.bottom > area.top || area.right > area.left) && (tall > area.bottom - area.top + 1 || wide > area.right - area.left + 1)) throw new OfficeError(`The rows don’t fit in ${range}.`)
  if (tall * wide > MAX_CELLS || area.top + tall > 1_048_576 || area.left + wide > 16_384) throw new OfficeError('That is too many cells for one change.')
  const sheet = sheetOf(book, area.sheet)
  const xml = await part(book.zip, sheet.path)
  const lock = tags(xml, 'sheetProtection')[0]
  if (lock && /^(1|true)$/.test(attr(lock.attrs, 'sheet') ?? '')) throw new OfficeError(`“${sheet.name}” is protected, so it can’t be changed here.`)
  const data = tags(xml, 'sheetData')[0]
  if (!data) throw new OfficeError(`“${sheet.name}” has no cells.`)
  const p = data.prefix, merges = mergesOf(xml), rows = rowsOf(data.inner), byRow = new Map(rows.map(r => [r.n, r]))
  const changes: CellChange[] = []
  const written = new Map<number, string>()
  let formulas = false

  values.forEach((line, i) => {
    const n = area.top + i, row = byRow.get(n)
    const cells = new Map((row?.cells ?? []).map(c => [c.column, { xml: row!.tag.inner.slice(c.tag.at, c.tag.end), tag: c.tag as Tag | undefined }]))
    let touched = false
    line.forEach((value, j) => {
      const column = area.left + j, ref = refOf(n, column), old = cells.get(column)?.tag
      const before = old ? formulaOf(old) ?? shown(book, old) : ''
      const block = merges.find(m => n >= m.top && n <= m.bottom && column >= m.left && column <= m.right)
      if (block && (block.top !== n || block.left !== column)) {
        // The rest of a merged block is never seen: leaving it empty is fine, writing there would lose the text.
        if (value === null || value === '') return
        throw new OfficeError(`${ref} is inside the merged cells ${refOf(block.top, block.left)}:${refOf(block.bottom, block.right)}. Write to ${refOf(block.top, block.left)}.`)
      }
      const f = old && tags(old.inner, 'f')[0]
      if (f && (attr(f.attrs, 'ref') || /^(array|dataTable)$/.test(attr(f.attrs, 't') ?? ''))) throw new OfficeError(`${ref} holds a formula that other cells share. Change it in Google or Excel.`)
      const style = old ? attr(old.attrs, 's') : row && attr(row.tag.attrs, 's')
      const head = `<${p}c r="${ref}"${style ? ` s="${style}"` : ''}`
      const day = typeof value === 'string' && ['date', 'both'].includes(book.kinds[Number(style ?? 0)] ?? '') ? dateNumber(value, book.from1904) : null
      const isFormula = typeof value === 'string' && /^=./.test(value)
      if (typeof value === 'number' && !Number.isFinite(value)) throw new OfficeError(`${ref}: that isn’t a number.`)
      if (typeof value === 'string' && value.length > 32_767) throw new OfficeError(`${ref}: Excel keeps at most 32,767 characters in a cell.`)
      const next = value === null || value === '' ? `${head}/>`
        : typeof value === 'number' || day !== null ? `${head}><${p}v>${day ?? value}</${p}v></${p}c>`
          : typeof value === 'boolean' ? `${head} t="b"><${p}v>${value ? 1 : 0}</${p}v></${p}c>`
            : isFormula ? `${head}><${p}f>${encode((value as string).slice(1))}</${p}f></${p}c>`
              : `${head} t="inlineStr"><${p}is><${p}t xml:space="preserve">${encode(value as string)}</${p}t></${p}is></${p}c>`
      const after = value === null ? '' : typeof value === 'boolean' ? String(value).toUpperCase() : String(value)
      if (before === after) return
      if (f || isFormula) formulas = true
      changes.push({ cell: ref, before, after })
      cells.set(column, { xml: next, tag: undefined })
      touched = true
    })
    if (!touched) return
    const attrs = (row?.tag.attrs ?? ` r="${n + 1}"`).replace(/\sspans\s*=\s*(?:"[^"]*"|'[^']*')/, '')
    written.set(n, `<${p}row${attrs}>${[...cells].sort((a, b) => a[0] - b[0]).map(c => c[1].xml).join('')}</${p}row>`)
  })
  if (!changes.length) return { bytes, sheet: sheet.name, changes }

  const all = new Map(rows.map(r => [r.n, data.inner.slice(r.tag.at, r.tag.end)]))
  for (const [n, row] of written) all.set(n, row)
  const body = [...all].sort((a, b) => a[0] - b[0]).map(r => r[1]).join('')
  book.zip.file(sheet.path, `${xml.slice(0, data.at)}<${p}sheetData${data.attrs}>${body}</${p}sheetData>${xml.slice(data.end)}`)

  // Results of formulas that use these cells are worked out again when the file is next opened.
  let top = book.book
  const calc = tags(top, 'calcPr')[0]
  if (calc) top = `${top.slice(0, calc.at)}<${calc.prefix}calcPr${calc.attrs.replace(/\sfullCalcOnLoad\s*=\s*(?:"[^"]*"|'[^']*')/, '')} fullCalcOnLoad="1"/>${top.slice(calc.end)}`
  book.zip.file('xl/workbook.xml', top)
  // The list of which cells hold formulas no longer fits. Excel makes a new one.
  if (formulas && book.zip.file('xl/calcChain.xml')) {
    book.zip.remove('xl/calcChain.xml')
    for (const [path, name] of [['[Content_Types].xml', 'Override'], ['xl/_rels/workbook.xml.rels', 'Relationship']]) {
      const list = await part(book.zip, path), gone = tags(list, name).find(t => /calcChain\.xml/.test(t.attrs))
      if (gone) book.zip.file(path, list.slice(0, gone.at) + list.slice(gone.end))
    }
  }
  return { bytes: await book.zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), sheet: sheet.name, changes }
}

/* ── Word and PowerPoint: their text ── */

const runs = (xml: string) => [...xml.matchAll(/<(?:\w+:)?(t|tab|br|cr)(?=[\s/>])[^>]*?(?:\/>|>([^<]*)<\/(?:\w+:)?t>)/g)].map(m => (m[1] === 't' ? decode(m[2] ?? '') : m[1] === 'tab' ? '\t' : '\n')).join('')

/** A Word file as Markdown: headings, lists and tables, without its looks. Deleted text under tracked changes is left out. */
export async function wordText(bytes: Uint8Array): Promise<string> {
  const zip = await unzip(bytes)
  const xml = await part(zip, 'word/document.xml')
  if (!xml) throw new OfficeError('This isn’t a Word document (.docx).')
  const body = xml.replace(/<w:pPrChange[\s\S]*?<\/w:pPrChange>|<mc:Fallback>[\s\S]*?<\/mc:Fallback>|<w:tabs>[\s\S]*?<\/w:tabs>/g, '')
  const styles = new Map(tags(await part(zip, 'word/styles.xml'), 'style').map(s => [attr(s.attrs, 'w:styleId'), attr(tags(s.inner, 'name')[0]?.attrs ?? '', 'w:val')?.toLowerCase() ?? '']))
  const out: string[] = []
  let row: string[] | null = null, cell: string[] = [], depth = 0, first = true
  // Paragraphs and the edges of tables, in the order they are read.
  for (const m of body.matchAll(/<w:p(?=[\s>])[^>]*?(?<!\/)>[\s\S]*?<\/w:p>|<(\/?)w:(tbl|tr|tc)(?=[\s>])[^>]*>/g)) {
    const edge = m[2]
    if (edge === 'tbl') { depth += m[1] ? -1 : 1; if (depth === (m[1] ? 0 : 1)) { first = true; out.push('') } continue }
    if (edge && depth > 1) continue // a table in a table reads as part of its cell
    if (edge === 'tr') { if (!m[1]) row = []; else if (row) { out.push(`| ${row.join(' | ')} |`); if (first) out.push(`|${row.map(() => ' --- |').join('')}`); first = false; row = null } continue }
    if (edge === 'tc') { if (!m[1]) cell = []; else row?.push(cell.join(' ').replace(/\|/g, '\\|').replace(/\s+/g, ' ')); continue }
    const said = runs(m[0]).trimEnd()
    if (row) { if (said) cell.push(said); continue }
    if (!said) continue
    const style = styles.get(attr(/<w:pStyle\b([^>]*)>/.exec(m[0])?.[1] ?? '', 'w:val')) ?? ''
    const level = style === 'title' ? 1 : Number(/^heading (\d)/.exec(style)?.[1] ?? 0)
    const item = /<w:numPr>/.test(m[0]) ? Number(/<w:ilvl\s+w:val="(\d)/.exec(m[0])?.[1] ?? 0) : null
    if (level) out.push('', `${'#'.repeat(level)} ${said}`, '')
    else if (item !== null) out.push(`${'  '.repeat(item)}- ${said}`)
    else out.push('', said)
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** What each slide of a PowerPoint file says. */
export async function powerpointText(bytes: Uint8Array): Promise<string> {
  const zip = await unzip(bytes)
  const show = await part(zip, 'ppt/presentation.xml')
  if (!show) throw new OfficeError('This isn’t a PowerPoint file (.pptx).')
  const paths = targets(await part(zip, 'ppt/_rels/presentation.xml.rels'), 'ppt')
  const slides = await Promise.all(tags(show, 'sldId').map(s => part(zip, paths.get(attr(s.attrs, 'r:id')) ?? '')))
  return slides.map((xml, i) => `## Slide ${i + 1}\n\n${tags(xml, 'p').map(p => runs(p.inner)).filter(s => s.trim()).join('\n')}`).join('\n\n')
}

/** Every sheet of an Excel file as CSV, one after the other. */
export async function excelText(bytes: Uint8Array): Promise<string> {
  const book = await openBook(bytes)
  const csv = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  const out: string[] = []
  for (const { name } of book.sheets) out.push(`# ${name}\n${(await readPage(book, name)).rows.map(r => r.map(csv).join(',')).join('\n')}`)
  return out.join('\n\n')
}
