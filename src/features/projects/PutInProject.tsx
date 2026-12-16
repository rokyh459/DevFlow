import React from 'react'
import { FolderKanban } from 'lucide-react'
import { act, useProjects } from '../../app/hooks'
import { Select } from '../../ui'

/** Gives a note or doc that belongs to no project its place in one. */
export function PutInProject({ type, id, title, onMoved }: { type: 'note' | 'doc'; id: string; title: string; onMoved?: (projectId: string) => void }) {
  const projects = useProjects()
  if (!projects?.length) return null
  return <Select size="s" className="compact" icon={<FolderKanban size={13} />} label={`Put “${title}” in a project`} placeholder="Project" value={null}
    options={projects.map(p => ({ value: p.id, label: p.name }))}
    onChange={async projectId => { if (projectId && await act(`${type}.update`, { id, projectId })) onMoved?.(projectId) }} />
}
