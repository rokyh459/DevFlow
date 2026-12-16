import React, { useEffect } from 'react'
import { DRIVE_TYPE, type DriveFile } from '../../core/google/api'
import { touch, useGoogle } from '../../app/google'

const OFFICE = 'application/vnd.openxmlformats-officedocument.'
const EDITOR: Record<string, string> = {
  [DRIVE_TYPE.doc]: 'document', [DRIVE_TYPE.sheet]: 'spreadsheets', [DRIVE_TYPE.slides]: 'presentation',
  [`${OFFICE}wordprocessingml.document`]: 'document', [`${OFFICE}spreadsheetml.sheet`]: 'spreadsheets', [`${OFFICE}presentationml.presentation`]: 'presentation',
}

/**
 * Where Google shows a file as it really looks, or null when it's a kind it has no editor for. Docs, Sheets and Slides
 * have one, and so do Word, Excel and PowerPoint files. A file the person may only read opens there too, to read.
 */
export function editorUrl(f: DriveFile): string | null {
  if (f.trashed) return null
  // Google's own link first: it carries what a file shared long ago needs to open.
  const link = f.webViewLink ? new URL(f.webViewLink) : null
  if (link?.origin === 'https://docs.google.com' && /^\/(document|spreadsheets|presentation)\/d\//.test(link.pathname)) return link.href
  return EDITOR[f.mimeType] ? `https://docs.google.com/${EDITOR[f.mimeType]}/d/${f.id}/edit` : null
}
export const mayEdit = (f: DriveFile) => !f.trashed && f.capabilities?.canEdit !== false

/**
 * Google's editor, in the page: the same one as on docs.google.com, saving as you type. It runs on the browser's own
 * sign-in to Google, not on DevFlow's permission, so it is asked for the connected account by its address.
 */
export function GoogleEditor({ file, url }: { file: DriveFile; url: string }) {
  const email = useGoogle()?.email
  // What was typed is in Google, not here: read the file again once the editor is closed. Its last save may still be on the way.
  const edits = mayEdit(file)
  useEffect(() => () => { if (edits) { touch('files'); setTimeout(() => touch('files'), 4000) } }, [edits])
  if (!email) return null
  const src = new URL(url)
  src.searchParams.set('authuser', email)
  return (
    <div className="g-editor">
      <iframe src={src.href} title={`${file.name}, in Google’s editor`} allow="clipboard-read; clipboard-write; fullscreen" />
      <p>{edits && 'Google saves as you type. '}Asked to sign in, or no access? Sign in to Google in this browser as {email}, or <a href={src.href} target="_blank" rel="noreferrer">open it in a tab</a>.</p>
    </div>
  )
}
