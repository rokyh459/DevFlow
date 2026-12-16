import React, { type ReactNode } from 'react'
import { CalendarDays, Flag, FolderKanban, Ruler } from 'lucide-react'
import { PRIORITY, SIZE, type Project } from '../../core/model/schemas'
import { DateField, Select } from '../../ui'
import { dueLabel } from '../../app/format'

/** A date said the way people say it ("Tomorrow"). `name` is what an empty one is called ("Due"). */
export const DayPicker = ({ emptyText = 'No date', ...rest }: { value: string | null; onChange: (v: string | null) => void; label: string; name?: string; icon?: ReactNode; variant?: 'ghost' | 'field'; size?: 's' | 'm'; emptyText?: string }) =>
  <DateField {...rest} placeholder={emptyText} format={d => dueLabel(d)!.text} />

export type TaskFields = { projectId?: string | null; priority?: string | null; size?: string | null; dueDate?: string | null }

/** A task's main choices as a line of small controls: in the add line before it exists, in a row after. */
export function TaskOptions({ value, onPick, projects, of = '', variant, only }: {
  value: TaskFields; onPick: (field: keyof TaskFields, v: string | null) => void
  /** Leave out to not offer a project. */
  projects?: Project[]
  /** Whose options they are, for screen readers: ` of “Title”`. */
  of?: string; variant?: 'ghost' | 'field'
  /** Just this one, for a table's cell. */
  only?: keyof TaskFields
}) {
  const look = { size: 's', variant } as const
  return (
    <div className="task-options">
      {(!only || only === 'priority') && <Select {...look} icon={<Flag size={13} />} label={`Priority${of}`} placeholder="Priority" value={value.priority === 'None' ? null : value.priority ?? null} options={PRIORITY} onChange={v => onPick('priority', v)} />}
      {(!only || only === 'size') && <Select {...look} icon={<Ruler size={13} />} label={`Size${of}`} prefix={value.size ? undefined : 'Size'} allowEmpty="Not set" value={value.size ?? null} options={SIZE} onChange={v => onPick('size', v)} />}
      {(!only || only === 'dueDate') && <DayPicker {...look} icon={<CalendarDays size={13} />} label={`Due date${of}`} name="Due" value={value.dueDate ?? null} onChange={v => onPick('dueDate', v)} />}
      {!!projects?.length && <Select {...look} variant="field" icon={<FolderKanban size={13} />} label={`Project${of}`} prefix={value.projectId ? undefined : 'Project'} allowEmpty="Unsorted" value={value.projectId ?? null}
        options={projects.map(p => ({ value: p.id, label: p.name }))} onChange={v => onPick('projectId', v)} />}
    </div>
  )
}
