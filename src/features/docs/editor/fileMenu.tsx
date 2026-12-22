import { ArrowUpRight, Download, ExternalLink, FileText, FolderInput, Github, HardDrive, Image as ImageIcon, Images, Trash2 } from 'lucide-react'
import type { Doc } from '../../../core/model/schemas'
import { base64ToBytes } from '../../../core/github/client'
import { loadFromGoogle } from '../../../core/google/files'
import { db } from '../../../database/db'
import { placeHref } from '../../../app/hooks'
import { connectServices } from '../../../app/google'
import { getGoogle } from '../../../core/google/auth'
import { download } from '../../../app/format'
import { useUi } from '../../../app/state'
import { navigate } from '../../../app/router'
import { moveToFolder } from '../../folders/Folders'
import { Menu, type MenuItem } from '../../../ui/Menu'
import { forPhotos, moveDocFile, moveToPhotos } from '../Docs'

/**
 * What can be done with a file shown in a doc or a note, as a chip or as a picture or video: open or download it, move it
 * between the GitHub backup, Google Drive and Google Photos, into another folder, or show it another way.
 */

const toast = (text: string) => useUi.getState().toast({ text, tone: 'error' })

/** The file's bytes on this computer, fetched from Google first when it is kept there. */
async function bytesOf(doc: Doc): Promise<string | null> {
  const row = await db.files.get(doc.id)
  if (row) return row.data
  if (doc.file?.store === 'drive' || doc.file?.store === 'photos') { await loadFromGoogle(doc); return (await db.files.get(doc.id))?.data ?? null }
  return null
}

/** Shown in a new tab when the browser can show it (a PDF, a picture, text); anything else is downloaded. */
export async function openFile(doc: Doc) {
  if (doc.file?.linked && doc.file.driveId) return void window.open(`https://drive.google.com/open?id=${encodeURIComponent(doc.file.driveId)}`, '_blank', 'noopener')
  const data = await bytesOf(doc)
  if (!data || !doc.file) return toast(`${doc.title} isn’t on this computer yet. It comes with the next backup.`)
  const blob = new Blob([base64ToBytes(data) as BlobPart], { type: doc.file.mime })
  if (/^(image\/|video\/|audio\/|text\/|application\/(pdf|json))/.test(doc.file.mime) && doc.file.mime !== 'image/svg+xml') {
    const url = URL.createObjectURL(blob)
    window.open(url, '_blank', 'noopener')
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } else download(doc.file.name, blob, doc.file.mime)
}

async function saveFile(doc: Doc) {
  const data = await bytesOf(doc)
  if (!data || !doc.file) return toast(`${doc.title} isn’t on this computer yet. It comes with the next backup.`)
  download(doc.file.name, base64ToBytes(data) as BlobPart, doc.file.mime)
}

/** Into another folder of its project, or its top. */
async function toFolder(doc: Doc) {
  if (!doc.projectId) return
  const [project, folders] = await Promise.all([db.projects.get(doc.projectId), db.folders.where('projectId').equals(doc.projectId).toArray()])
  if (project) moveToFolder({ type: 'doc', id: doc.id, title: doc.title, folderId: doc.folderId ?? null, always: !doc.file?.listed }, project, folders.filter(f => !f.deletedAt))
}

/** Where a file is kept, said the same way everywhere. */
export const STORES = {
  github: { icon: <Github size={14} aria-hidden />, label: 'GitHub backup' },
  drive: { icon: <HardDrive size={14} aria-hidden />, label: 'Google Drive' },
  photos: { icon: <Images size={14} aria-hidden />, label: 'Google Photos' },
} as const
export const storeOf = (doc: Doc) => (doc.file?.linked ? 'drive' : doc.file?.store ?? 'github') as keyof typeof STORES

/** Shown as a picture or a video in place of a chip, where the editor has that block. */
export const showsAs = (doc: Doc, has: (type: string) => boolean): 'image' | 'video' | null => {
  const mime = doc.file?.mime ?? ''
  if (doc.file?.linked) return null
  if (mime.startsWith('image/') && has('image')) return 'image'
  if (mime.startsWith('video/') && has('video')) return 'video'
  return null
}

/** Moves it to another of the places a file can be kept; a service that isn't connected yet is asked for first. */
async function moveTo(doc: Doc, to: keyof typeof STORES) {
  if (to === 'photos') return void moveToPhotos(doc)
  if (to === 'drive' && !(await getGoogle())?.services.includes('drive') && !await connectServices(['drive'])) return
  moveDocFile(doc, to)
}

type Trigger = Parameters<typeof Menu>[0]['trigger']

/** The file's menu, the app's own, opened from `trigger`. */
export function FileMenu({ doc, shown, onShow, onRemove, trigger }: {
  doc: Doc
  /** How it is in the text now. */ shown: 'chip' | 'image' | 'video'
  /** Shows it the other way: as a picture or video, or as a chip. Left out when it can't be. */ onShow?: () => void
  onRemove: () => void; trigger: Trigger
}) {
  const here = storeOf(doc)
  // Every other place it can be kept; a linked Drive file stays where it is.
  const moves: MenuItem[] = doc.file?.linked ? [] : (Object.keys(STORES) as (keyof typeof STORES)[])
    .filter(s => s !== here && (s !== 'photos' || forPhotos(doc.file?.mime ?? '')))
    .map(s => ({ value: `to-${s}`, label: s === 'github' && doc.file?.written ? 'Move back into DevFlow' : `Move to ${STORES[s].label}`, icon: STORES[s].icon }))
  const items: (MenuItem | { heading: string } | 'divider')[] = [
    { heading: `Kept in ${doc.file?.linked ? 'Google Drive, linked' : STORES[here].label}` },
    { value: 'open', label: doc.file?.linked ? 'Open in Google Drive' : 'Open', icon: <ExternalLink size={14} /> },
    ...(doc.file?.linked ? [] : [{ value: 'download', label: 'Download', icon: <Download size={14} /> }]),
    ...(onShow ? [{ value: 'show-as', label: shown === 'chip' ? (doc.file?.mime.startsWith('video/') ? 'Show the video' : 'Show the picture') : 'Show as a file', icon: shown === 'chip' ? <ImageIcon size={14} /> : <FileText size={14} /> }] : []),
    { value: 'show', label: 'Show among the docs', icon: <ArrowUpRight size={14} /> },
    ...(moves.length || doc.projectId ? ['divider' as const] : []),
    ...moves,
    ...(doc.projectId ? [{ value: 'folder', label: 'Move to folder…', icon: <FolderInput size={14} /> }] : []),
    'divider',
    { value: 'remove', label: 'Take out of the text', icon: <Trash2 size={14} />, danger: true },
  ]
  const pick = (v: string) => {
    if (v === 'open') void openFile(doc)
    else if (v === 'download') void saveFile(doc)
    else if (v === 'show-as') onShow?.()
    else if (v === 'show') navigate(placeHref(doc.projectId, 'docs', doc.id))
    else if (v.startsWith('to-')) void moveTo(doc, v.slice(3) as keyof typeof STORES)
    else if (v === 'folder') void toFolder(doc)
    else if (v === 'remove') onRemove()
  }
  return <Menu label={`${doc.title}: more`} items={items} onPick={pick} trigger={trigger} />
}
