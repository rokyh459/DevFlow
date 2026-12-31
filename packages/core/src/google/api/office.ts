import { GoogleError } from '../auth'
import type { GoogleService } from '../config'
import { excelText, powerpointText, readExcel, wordText, writeExcel, type CellChange, type CellValue } from '../../docs/office'
import { driveGet, DRIVE, isTextFile, OFFICE_TYPE, type DriveFile, driveDownload, driveReplace } from './drive'
import { call } from './call'

/** A file's text: Docs and Sheets exported, text files as they are. */
export async function driveText(service: GoogleService, id: string, limit = 200_000): Promise<string> {
  const f = await driveGet(service, id)
  const exportAs = f.mimeType === 'application/vnd.google-apps.document' ? 'text/markdown' : f.mimeType === 'application/vnd.google-apps.spreadsheet' ? 'text/csv' : f.mimeType === 'application/vnd.google-apps.presentation' ? 'text/plain' : null
  const office = !exportAs && officeText(f.mimeType)
  if (office) return (await office(await officeBytes(service, f))).slice(0, limit)
  const res = await call<Response>(service, exportAs ? `${DRIVE}/files/${id}/export?mimeType=${encodeURIComponent(exportAs)}` : `${DRIVE}/files/${id}?alt=media`, { raw: true })
  if (!exportAs && !isTextFile(f)) throw new GoogleError(`“${f.name}” isn’t text (${f.mimeType}).`)
  return (await res.text()).slice(0, limit)
}

/* Office files: Google's Docs, Sheets and Slides APIs refuse them, so DevFlow reads and changes the file itself. */
const MAX_OFFICE = 25 * 1024 * 1024
export const isExcel = (f: { mimeType: string }) => OFFICE_TYPE.sheet.includes(f.mimeType)
const officeText = (mime: string) => (OFFICE_TYPE.sheet.includes(mime) ? excelText : OFFICE_TYPE.doc.includes(mime) ? wordText : OFFICE_TYPE.slides.includes(mime) ? powerpointText : null)
async function officeBytes(service: GoogleService, f: DriveFile) {
  if (Number(f.size ?? 0) > MAX_OFFICE) throw new GoogleError(`“${f.name}” is too big to read here (over ${MAX_OFFICE / 1024 / 1024} MB).`)
  return driveDownload(f.id, service)
}
async function excelFile(id: string) {
  const f = await driveGet('docs', id)
  if (!isExcel(f)) throw new GoogleError(`“${f.name}” isn’t an Excel file (${f.mimeType}).`)
  return f
}
export const excelRead = async (id: string, range?: string) => readExcel(await officeBytes('docs', await excelFile(id)), range)
export interface ExcelWrite { range: string; rows: CellValue[][] }
export type ExcelChange = CellChange & { sheet: string }
async function changeExcel(bytes: Uint8Array, writes: ExcelWrite[]) {
  const changes: ExcelChange[] = []
  for (const w of writes) { const out = await writeExcel(bytes, w.range, w.rows); bytes = out.bytes; changes.push(...out.changes.map(c => ({ ...c, sheet: out.sheet }))) }
  return { bytes, changes }
}
/** What writing would change, without changing it. */
export async function excelTry(id: string, writes: ExcelWrite[]): Promise<{ file: DriveFile; changes: ExcelChange[] }> {
  const file = await excelFile(id)
  if (file.capabilities?.canEdit === false) throw new GoogleError(`You can only read “${file.name}”, not change it.`)
  return { file, changes: (await changeExcel(await officeBytes('docs', file), writes)).changes }
}
/** The file is sent back whole, so it starts from the newest one again when somebody saved in the meantime. */
export async function excelWrite(id: string, writes: ExcelWrite[]): Promise<{ file: DriveFile; changes: ExcelChange[] }> {
  const version = () => call<{ headRevisionId?: string; modifiedTime?: string }>('docs', `${DRIVE}/files/${id}?fields=headRevisionId,modifiedTime`).then(v => v.headRevisionId ?? v.modifiedTime)
  for (let tries = 0; tries < 3; tries++) {
    const file = await excelFile(id), before = await version()
    const out = await changeExcel(await officeBytes('docs', file), writes)
    if (out.changes.length) {
      if (await version() !== before) continue
      await driveReplace('docs', id, file.mimeType, out.bytes)
    }
    return { file, changes: out.changes }
  }
  throw new GoogleError('Somebody is changing this file right now, so nothing was written. Try again in a minute.')
}
