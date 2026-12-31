import React from 'react'
import { AppWindow, BookOpen, Braces, Code2, Download, FileText, FileType, Hash, Image, Mail, Mailbox, Printer, Presentation, Sheet, FileSpreadsheet, CalendarDays, Contact, Shapes, type LucideIcon } from 'lucide-react'
import type { TextFormat } from '@devflow/core/export/texts'
import { DRIVE_TYPE, type DriveFile } from '@devflow/core/google/api'
import { savedFormats } from '@devflow/core/google/save'
import type { Doc } from '@devflow/core/model/schemas'
import type { Kept } from '@devflow/core/export/records'
import type { MenuEntry, MenuItem } from '@devflow/ui'
import { onPhone } from '../routing/surface'

/*
 * What a download can be made into, as the menus offer it: everywhere the same names, icons and order, the usual one
 * first. The values are what the functions in downloads.ts take.
 */

type Offer = MenuItem<string>
const offer = (value: string, label: string, Icon: LucideIcon, hint?: string): Offer => ({ value, label, icon: <Icon size={14} />, hint })
const TEXT: Record<TextFormat, Offer> = {
  md: offer('md', 'Markdown', Hash, '.md'), docx: offer('docx', 'Word', FileText, '.docx'), html: offer('html', 'Web page', AppWindow, '.html'), txt: offer('txt', 'Plain text', FileType, '.txt'),
}
const JSON_DATA = offer('json', 'JSON', Braces, '.json')
/** Made in the browser's print window, which an Android app doesn't have. */
const pdf = (): Offer[] => (onPhone() ? [] : [offer('pdf', 'PDF', Printer, 'Print')])
/** The same, but all in one file. */
const joined = (f: TextFormat): Offer => ({ ...TEXT[f], value: `${f}+` })

const isPicture = (d: Doc) => d.format === 'file' && !d.file?.linked && /^image\//.test(d.file?.mime ?? '')
/** Photos and pictures in another format; a video stays as it is. */
export const pictureFormats = (docs: Doc[]): MenuEntry<string>[] => (!docs.some(isPicture) ? [] : [
  offer('', 'As it is', Image, docs.length === 1 ? `.${docs[0].file!.name.split('.').at(-1)!.toLowerCase().slice(0, 5)}` : undefined), 'divider',
  ...[offer('jpg', 'JPEG', Image, '.jpg'), offer('png', 'PNG', Image, '.png'), offer('webp', 'WebP', Image, '.webp')].filter(f => docs.length > 1 || !docs[0].file!.mime.endsWith(f.value === 'jpg' ? 'jpeg' : f.value)),
])

/** For notes, docs, tasks or snippets. None when they are files that can only be had as they are. */
export function recordFormats({ type, items }: Kept): MenuEntry<string>[] {
  if (type === 'doc' && items.length && items.every(d => d.format === 'file')) {
    if (items.length === 1 && items[0].file?.linked) return driveFormats([{ mimeType: items[0].file.mime }])
    return pictureFormats(items)
  }
  const page = type === 'doc' && items.length === 1 && items[0].format === 'page'
  const each: Offer[] = [...(type === 'snippet' ? [offer('code', 'Code', Code2)] : []), ...(page ? [TEXT.html, TEXT.docx] : [TEXT.md, TEXT.docx])]
  if (items.length === 1) return [...each, ...pdf(), ...(page ? [] : [TEXT.html]), TEXT.txt, 'divider', JSON_DATA]
  return [{ heading: 'A file each' }, ...each, TEXT.html, TEXT.txt, { heading: 'All in one file' }, joined('docx'), ...pdf(), joined('html'), joined('md'), JSON_DATA]
}
/** For days of the journal. */
export const journalFormats = (n: number): MenuEntry<string>[] => (n === 1 ? [TEXT.md, TEXT.docx, ...pdf(), TEXT.html, TEXT.txt]
  : [{ heading: 'A file each' }, TEXT.md, TEXT.docx, TEXT.html, TEXT.txt, { heading: 'All in one file' }, joined('docx'), ...pdf(), joined('html'), joined('md')])
