import React from 'react'
import { ClipboardList, File, FileImage, FileSpreadsheet, FileText, FileVideo, Folder, Presentation, type LucideIcon } from 'lucide-react'
import { DRIVE_TYPE, OFFICE_TYPE, type DriveFile } from '@devflow/core/google/api'
import { FORM } from '@devflow/core/google/save'
import { type CardTone } from '@devflow/ui'
import type { Doc } from '@devflow/core/model/schemas'

export const isFolder = (f: DriveFile) => f.mimeType === DRIVE_TYPE.folder
/** What a file is, in the words people use, with its icon and the colour people know it by. */
export function kindOf(f: Pick<DriveFile, 'mimeType' | 'name'>): { label: string; icon: LucideIcon; tone?: CardTone } {
  const m = f.mimeType
  if (m === DRIVE_TYPE.folder) return { label: 'Folder', icon: Folder, tone: 'accent' }
  if (m === DRIVE_TYPE.doc) return { label: 'Google Doc', icon: FileText, tone: 'blue' }
  if (m === DRIVE_TYPE.sheet) return { label: 'Google Sheet', icon: FileSpreadsheet, tone: 'green' }
  if (m === DRIVE_TYPE.slides) return { label: 'Google Slides', icon: Presentation, tone: 'amber' }
  if (m === FORM) return { label: 'Google Form', icon: ClipboardList, tone: 'violet' }
  if (m.startsWith('application/vnd.google-apps.')) return { label: 'Google file', icon: File }
  if (OFFICE_TYPE.doc.includes(m)) return { label: 'Word document', icon: FileText, tone: 'blue' }
  if (OFFICE_TYPE.sheet.includes(m)) return { label: 'Excel sheet', icon: FileSpreadsheet, tone: 'green' }
  if (OFFICE_TYPE.slides.includes(m)) return { label: 'PowerPoint', icon: Presentation, tone: 'amber' }
  if (m.startsWith('image/')) return { label: 'Image', icon: FileImage, tone: 'violet' }
  if (m.startsWith('video/')) return { label: 'Video', icon: FileVideo, tone: 'violet' }
  if (m === 'application/pdf') return { label: 'PDF', icon: FileText, tone: 'red' }
  if (/spreadsheet|excel|csv/.test(m)) return { label: 'Spreadsheet', icon: FileSpreadsheet, tone: 'green' }
  const ext = /\.([a-z0-9]{1,8})$/i.exec(f.name)?.[1]
  return { label: ext ? ext.toUpperCase() : 'File', icon: /^text\/|word|document/.test(m) ? FileText : File }
}
