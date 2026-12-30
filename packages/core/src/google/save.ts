import type { Content } from '../export/bundle'
import { tableFile, type TableFormat } from '../export/table'
import { DRIVE_TYPE, driveDownload, driveExport, formRead, type DriveFile } from './api'
import type { GoogleAccount } from './auth'
import type { GoogleService } from './config'

/** A file from Drive to keep on this computer. Google's own kinds have no file of their own: they become the Office file of the same kind. */

export const FORM = 'application/vnd.google-apps.form'
const OFFICE = 'application/vnd.openxmlformats-officedocument.'
const ODF = 'application/vnd.oasis.opendocument.', DRAWING = 'application/vnd.google-apps.drawing'
/** What Google makes of each kind, by the file's ending; the first is what it becomes when nothing else is asked for. */
const AS: Record<string, Record<string, string>> = {
  [DRIVE_TYPE.doc]: { docx: `${OFFICE}wordprocessingml.document`, pdf: 'application/pdf', md: 'text/markdown', txt: 'text/plain', odt: `${ODF}text`, rtf: 'application/rtf', epub: 'application/epub+zip' },
  [DRIVE_TYPE.sheet]: { xlsx: `${OFFICE}spreadsheetml.sheet`, pdf: 'application/pdf', csv: 'text/csv', tsv: 'text/tab-separated-values', ods: 'application/x-vnd.oasis.opendocument.spreadsheet' },
  [DRIVE_TYPE.slides]: { pptx: `${OFFICE}presentationml.presentation`, pdf: 'application/pdf', txt: 'text/plain', odp: `${ODF}presentation` },
  /** Its questions and the answers people gave, for a spreadsheet. */
  [FORM]: { csv: 'text/csv', xlsx: `${OFFICE}spreadsheetml.sheet`, json: 'application/json' },
  [DRAWING]: { png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', pdf: 'application/pdf' },
}
/** For several kinds at once: a format that fits each. */
const FAMILY: Record<string, string[]> = { office: [], open: ['odt', 'ods', 'odp'], text: ['md', 'csv', 'txt'] }
type Saved = Pick<DriveFile, 'id' | 'name' | 'mimeType'>

/** The endings a Google file can be saved with; none for a file that is one already. */
export const savedFormats = (mime: string) => Object.keys(AS[mime] ?? {})
/** What it becomes: what was asked for, or the usual when Google can't make that of this kind. */
export function savedAs(mime: string, format?: string): { ext: string; mime: string } | null {
  const can = AS[mime]
  if (!can) return null
  const ext = [...(format ? FAMILY[format] ?? [format] : []), Object.keys(can)[0]].find(f => can[f])!
  return { ext, mime: can[ext] }
}

/** Maps, sites and shortcuts can't be saved as a file. */
export const canSave = (f: Pick<DriveFile, 'mimeType'>) => f.mimeType === DRIVE_TYPE.folder || !!AS[f.mimeType] || !f.mimeType.startsWith('application/vnd.google-apps.')
export const savedName = (f: Saved, format?: string) => { const as = savedAs(f.mimeType, format); return as && !f.name.toLowerCase().endsWith(`.${as.ext}`) ? `${f.name}.${as.ext}` : f.name }
export const savedType = (f: Saved, format?: string) => savedAs(f.mimeType, format)?.mime ?? f.mimeType
export async function savedBytes(service: GoogleService, f: Saved, format?: string): Promise<Content> {
  if (!canSave(f)) throw new Error('Google has no file to give for this kind. Open it in Google.')
  const as = savedAs(f.mimeType, format)
  if (f.mimeType === FORM) return tableFile(f.name, await formRows(f.id), as!.ext as TableFormat).read()
  return as ? driveExport(service, f.id, as.mime) : driveDownload(f.id, service)
}
/** Newest answer first, a column for each question. */
async function formRows(id: string): Promise<unknown[][]> {
  const { questions, responses = [], countCut } = await formRead(id, 10_000), named = new Map<string, number>()
  for (const x of questions) named.set(x.question, (named.get(x.question) ?? 0) + 1)
  const columns = questions.map(x => (named.get(x.question)! > 1 ? `${x.question} [${x.id}]` : x.question))
  return [['Answered', 'Email', ...columns], ...responses.map(r => [r.at, r.email, ...columns.map(c => r.answers[c])]), ...(countCut ? [['Only 10,000 answers fit here. Google Forms has the rest.']] : [])]
}
/** The connected service that may read this file. */
export const serviceFor = (mime: string, google: GoogleAccount | null): GoogleService =>
  [DRIVE_TYPE.doc, DRIVE_TYPE.sheet, DRIVE_TYPE.slides].includes(mime) && google?.services.includes('docs') ? 'docs' : google?.services.includes('drive') ? 'drive' : 'docs'