/** For a folder or a whole project: a .zip with every text in this format. */
export const zipFormats = (): MenuEntry<string>[] => [{ heading: 'Texts as' }, TEXT.md, TEXT.docx, TEXT.html, TEXT.txt]

const DRIVE: Record<string, Offer> = {
  docx: TEXT.docx, md: TEXT.md, txt: TEXT.txt, pdf: offer('pdf', 'PDF', BookOpen, '.pdf'), odt: offer('odt', 'OpenDocument', FileText, '.odt'), rtf: offer('rtf', 'Rich text', FileType, '.rtf'), epub: offer('epub', 'E-book', BookOpen, '.epub'),
  xlsx: offer('xlsx', 'Excel', FileSpreadsheet, '.xlsx'), csv: offer('csv', 'CSV', Sheet, '.csv'), tsv: offer('tsv', 'TSV', Sheet, '.tsv'), ods: offer('ods', 'OpenDocument', FileSpreadsheet, '.ods'), json: JSON_DATA,
  pptx: offer('pptx', 'PowerPoint', Presentation, '.pptx'), odp: offer('odp', 'OpenDocument', Presentation, '.odp'), png: offer('png', 'PNG', Image, '.png'), jpg: offer('jpg', 'JPEG', Image, '.jpg'), svg: offer('svg', 'SVG', Shapes, '.svg'),
}
const GOOGLES = [DRIVE_TYPE.doc, DRIVE_TYPE.sheet, DRIVE_TYPE.slides]
/** For files in Drive. What isn't one of Google's own kinds is saved as it is, so alone it has no choice. */
export function driveFormats(files: Pick<DriveFile, 'mimeType'>[]): MenuEntry<string>[] {
  if (files.length === 1 && files[0].mimeType !== DRIVE_TYPE.folder) return savedFormats(files[0].mimeType).map(f => (f === 'csv' && files[0].mimeType === DRIVE_TYPE.sheet ? { ...DRIVE.csv, label: 'CSV, first sheet' } : DRIVE[f]))
  if (!files.some(f => GOOGLES.includes(f.mimeType) || f.mimeType === DRIVE_TYPE.folder)) return []
  return [{ heading: 'Docs, Sheets and Slides as' }, ...DRIVE_FAMILIES]
}
export const DRIVE_FAMILIES: Offer[] = [offer('office', 'Office files', FileText), offer('pdf', 'PDF', BookOpen), offer('open', 'OpenDocument', Shapes), offer('text', 'Text and CSV', FileType)]
export const MAIL_FORMATS = (): Offer[] => [offer('eml', 'Mail files', Mail, '.eml'), offer('mbox', 'One mailbox file', Mailbox, '.mbox'), TEXT.html, TEXT.docx, TEXT.txt]
/** To read as a PDF too: not a whole mailbox, which would print for hours. */
export const mailFormats = (): Offer[] => { const [eml, mbox, ...rest] = MAIL_FORMATS(); return [eml, mbox, ...pdf(), ...rest] }
export const EVENT_FORMATS: Offer[] = [offer('ics', 'Calendar file', CalendarDays, '.ics'), DRIVE.xlsx, DRIVE.csv, JSON_DATA]
export const PEOPLE_FORMATS: Offer[] = [offer('vcf', 'Contact cards', Contact, '.vcf'), DRIVE.xlsx, DRIVE.csv, JSON_DATA]

/** “Download” for a menu: with formats to choose from it opens them, else it downloads at once. */
export const downloadItem = (formats: MenuEntry<string>[], label = 'Download'): Offer => ({
  value: 'download', label, icon: <Download size={14} />,
  ...(formats.length ? { items: formats.map(f => (typeof f === 'object' && 'value' in f ? { ...f, value: `download:${f.value}` } : f)) } : {}),
})
/** The format picked in that menu: '' for the usual one, null when it was another item of the menu. */
export const pickedFormat = (v: string) => (v === 'download' ? '' : v.startsWith('download:') ? v.slice(9) : null)
/** “Download” for the menu of one note, doc, task or snippet. */
export const recordDownload = (kept: Kept, label?: string) => downloadItem(recordFormats(kept), label)
