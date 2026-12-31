import { type ReactNode } from 'react'
import { CalendarDays, Clock, Flag, FolderKanban, Layers, Milestone as MilestoneIcon, Ruler } from 'lucide-react'
import { ANY_TIME, blockAt, blockOf, type DayBlock } from '@devflow/core/model/dayBlock'
import { SIZE, type Milestone, type Phase, type Project } from '@devflow/core/model/schemas'
import { DateField, Select } from '@devflow/ui'
import { dueLabel, todayIso } from '../data/format'
import { blockOptions, milestoneOptions, priorityOptions, projectOptions } from '../forms/options'
import { milestoneFor, milestonesByPhase, phaseOptions } from './phases'

/** A date said the way people say it ("Tomorrow"), with its time when it takes one. `name` is what an empty one is called ("Due"). */
export const DayPicker = ({ emptyText = 'No date', ...rest }: {
  value: string | null; onChange: (v: string | null) => void; label: string; name?: string; icon?: ReactNode; variant?: 'ghost' | 'field'; size?: 's' | 'm'; emptyText?: string
  time?: string | null; onTimeChange?: (time: string | null, date: string) => void
}) =>
  <DateField {...rest} placeholder={emptyText} format={(d, t) => dueLabel(d, false, t)!.text} />

export type TaskFields = {
  projectId?: string | null; milestoneId?: string | null; priority?: string | null; size?: string | null
  dueDate?: string | null; dueTime?: string | null; dueBlock?: DayBlock | null
}

/** What picking a day, a time or a block changes: a time says its block, and a block lets go of a time that isn't in it, and is today's without a day. */
export const dayPatch = (date: string | null) => (date ? { dueDate: date } : { dueDate: null, dueTime: null, dueBlock: null })
export const timePatch = (time: string | null, date: string) => ({ dueDate: date, dueTime: time, ...(time ? { dueBlock: blockAt(time) } : {}) })
export const blockPatch = (block: DayBlock | null, { dueDate, dueTime: time }: Pick<TaskFields, 'dueDate' | 'dueTime'>) =>
  ({ dueBlock: block, ...(block && !dueDate ? { dueDate: todayIso() } : {}), ...(time && blockAt(time) !== block ? { dueTime: null } : {}) })

/** A task's main choices as a line of small controls: in the add line before it exists, in a row after. */
export function TaskOptions({ value, onPick, projects, milestones, phases = [], of = '', variant, only }: {
  value: TaskFields; onPick: (patch: TaskFields) => void
  /** Leave out to not offer a project. */
  projects?: Project[]
  /** In roadmap order: the project's, or with `projects` those of all of them. Leave out to not offer one. */
  milestones?: Milestone[]
  /** Those the milestones are in. Choosing one chooses its milestone (phases.ts). */
  phases?: Phase[]
  /** Whose options they are, for screen readers: ` of “Title”`. */
  of?: string; variant?: 'ghost' | 'field'
  /** Just this one, for a table's cell. */
  only?: keyof TaskFields
}) {
  const milestone = milestones?.find(m => m.id === value.milestoneId)
  // With a project chosen, only its own; before that, those of every project, and choosing one chooses its project.
  const offered = projects && value.projectId ? milestones?.filter(m => m.projectId === value.projectId) : milestones
  const stages = projects && value.projectId ? phases.filter(p => p.projectId === value.projectId) : phases
  const phase = stages.find(p => p.id === milestone?.phaseId)?.id ?? null
  const goTo = (milestoneId: string | null) => {
    const its = projects && milestones?.find(m => m.id === milestoneId)
    onPick({ milestoneId, ...(its ? { projectId: its.projectId } : {}) })
  }
  const look = { size: 's', variant } as const
  return (
    <div className="task-options">
      {(!only || only === 'priority') && <Select {...look} icon={<Flag size={13} />} label={`Priority${of}`} placeholder="Priority" value={value.priority === 'None' ? null : value.priority ?? null} options={priorityOptions()} onChange={v => onPick({ priority: v })} />}
      {(!only || only === 'size') && <Select {...look} icon={<Ruler size={13} />} label={`Size${of}`} prefix={value.size ? undefined : 'Size'} allowEmpty="Not set" value={value.size ?? null} options={SIZE} onChange={v => onPick({ size: v })} />}
      {(!only || only === 'dueDate') && <DayPicker {...look} icon={<CalendarDays size={13} />} label={`Due date${of}`} name="Due" value={value.dueDate ?? null}
        time={value.dueTime ?? null} onChange={v => onPick(dayPatch(v))} onTimeChange={(time, date) => onPick(timePatch(time, date))} />}
      {(!only || (only === 'dueBlock' && value.dueDate)) && <Select {...look} icon={<Clock size={13} />} label={`Day block${of}`} allowEmpty={ANY_TIME} value={blockOf(value)} options={blockOptions}
        onChange={v => onPick(blockPatch(v, value))} />}
      {!!projects?.length && <Select {...look} variant="field" icon={<FolderKanban size={13} />} label={`Project${of}`} prefix={value.projectId ? undefined : 'Project'} allowEmpty="Unsorted" value={value.projectId ?? null}
        options={projectOptions(projects)} onChange={v => onPick({ projectId: v, ...(milestone && milestone.projectId !== v ? { milestoneId: null } : {}) })} />}
      {!!offered?.length && !!stages.length && <Select {...look} icon={<Layers size={13} />} label={`Phase${of}`} prefix={phase ? undefined : 'Phase'} allowEmpty="None" value={phase}
        options={phaseOptions(stages, offered, projects)} onChange={v => goTo(milestoneFor(v, offered, value.milestoneId))} />}
      {!!offered?.length && <Select {...look} icon={<MilestoneIcon size={13} />} label={`Milestone${of}`} prefix={value.milestoneId ? undefined : 'Milestone'} allowEmpty="None" value={value.milestoneId ?? null}
        options={projects ? milestoneOptions(offered, projects) : milestonesByPhase(offered, stages)} onChange={goTo} />}
    </div>
  )
}
