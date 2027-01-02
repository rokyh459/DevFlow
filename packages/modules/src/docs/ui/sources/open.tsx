import { lazy, Suspense } from 'react'
import { FileDiff, FileSymlink, FolderSync } from 'lucide-react'
import { sources } from '@devflow/core/local/sources'
import type { Doc, Folder } from '@devflow/core/model/schemas'
import { useUi } from '@devflow/kit/data/state'
import { navigate } from '@devflow/kit/routing/router'
import { placeHref } from '@devflow/kit/data/hooks'
import { plural } from '@devflow/kit/data/format'
import { openWindow } from '@devflow/ui'
import { isFolder } from '../../sources/check'
import { lookNow } from './store'

/* The windows of what docs listen to. Their code is loaded when one opens. */

const Review = lazy(() => import('./Review').then(m => ({ default: m.Review })))
const Details = lazy(() => import('./Details').then(m => ({ default: m.Details })))
const Picker = lazy(() => import('@devflow/kit/computer/ComputerPicker').then(m => ({ default: m.ComputerPicker })))

/** What changed, to apply or decline. `path`: the file to begin with. */
export const openReview = (link: string, path?: string) =>
  openWindow(close => <Suspense><Review link={link} first={path} close={close} /></Suspense>, { id: `source-review:${link}`, icon: <FileDiff size={16} /> })

/** Where it listens, and the way to stop. `file`: this doc's own, in a folder that listens. */
export const openDetails = (record: Doc | Folder, link: string, file = '') =>
  openWindow(close => <Suspense><Details record={record} link={link} file={file} close={close} /></Suspense>, { id: `source:${record.id}`, icon: <FolderSync size={16} /> })

/** Has a doc or folder that is here already listen to one on this computer. */
export const openListen = (record: Doc | Folder, from?: string) => {
  const folder = isFolder(record), name = folder ? record.name : record.title
  const asks = { title: `“${name}” listens to`, what: folder ? 'folder' : 'file', verb: 'Listen to', from, browse: sources.browse } as const
  openWindow(close => <Suspense><Picker {...asks} close={close} onChoose={async ([path]) => {
    const { listenTo } = await import('../../sources/connect')
    await listenTo(record, path)
    await lookNow(record.id)
    useUi.getState().toast({ text: `“${name}” listens. You decide about each change.` })
  }} /></Suspense>, { id: `source-pick:${record.id}`, icon: <FileSymlink size={16} /> })
}

/** Brings files and folders in, and listens to them. Only a project has folders. */
export const openAdd = (place: { projectId: string | null; folderId: string | null }) =>
  openWindow(close => <Suspense><Picker browse={sources.browse} title="From this computer" what={place.projectId ? 'any' : 'file'} verb="Add" many close={close} onChoose={async paths => {
    const { addFrom } = await import('../../sources/connect')
    const { ids, folders, big, deaf } = await addFrom(paths, place)
    for (const id of ids) void lookNow(id)
    if (big) useUi.getState().toast({ text: `${plural(big, 'file')} over 5 MB left out`, tone: 'error' })
    if (deaf.length) useUi.getState().toast({ text: `Added, but not listening to ${deaf[0]}${deaf.length > 1 ? ` (and ${deaf.length - 1} more)` : ''}`, tone: 'error' })
    if (ids.length === 1 && folders.length) navigate(placeHref(place.projectId, 'docs'), { folder: folders[0] })
  }} /></Suspense>, { id: 'source-add', icon: <FolderSync size={16} /> })

export const stopListening = async (link: string) => { await sources.unlink(link); await lookNow() }
