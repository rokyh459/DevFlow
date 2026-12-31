import { ListTodo } from 'lucide-react'
import type { Project } from '@devflow/core/model/schemas'
import { liveOf } from '@devflow/core/records'
import { openForm } from '@devflow/kit/forms/FormDialog'
import { act } from '@devflow/kit/data/hooks'
import { todayIso } from '@devflow/kit/data/format'
import { ANY_TIME } from '@devflow/core/model/dayBlock'
import { blockOptions, priorityOptions, projectField } from '@devflow/kit/forms/options'
import { milestoneFor, milestonesByPhase, phaseOptions } from '@devflow/kit/tasks/phases'

const placeOf = (id: string) => (id === 'unsorted' ? null : id)
const ANY = 'any'
const FAILED = 'It wasn’t saved.'

/** `at`: the project it is made in, unless they choose another. `due`: the day it starts with. */
export async function newTask(projects: Project[], at?: string, due?: string) {
  const [phases, milestones] = await Promise.all([liveOf('phase'), liveOf('milestone')])
  const of = <T extends { projectId: string }>(list: T[], v: Record<string, string>) => list.filter(r => r.projectId === v.projectId)
  openForm({
    title: 'New task', icon: <ListTodo size={16} />, submitLabel: 'Add task',
    fields: [
      { key: 'title', label: 'Title', required: true, placeholder: 'What needs to be done' },
      ...projectField(projects, false, at),
      { key: 'phaseId', label: 'Phase', type: 'select', half: true, when: v => !!of(phases, v).length && !!of(milestones, v).length,
        optionsFor: v => phaseOptions(of(phases, v), of(milestones, v)) },
      { key: 'milestoneId', label: 'Milestone', type: 'select', half: true, when: v => !!of(milestones, v).length,
        optionsFor: v => milestonesByPhase(of(milestones, v), of(phases, v)) },
      { key: 'priority', label: 'Priority', type: 'select', required: true, half: true, initial: 'None', options: priorityOptions() },
      { key: 'dueDate', label: 'Due', type: 'date', half: true, timeKey: 'dueTime', initial: due },
      // A time says it by itself.
      { key: 'dueBlock', label: 'Day block', type: 'select', required: true, initial: ANY, options: [{ value: ANY, label: ANY_TIME }, ...blockOptions], when: v => !(v.dueDate && v.dueTime) },
      { key: 'description', label: 'Description', type: 'textarea', placeholder: 'Markdown works here' },
    ],
    settle: (v, key) => {
      if (key === 'projectId') return { ...v, phaseId: '', milestoneId: '' }
      if (key === 'phaseId') return { ...v, milestoneId: milestoneFor(v.phaseId || null, milestones, v.milestoneId) ?? '' }
      return key === 'milestoneId' ? { ...v, phaseId: phases.find(p => p.id === milestones.find(m => m.id === v.milestoneId)?.phaseId)?.id ?? '' } : v
    },
    onSubmit: async v => {
      const block = v.dueBlock !== ANY && !(v.dueDate && v.dueTime) ? v.dueBlock : null
      const place = { projectId: placeOf(v.projectId), milestoneId: v.milestoneId || null }
      if (!await act('task.create', { title: v.title, ...place, priority: v.priority, dueDate: v.dueDate || (block ? todayIso() : null), dueTime: (v.dueDate && v.dueTime) || null,
        ...(block ? { dueBlock: block } : {}), description: v.description })) return FAILED
    },
  })
}
