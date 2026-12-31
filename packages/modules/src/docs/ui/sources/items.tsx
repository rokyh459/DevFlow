import { FileDiff, FolderSync } from 'lucide-react'
import { isOn } from '@devflow/core/modules/flags'
import type { Doc, Folder } from '@devflow/core/model/schemas'
import { plural } from '@devflow/kit/data/format'
import type { FolderMore } from '@devflow/kit/folders/Folders'
import { Pill } from '@devflow/ui'
import { isFolder } from '../../sources/check'
import { openDetails, openListen, openReview } from './open'
import { listeningOf, useLooked, type Looked } from './store'

/** One kept in Google, or shown inside a text, has no file of its own to go with. */
const may = (r: Doc | Folder) => isFolder(r) || (!r.file?.linked && (r.file?.store ?? 'github') === 'github' && (!r.file?.embed || !!r.file.listed))

/** What the menu of a doc or a folder has for listening, and what a folder says of it under its name. */
export function sourceItems(record: Doc | Folder, looked: ReadonlyMap<string, Looked> | undefined): FolderMore | undefined {
  if (!isOn('docs.sources') || !may(record)) return undefined
  const folder = isFolder(record), own = looked?.get(record.id), at = folder ? own && { at: own, file: '' } : listeningOf(record, looked)
  if (!at) return {
    items: [{ value: 'listen-to', label: folder ? 'Listen to a folder…' : 'Listen to a file…', icon: <FolderSync size={14} /> }],
    run: v => v === 'listen-to' && (openListen(record), true),
  }
  const { link, found, error } = at.at, changes = found?.changes.filter(c => !at.file || c.path === at.file).length ?? 0
  return {
    note: error ? 'can’t be read' : changes ? <strong>{plural(changes, 'change')}</strong> : 'listening',
    items: [
      ...(changes ? [{ value: 'source-review', label: 'Review changes…', icon: <FileDiff size={14} /> }] : []),
      { value: 'source', label: 'Source…', icon: <FolderSync size={14} /> },
    ],
    run: v => (v === 'source' ? (openDetails(record, link.link, at.file), true) : v === 'source-review' && (openReview(link.link, at.file || undefined), true)),
  }
}

/** In the list of docs: this one has a change to decide about. */
export function SourceMark({ id }: { id: string }) {
  const waits = useLooked(s => [...s.looked?.values() ?? []].some(at => at.found?.changes.some(c => c.doc?.id === id)))
  return waits && isOn('docs.sources') ? <Pill tone="blue">Changed</Pill> : null
}
