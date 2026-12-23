import React from 'react'
import { Download, FolderInput, FolderKanban, Trash2 } from 'lucide-react'
import type { Doc, Note, Project } from '../../core/model/schemas'
import { openForm } from '../../app/FormDialog'
import { downloadRecords } from '../../app/downloads'
import { recordFormats } from '../../app/formats'
import { plural } from '../../app/format'
import { actMany } from '../../app/hooks'
import { projectOptions } from '../../app/options'
import type { Kept } from '../../core/export/records'
import type { BulkAction } from '../../ui'
import { folderOptions, TOP, type FolderView } from './Folders'

/** What can be done with several notes or docs at once: put in a folder of their project, or in a project when they have none, or in Trash. */
export function itemBulkActions<T extends Note | Doc>(type: 'note' | 'doc', rows: T[], { project, folders, projects }: { project: Project | null; folders?: FolderView; projects: Project[] }): BulkAction<T>[] {
  const loose = rows.filter(r => !r.projectId && !('taskId' in r && r.taskId))
  const kept = (some: T[]): Kept => (type === 'note' ? { type, items: some as Note[] } : { type, items: some as Doc[] })
  return [
    ...(project && folders?.all.length ? [{ id: 'folder', label: 'Move to folder…', icon: <FolderInput size={15} />, run: (some: T[], clear: () => void) => openForm({
      title: `Move ${plural(some.length, type)}`, submitLabel: 'Move', icon: <FolderInput size={16} />,
      fields: [{ key: 'to', label: 'Into', type: 'select', required: true, initial: folders.current?.id ?? TOP, options: [{ value: TOP, label: `${project.name} (top)` }, ...folderOptions(folders.all)] }],
      onSubmit: async ({ to }) => {
        const folderId = to === TOP ? null : to, going = some.filter(r => folders.placeOf(r) !== folderId)
        if (!going.length) return 'They are in that folder already.'
        if (!await actMany(`${type}.update`, going.map(r => ({ id: r.id, folderId })), n => `Moved ${plural(n, type)}`)) return 'Nothing was moved.'
        clear()
      },
    }) }] : []),
    ...(!project && projects.length ? [{ id: 'project', label: 'Put in a project…', icon: <FolderKanban size={15} />, disabled: !loose.length, run: (_: T[], clear: () => void) => openForm({
      title: `Put ${plural(loose.length, type)} in a project`, submitLabel: 'Move', icon: <FolderKanban size={16} />,
      description: loose.length < rows.length ? `${rows.length - loose.length} of the ${rows.length} selected ${rows.length - loose.length === 1 ? 'is' : 'are'} in a project already and will stay there.` : undefined,
      fields: [{ key: 'projectId', label: 'Project', type: 'select', required: true, options: projectOptions(projects) }],
      onSubmit: async ({ projectId }) => {
        if (!await actMany(`${type}.update`, loose.map(r => ({ id: r.id, projectId })), n => `Moved ${plural(n, type)}`)) return 'Nothing was moved.'
        clear()
      },
    }) }] : []),
    { id: 'download', label: 'Download', icon: <Download size={15} />, formats: recordFormats(kept(rows)), run: async (some, clear, as) => { if (await downloadRecords(kept(some), as)) clear() } },
    { id: 'trash', label: 'Move to Trash', icon: <Trash2 size={15} />, danger: true, run: async (some, clear) => {
      if (await actMany(`${type}.delete`, some.map(r => ({ id: r.id })), n => `Moved ${plural(n, type)} to Trash`)) clear()
    } },
  ]
}
