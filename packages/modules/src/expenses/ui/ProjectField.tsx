import { useProjects } from '@devflow/kit/data/hooks'
import { projectOptions } from '@devflow/kit/forms/options'
import { Checkbox, Dropdown, Field } from '@devflow/ui'
import type { Draft } from '../draft'

export function ProjectField({ v, set }: { v: Draft; set: (p: Partial<Draft>) => void }) {
  const projects = useProjects() ?? []
  if (!projects.length) return null
  return <>
    <Field label="Project" optional><Dropdown label="Project" allowEmpty="No project" value={v.projectId} options={projectOptions(projects)} onChange={projectId => set({ projectId })} /></Field>
    {v.kind === 'expense' && v.projectId && <Checkbox checked={v.billable} onChange={billable => set({ billable })} label="To charge to the client" />}
  </>
}
