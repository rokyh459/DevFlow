import React from 'react'
import { FolderKanban } from 'lucide-react'
import { act, useProjects } from '../../app/hooks'
import { Select } from '../../ui'
import { projectOptions } from '../../app/options'

/** Gives a note or doc that belongs to no project its place in one. */
export function PutInProject({ type, id, title, inline, onMoved }: { type: 'note' | 'doc'; id: string; title: string; /** Among other words on a line, so without a box. */ inline?: boolean; onMoved?: (projectId: string) => void }) {
  const projects = useProjects()
  if (!projects?.length) return null
  return <Select size="s" variant={inline ? 'ghost' : undefined} className={inline ? 'inline-pick' : 'compact'} icon={inline ? undefined : <FolderKanban size={13} />} label={`Put “${title}” in a project`} placeholder={inline ? 'Add to project' : 'Project'} value={null}
    options={projectOptions(projects)}
    onChange={async projectId => { if (projectId && await act(`${type}.update`, { id, projectId })) onMoved?.(projectId) }} />
}
