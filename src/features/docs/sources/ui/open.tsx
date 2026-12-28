import { lazy, Suspense } from 'react'
import { FileDiff, FileSymlink, FolderSync } from 'lucide-react'
import { sources } from '../../../../core/local/sources'
import type { Doc, Folder } from '../../../../core/model/schemas'
import { useUi } from '../../../../app/state'
import { navigate } from '../../../../app/router'
import { placeHref } from '../../../../app/hooks'
import { plural } from '../../../../app/format'
import { openWindow } from '../../../../ui'
import { isFolder } from '../check'
import { lookNow } from './store'

/* The windows of what docs listen to. Their code is loaded when one opens. */

const Review = lazy(() => import('./Review').then(m => ({ default: m.Review })))
const Details = lazy(() => import('./Details').then(m => ({ default: m.Details })))
const Picker = lazy(() => import('./Picker').then(m => ({ default: m.Picker })))

/** What changed, to apply or decline. `path`: the file to begin with. */
export const openReview = (link: string, path?: string) =>
  openWindow(close => <Suspense><Review link={link} first={path} close={close} /></Suspense>, { id: `source-review:${link}`, icon: <FileDiff size={16} /> })

/** Where it listens, and the way to stop. `file`: this doc's own, in a folder that listens. */
export const openDetails = (record: Doc | Folder, link: string, file = '') =>
  openWindow(close => <Suspense><Details record={record} link={link} file={file} close={close} /></Suspense>, { id: `source:${record.id}`, icon: <FolderSync size={16} /> })

/** Has a doc or folder that is here already listen to one on this computer. */
export const openListen = (record: Doc | Folder, from?: string) => {
  const folder = isFolder(record), name = folder ? record.name : record.title
  openWindow(close => <Suspense><Picker title={`“${name}” listens to`} what={folder ? 'folder' : 'file'} verb="Listen to" from={from} close={close} onChoose={async path => {
    const { listenTo } = await import('../connect')
    await listenTo(record, path)
    await lookNow(record.id)
    useUi.getState().toast({ text: `“${name}” listens. You decide about each change.` })
  }} /></Suspense>, { id: `source-pick:${record.id}`, icon: <FileSymlink size={16} /> })
}

/** Brings a file or a folder in, and listens to it. Only a project has folders. */
export const openAdd = (place: { projectId: string | null; folderId: string | null }) =>
  openWindow(close => <Suspense><Picker title="From this computer" what={place.projectId ? 'any' : 'file'} verb="Add" close={close} onChoose={async path => {
    const { addFrom } = await import('../connect')
    const { id, kind, big } = await addFrom(path, place)
    void lookNow(id)
    if (big) useUi.getState().toast({ text: `${plural(big, 'file')} over 5 MB left out`, tone: 'error' })
    if (kind === 'folder') navigate(placeHref(place.projectId, 'docs'), { folder: id })
  }} /></Suspense>, { id: 'source-add', icon: <FolderSync size={16} /> })

export const stopListening = async (link: string) => { await sources.unlink(link); await lookNow() }
