import { columnName } from '../../docs/xlsx'
import { parseRange } from '../../docs/office'
import { DRIVE_TYPE, type DriveFile, FIELDS } from './drive'
import { call } from './call'

/** A new Google Doc made from Markdown: Google turns headings, lists, tables and links into the Doc's own. */
export async function docFromMarkdown(name: string, markdown: string, marks: Record<string, string> = {}, folder?: string) {
  const boundary = `devflow${Math.random().toString(36).slice(2)}`
  const meta = { name, mimeType: DRIVE_TYPE.doc, appProperties: marks, ...(folder ? { parents: [folder] } : {}) }
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: text/markdown; charset=UTF-8\r\n\r\n${markdown}\r\n--${boundary}--`
  return call<DriveFile>('docs', `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=${FIELDS}`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body })
}

/* ── Docs and Sheets ── */

export async function docCreate(title: string, text?: string) {
  const d = await call<{ documentId: string }>('docs', 'https://docs.googleapis.com/v1/documents', { method: 'POST', json: { title } })
  if (text) await docAppend(d.documentId, text)
  return { id: d.documentId, url: `https://docs.google.com/document/d/${d.documentId}/edit` }
}
export const docAppend = (id: string, text: string) =>
  call('docs', `https://docs.googleapis.com/v1/documents/${id}:batchUpdate`, { method: 'POST', json: { requests: [{ insertText: { endOfSegmentLocation: {}, text } }] } })
export async function docReplace(id: string, find: string, replace: string) {
  const r = await call<{ replies?: { replaceAllText?: { occurrencesChanged?: number } }[] }>('docs', `https://docs.googleapis.com/v1/documents/${id}:batchUpdate`, { method: 'POST', json: { requests: [{ replaceAllText: { containsText: { text: find, matchCase: true }, replaceText: replace } }] } })
  return r.replies?.[0]?.replaceAllText?.occurrencesChanged ?? 0
}
export async function sheetCreate(title: string, rows?: unknown[][]) {
  const s = await call<{ spreadsheetId: string }>('docs', 'https://sheets.googleapis.com/v4/spreadsheets', { method: 'POST', json: { properties: { title } } })
  if (rows?.length) await sheetWrite(s.spreadsheetId, 'A1', rows)
  return { id: s.spreadsheetId, url: `https://docs.google.com/spreadsheets/d/${s.spreadsheetId}/edit` }
}
export const sheetRead = (id: string, range: string) =>
  call<{ range?: string; values?: unknown[][] }>('docs', `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(range)}`).then(r => {
    // Google says which cells it read, also when only a sheet's name was asked for.
    const at = parseRange(r.range ?? range)
    return { ...(at.sheet ? { sheet: at.sheet } : {}), firstRow: at.top + 1, firstColumn: columnName(at.left), rows: (r.values ?? []).map(row => row.map(v => String(v ?? ''))) }
  })
export interface SheetTab { id: number; title: string; rows: number; columns: number }
export const sheetTabs = (id: string) =>
  call<{ properties: { title: string }; sheets: { properties: { sheetId: number; title: string; sheetType?: string; gridProperties?: { rowCount: number; columnCount: number } } }[] }>('docs', `https://sheets.googleapis.com/v4/spreadsheets/${id}?fields=properties.title,sheets.properties`)
    .then(r => r.sheets.filter(s => s.properties.gridProperties).map(({ properties: p }): SheetTab => ({ id: p.sheetId, title: p.title, rows: p.gridProperties!.rowCount, columns: p.gridProperties!.columnCount })))
/** A tab's name in a range: 'Q3 ''26'!A1. */
export const sheetRange = (tab: string, cells: string) => `'${tab.replace(/'/g, "''")}'!${cells}`
/** What each cell shows, and what was typed into it (a formula, where there is one). */
export async function sheetCells(id: string, range: string) {
  const read = (as: string) => call<{ values?: unknown[][] }>('docs', `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(range)}?valueRenderOption=${as}`).then(r => (r.values ?? []).map(row => row.map(v => String(v ?? ''))))
  const [shown, typed] = await Promise.all([read('FORMATTED_VALUE'), read('FORMULA')])
  return { shown, typed }
}
export const sheetWrite = (id: string, range: string, rows: unknown[][]) =>
  call('docs', `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`, { method: 'PUT', json: { values: rows } })
/**
 * Tabs filled from scratch: made where missing, emptied, then written. The note on the first cell says where the
 * rows came from. A new spreadsheet when `id` is null.
 */
export async function sheetFill(id: string | null, title: string, tabs: { title: string; rows: unknown[][] }[], note?: string) {
  const S = 'https://sheets.googleapis.com/v4/spreadsheets'
  const sheetId = id ?? (await call<{ spreadsheetId: string }>('docs', S, { method: 'POST', json: { properties: { title }, sheets: tabs.map(t => ({ properties: { title: t.title, gridProperties: { frozenRowCount: 1 } } })) } })).spreadsheetId
  let have = await sheetTabs(sheetId)
  const missing = tabs.filter(t => !have.some(h => h.title === t.title))
  if (missing.length) {
    await call('docs', `${S}/${sheetId}:batchUpdate`, { method: 'POST', json: { requests: missing.map(t => ({ addSheet: { properties: { title: t.title, gridProperties: { frozenRowCount: 1 } } } })) } })
    have = await sheetTabs(sheetId)
  }
  await call('docs', `${S}/${sheetId}/values:batchClear`, { method: 'POST', json: { ranges: tabs.map(t => sheetRange(t.title, 'A:ZZ')) } })
  await call('docs', `${S}/${sheetId}/values:batchUpdate`, { method: 'POST', json: { valueInputOption: 'RAW', data: tabs.map(t => ({ range: sheetRange(t.title, 'A1'), values: t.rows })) } })
  const first = have.find(h => h.title === tabs[0].title)
  await call('docs', `${S}/${sheetId}:batchUpdate`, { method: 'POST', json: { requests: [
    ...(id ? [] : [{ updateSpreadsheetProperties: { properties: { title }, fields: 'title' } }]),
    ...(note && first ? [{ updateCells: { start: { sheetId: first.id, rowIndex: 0, columnIndex: 0 }, rows: [{ values: [{ note }] }], fields: 'note' } }] : []),
    ...have.filter(h => tabs.some(t => t.title === h.title)).map(h => ({ repeatCell: { range: { sheetId: h.id, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: 'userEnteredFormat.textFormat.bold' } })),
  ] } })
  return { id: sheetId, url: `https://docs.google.com/spreadsheets/d/${sheetId}/edit` }
}
export const sheetAppend = (id: string, range: string, rows: unknown[][]) =>
  call('docs', `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, { method: 'POST', json: { values: rows } })
