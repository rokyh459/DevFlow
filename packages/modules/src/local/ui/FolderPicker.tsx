import { FolderOpen } from 'lucide-react'
import { folderName, linkFolder, local } from '@devflow/core/local/client'
import type { Project } from '@devflow/core/model/schemas'
import { PathPicker } from '@devflow/kit/computer/PathPicker'
import { useUi } from '@devflow/kit/data/state'
import { openWindow } from '@devflow/ui'

/** Chooses a project's folder. */
export const openFolderPicker = (project: Pick<Project, 'id' | 'name'>, from?: string | null) => openWindow(close => (
  <PathPicker title={`Folder of ${project.name}`} what="folder" verb="Link" from={from} close={close} browse={local.browse} onChoose={async ([path]) => {
    const { folder } = await linkFolder(project.id, path)
    useUi.getState().toast({ text: `${project.name} is linked to ${folderName(folder)}` })
  }} />
), { id: `folder:${project.id}`, icon: <FolderOpen size={16} /> })
