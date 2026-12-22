import React, { type ReactNode } from 'react'
import { CalendarDays, Flag, FolderKanban, Milestone as MilestoneIcon, Ruler } from 'lucide-react'
import { SIZE, type Milestone, type Project } from '../../core/model/schemas'
import { DateField, Select } from '../../ui'
import { dueLabel } from '../../app/format'
import { milestoneOptions, priorityOptions, projectOptions } from '../../app/options'

/** A date said the way people say it ("Tomorrow"), with its time when it takes one. `name` is what an empty one is called ("Due"). */
export const DayPicker = ({ emptyText = 'No date', ...rest }: {
  value: string | null; onChange: (v: string | null) => void; label: string; name?: string; icon?: ReactNode; variant?: 'ghost' | 'field'; size?: 's' | 'm'; emptyText?: string
  time?: string | null; onTimeChange?: (time: string | null, date: string) => void
}) =>
  <DateField {...rest} placeholder={emptyText} format={(d, t) => dueLabel(d, false, t)!.text} />

export type TaskFields = { projectId?: string | null; priority?: string | null; size?: string | null; dueDate?: string | null; dueTime?: string | null; milestoneId?: string | null }

/** A task's main choices as a line of small controls: in the add line before it exists, in a row after. */
export function TaskOptions({ value, onPick, projects, milestones, of = '', variant, only }: {
  value: TaskFields; onPick: (patch: TaskFields) => void
  /** Leave out to not offer a project. */
  projects?: Project[]
  /** In roadmap order: the project's, or with `projects` those of all of them. Leave out to not offer one. */
  milestones?: Milestone[]
  /** Whose options they are, for screen readers: ` of “Title”`. */
  of?: string; variant?: 'ghost' | 'field'
  /** Just this one, for a table's cell. */
  only?: keyof TaskFields
}) {
  const milestone = milestones?.find(m => m.id === value.milestoneId)
  // With a project chosen, only its own; before that, those of every project, and choosing one chooses its project.
  const offered = projects && value.projectId ? milestones?.filter(m => m.projectId === value.projectId) : milestones
  const look = { size: 's', variant } as const
  return (
    <div className="task-options">
      {(!only || only === 'priority') && <Select {...look} icon={<Flag size={13} />} label={`Priority${of}`} placeholder="Priority" value={value.priority === 'None' ? null : value.priority ?? null} options={priorityOptions()} onChange={v => onPick({ priority: v })} />}
      {(!only || only === 'size') && <Select {...look} icon={<Ruler size={13} />} label={`Size${of}`} prefix={value.size ? undefined : 'Size'} allowEmpty="Not set" value={value.size ?? null} options={SIZE} onChange={v => onPick({ size: v })} />}
      {(!only || only === 'dueDate') && <DayPicker {...look} icon={<CalendarDays size={13} />} label={`Due date${of}`} name="Due" value={value.dueDate ?? null}
        time={value.dueTime ?? null} onChange={v => onPick(v ? { dueDate: v } : { dueDate: null, dueTime: null })} onTimeChange={(dueTime, dueDate) => onPick({ dueDate, dueTime })} />}
      {!!projects?.length && <Select {...look} variant="field" icon={<FolderKanban size={13} />} label={`Project${of}`} prefix={value.projectId ? undefined : 'Project'} allowEmpty="Unsorted" value={value.projectId ?? null}
        options={projectOptions(projects)} onChange={v => onPick({ projectId: v, ...(milestone && milestone.projectId !== v ? { milestoneId: null } : {}) })} />}
      {!!offered?.length && <Select {...look} icon={<MilestoneIcon size={13} />} label={`Milestone${of}`} prefix={value.milestoneId ? undefined : 'Milestone'} allowEmpty="None" value={value.milestoneId ?? null}
        options={projects ? milestoneOptions(offered, projects) : offered.map(m => ({ value: m.id, label: m.title }))}
        onChange={v => onPick({ milestoneId: v, ...(projects && v ? { projectId: offered.find(m => m.id === v)!.projectId } : {}) })} />}
    </div>
  )
}
