import { Copy, Download, FolderKanban, SlidersHorizontal, Trash2 } from 'lucide-react'
import { SIZE, type Project, type Task } from '@devflow/core/model/schemas'
import { openForm } from '@devflow/kit/forms/FormDialog'
import { downloadRecords } from '@devflow/kit/downloads/downloads'
import { recordFormats } from '@devflow/kit/downloads/formats'
import { plural } from '@devflow/kit/data/format'
import { actMany } from '@devflow/kit/data/hooks'
import { ANY_TIME } from '@devflow/core/model/dayBlock'
import { blockOptions, priorityOptions, projectOptions } from '@devflow/kit/forms/options'
import type { BulkAction } from '@devflow/ui'
import { copyText } from '@devflow/kit/notes/HandoffBrief'
import { numbered } from '@devflow/kit/tasks/days'
import { statusPatch, type StatusChoice } from '@devflow/kit/layout/status'

const KEEP = 'keep', CLEAR = 'clear', SET = 'set'
const keep = { value: KEEP, label: 'Leave as it is' }

/** Those whose parent isn't among them: a subtask goes where its task goes, and to Trash with it. */
export function topOnes(tasks: Task[], byId: Map<string, Task>) {
  const ids = new Set(tasks.map(t => t.id))
  return tasks.filter(t => {
    for (let p = t.parentId, n = 0; p && n < 50; p = byId.get(p)?.parentId ?? null, n++) if (ids.has(p)) return false
    return true
  })
}

/** What can be done with several tasks at once. */
export function taskBulkActions({ rows, projects, choices, byId, labels }: { rows: Task[]; projects: Project[]; choices: StatusChoice[]; byId: Map<string, Task>; labels: string[] }): BulkAction<Task>[] {
  const movable = topOnes(rows, byId).filter(t => !t.parentId)
  return [
    { id: 'change', label: 'Change…', icon: <SlidersHorizontal size={15} />, run: (tasks, clear) => openForm({
      title: `Change ${plural(tasks.length, 'task')}`, icon: <SlidersHorizontal size={16} />, submitLabel: 'Change', description: 'Only what you set here changes.',
      fields: [
        { key: 'status', label: 'Status', type: 'select', required: true, half: true, initial: KEEP, options: [keep, ...choices.map(c => ({ value: c.value, label: c.label, icon: c.icon }))] },
        { key: 'priority', label: 'Priority', type: 'select', required: true, half: true, initial: KEEP, options: [keep, ...priorityOptions()] },
        { key: 'size', label: 'Size', type: 'select', required: true, half: true, initial: KEEP, options: [keep, ...SIZE, { value: CLEAR, label: 'Not set' }] },
        { key: 'due', label: 'Due', type: 'select', required: true, half: true, initial: KEEP, options: [keep, { value: SET, label: 'On a day…' }, { value: CLEAR, label: 'No date' }] },
        { key: 'dueDate', label: 'Day', type: 'date', when: v => v.due === SET },
        { key: 'block', label: 'Day block', type: 'select', required: true, initial: KEEP, options: [keep, ...blockOptions, { value: CLEAR, label: ANY_TIME }], when: v => v.due === SET },
        { key: 'labels', label: 'Add labels', placeholder: 'bug, design', hint: labels.length ? `In use: ${labels.slice(0, 8).join(', ')}` : undefined },
      ],
      onSubmit: async v => {
        const status = choices.find(c => c.value === v.status)
        const add = v.labels.split(',').map(l => l.trim()).filter(Boolean)
        const patch = {
          ...(status ? statusPatch(status) : {}), ...(v.priority !== KEEP ? { priority: v.priority } : {}), ...(v.size !== KEEP ? { size: v.size === CLEAR ? null : v.size } : {}),
          ...(v.due === CLEAR ? { dueDate: null, dueTime: null } : v.due === SET ? { dueDate: v.dueDate, ...(v.block === KEEP ? {} : { dueBlock: v.block === CLEAR ? null : v.block }) } : {}),
        }
        if (!Object.keys(patch).length && !add.length) return 'Choose what to change first.'
        const done = await actMany('task.update', tasks.map(t => ({ id: t.id, ...patch, ...(add.length ? { labels: [...new Set([...t.labels, ...add])] } : {}) })), n => `Changed ${plural(n, 'task')}`)
        if (!done) return 'Nothing was changed.'
        clear()
      },
    }) },
    ...(projects.length ? [{ id: 'move', label: 'Move…', icon: <FolderKanban size={15} />, disabled: !movable.length, run: (_: Task[], clear: () => void) => openForm({
      title: `Move ${plural(movable.length, 'task')}`, icon: <FolderKanban size={16} />, submitLabel: 'Move',
      description: 'They get new keys and leave their milestones. Subtasks and notes move too.',
      fields: [{ key: 'projectId', label: 'Project', type: 'select', required: true, options: projectOptions(projects) }],
      onSubmit: async ({ projectId }) => {
        const going = movable.filter(t => t.projectId !== projectId)
        if (!going.length) return 'They are in that project already.'
        if (!await actMany('task.update', going.map(t => ({ id: t.id, projectId })), n => `Moved ${plural(n, 'task')}`)) return 'Nothing was moved.'
        clear()
      },
    }) } satisfies BulkAction<Task>] : []),
    // They stay ticked: something else can be done with them after it.
    { id: 'copy', label: 'Copy list', icon: <Copy size={15} />, run: tasks => void copyText(numbered(tasks), `Copied ${plural(tasks.length, 'task')} as a list`) },
    { id: 'download', label: 'Download', icon: <Download size={15} />, formats: recordFormats({ type: 'task', items: rows }), run: async (tasks, clear, as) => { if (await downloadRecords({ type: 'task', items: tasks }, as)) clear() } },
    { id: 'trash', label: 'Move to Trash', icon: <Trash2 size={15} />, danger: true, run: async (tasks, clear) => {
      if (await actMany('task.delete', topOnes(tasks, byId).map(t => ({ id: t.id })), n => `Moved ${plural(n, 'task')} to Trash`)) clear()
    } },
  ]
}

