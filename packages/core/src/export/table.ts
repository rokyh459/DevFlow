import { safeName, type OutFile } from './bundle'
import { toSheet } from './csv'
import { xml, XML } from './docx'

/** Rows as a file, in the formats a table is wanted in. */

export type TableFormat = 'xlsx' | 'csv' | 'json' | 'md'
export const TABLE_FORMATS: readonly TableFormat[] = ['xlsx', 'csv', 'json', 'md']
export const isTableFormat = (f: string): f is TableFormat => (TABLE_FORMATS as readonly string[]).includes(f)
const TYPE: Record<TableFormat, string> = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv', json: 'application/json', md: 'text/markdown' }

type Cell = unknown
const columnName = (i: number): string => (i < 0 ? '' : columnName(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)))
const DAY = /^\d{4}-\d\d-\d\d$/
/** Excel counts days from the end of 1899, in no time zone. */
const serial = (ms: number) => ms / 86_400_000 + 25569
/** Excel takes no more in one cell. */
const MOST = 32_767

/** An Excel file: the first row names the columns, stays in view, and has a filter on each. */
export async function toXlsx(rows: Cell[][], name = 'Sheet1'): Promise<Uint8Array> {
  const wide = Math.max(1, ...rows.map(r => r.length)), size = Array.from({ length: wide }, () => 8)
  const cell = (v: Cell, r: number, c: number) => {
    const at = `r="${columnName(c)}${r + 1}"`, long = (n: number) => { size[c] = Math.min(60, Math.max(size[c], n + 2)) }
    if (v == null || v === '') return ''
    if (typeof v === 'boolean') return `<c ${at} t="b"><v>${v ? 1 : 0}</v></c>`
    if (typeof v === 'number' && Number.isFinite(v)) { long(String(v).length); return `<c ${at}><v>${v}</v></c>` }
    if (v instanceof Date && !Number.isNaN(v.getTime())) { long(16); return `<c ${at} s="3"><v>${serial(v.getTime() - v.getTimezoneOffset() * 60_000)}</v></c>` }
    const text = String(v)
    if (r && DAY.test(text) && !Number.isNaN(Date.parse(text))) { long(10); return `<c ${at} s="2"><v>${serial(Date.parse(text))}</v></c>` }
    long(Math.max(...text.split('\n').map(l => l.length)))
    return `<c ${at} t="inlineStr" s="${r ? 4 : 1}"><is><t xml:space="preserve">${xml(text.length > MOST ? `${text.slice(0, MOST - 1)}…` : text)}</t></is></c>`
  }
  const data = rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell(v, i, c)).join('')}</row>`).join('')
  const sheet = xml(safeName(name, 'Sheet1').replace(/[[\]']/g, ' ').slice(0, 31).trim() || 'Sheet1'), end = `${columnName(wide - 1)}${Math.max(1, rows.length)}`
  const { default: Zip } = await import('jszip'), zip = new Zip()
  const S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PKG = 'http://schemas.openxmlformats.org/package/2006', CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
  zip.file('[Content_Types].xml', `${XML}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${CT}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${CT}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${CT}.styles+xml"/></Types>`)
  zip.file('_rels/.rels', `${XML}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`)
  zip.file('xl/workbook.xml', `${XML}<workbook ${S} xmlns:r="${R}"><sheets><sheet name="${sheet}" sheetId="1" r:id="rId1"/></sheets></workbook>`)
  zip.file('xl/_rels/workbook.xml.rels', `${XML}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/></Relationships>`)
  // Styles by number: 0 as it is, 1 a heading, 2 a day, 3 a day and time, 4 text that wraps.
  zip.file('xl/styles.xml', `${XML}<styleSheet ${S}><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd\\ hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF0F1F4"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`)
  zip.file('xl/worksheets/sheet1.xml', `${XML}<worksheet ${S}><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${size.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${data}</sheetData><autoFilter ref="A1:${end}"/></worksheet>`)
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

const flat = (v: Cell) => (v == null ? '' : v instanceof Date ? v.toISOString() : String(v))
export const toMarkdownTable = (rows: Cell[][]) => {
  const row = (r: Cell[]) => `| ${r.map(v => flat(v).replace(/\\/g, '\\\\').replaceAll('|', '\\|').replace(/\s*\n\s*/g, ' ')).join(' | ')} |`
  return `${[row(rows[0]), `|${rows[0].map(() => ' --- |').join('')}`, ...rows.slice(1).map(row)].join('\n')}\n`
}

/** The first row has the names. `name` without its ending. */
export function tableFile(name: string, rows: Cell[][], as: TableFormat): OutFile {
  const read = () => as === 'xlsx' ? toXlsx(rows, name) : as === 'csv' ? toSheet(rows.map(r => r.map(v => (v instanceof Date ? v.toISOString() : v)))) : as === 'md' ? toMarkdownTable(rows)
    : JSON.stringify(rows.slice(1).map(r => Object.fromEntries(rows[0].map((h, i) => [String(h), r[i] === undefined || r[i] === '' ? null : r[i]]))), null, 2)
  return { path: `${safeName(name)}.${as}`, read, type: TYPE[as] }
}
