import React from 'react'
import { ArrowDown, ArrowUp, CalendarClock, Copy, ExternalLink, FolderKanban, FolderPlus, MapPin, Milestone as MilestoneIcon, MoreHorizontal, Timer, Trash2 } from 'lucide-react'
import type { Milestone, Project, Task } from '../../core/model/schemas'
import { isClosed } from '../../core/model/plan'
import { openForm } from '../../app/FormDialog'
import { act, copyLocation } from '../../app/hooks'
import { downloadRecords } from '../../app/downloads'
import { pickedFormat, recordDownload } from '../../app/formats'
import { ago } from '../../app/format'
import { useUi } from '../../app/state'
import { IconButton, Menu } from '../../ui'
import { openBlock } from '../routine/BlockForm'
import { openFocus } from '../routine/Focus'
import { newProject } from '../projects/NewProject'
import { NEW_STATUS, statusForm, statusPatch, statusValue, useStatusChoices, useStatuses } from '../statuses/status'
import { TaskOptions } from './TaskOptions'
import { projectOptions } from '../../app/options'

const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url } }

/** The end of a row in a list of tasks: its choices as controls, and a menu with the rest. In Unsorted and in a project alike. */
export function TaskActions({ task, project, projects, milestones = [], menuOnly, step }: { /** Moves it one place up or down in its list. */ step?: { up?: () => unknown; down?: () => unknown }; /** Without the controls: the table has those in columns. */ menuOnly?: boolean; task: Task; project?: Project; projects: Project[]; milestones?: Milestone[] }) {
  const update = (patch: Partial<Task>, quiet = true) => act('task.update', { id: task.id, ...patch }, { quiet })
  const choices = useStatusChoices('task')
  const now = statusValue(task, useStatuses())
  const others = projects.filter(p => p.id !== project?.id)
  const pick = (v: string) => {
    const status = choices.find(c => c.value === v)
    // One that closes it takes it out of the list, so that says what happened, with Undo.
    if (status) update(statusPatch(status) as Partial<Task>, !isClosed({ status: status.base as Task['status'] }))
    else if (v === NEW_STATUS.value) statusForm('task', { base: task.status, then: s => update({ customStatus: s.id }) })
    else if (v === 'new-project') newProject()
    else if (v === 'source') window.open(task.sourceUrl!, '_blank', 'noopener')
    else if (v === 'up') void step?.up?.()
    else if (v === 'down') void step?.down?.()
    else if (v === 'plan') openBlock({ taskId: task.id, title: task.title })
    else if (v === 'focus') void openFocus({ taskId: task.id, title: task.title })
    else if (v === 'title') navigator.clipboard.writeText(task.title).then(() => useUi.getState().toast({ text: 'Copied the title' }))
    else if (v === 'locate') copyLocation('task', task.id)
    else if (pickedFormat(v) !== null) void downloadRecords({ type: 'task', items: [task] }, pickedFormat(v)!)
    else if (v === 'trash') act('task.delete', { id: task.id })
    else if (v === 'milestone') openForm({
      title: 'Choose a milestone', description: task.title, submitLabel: 'Save',
      fields: [{ key: 'milestoneId', label: 'Milestone', type: 'select', initial: task.milestoneId ?? '', options: milestones.map(m => ({ value: m.id, label: m.title })) }],
      onSubmit: async ({ milestoneId }) => { if (!await update({ milestoneId: milestoneId || null })) return 'It wasn’t saved.' },
    })
    else if (v === 'move') openForm({
      title: 'Move to another project', description: 'It gets a new key there and leaves its milestone. The old key still finds it.', submitLabel: 'Move',
      fields: [{ key: 'projectId', label: 'Project', type: 'select', required: true, options: projectOptions(others) }],
      onSubmit: async ({ projectId }) => { if (!await update({ projectId }, false)) return 'It wasn’t moved.' },
    })
  }
  const where = [
    ...(step ? [{ value: 'up', label: 'Move up', icon: <ArrowUp size={14} />, disabled: !step.up }, { value: 'down', label: 'Move down', icon: <ArrowDown size={14} />, disabled: !step.down }] : []),
  ...(task.parentId ? [] : [
    ...(project && milestones.length ? [{ value: 'milestone', label: 'Milestone…', icon: <MilestoneIcon size={14} /> }] : []),
    ...(project && others.length ? [{ value: 'move', label: 'Move to another project…', icon: <FolderKanban size={14} /> }] : []),
  ])]
  return <>
    {!menuOnly && (task.sourceUrl || !project) && <span className="row-from faint hide-narrow">{[task.sourceUrl && hostOf(task.sourceUrl), !project && ago(task.createdAt)].filter(Boolean).join(' · ')}</span>}
    {/* A project's tasks move through the menu: a choice that says the same on every row would only take room. */}
    {!menuOnly && <TaskOptions value={task} of={` of “${task.title}”`} variant="ghost" projects={project ? undefined : projects} onPick={patch => update(patch as Partial<Task>, !('projectId' in patch))} />}
    <Menu label={`More for “${task.title}”`} placement="bottom-end" onPick={pick} items={[
      { heading: 'Status' },
      // Done isn’t offered: that is what the check in front of the row does.
      ...choices.filter(c => c.value !== 'Done' || now === 'Done').map(c => ({ value: c.value, label: c.label, icon: c.icon, checked: c.value === now })),
      NEW_STATUS,
      ...(where.length ? ['divider' as const, ...where] : []),
      'divider',
      ...(project || projects.length ? [] : [{ value: 'new-project', label: 'New project…', icon: <FolderPlus size={14} /> }]),
      ...(task.sourceUrl ? [{ value: 'source', label: 'Open where it came from', icon: <ExternalLink size={14} /> }] : []),
      ...(isClosed(task) ? [] : [{ value: 'plan', label: 'Plan time for it…', icon: <CalendarClock size={14} /> }, { value: 'focus', label: 'Focus on it…', icon: <Timer size={14} /> }]),
      { value: 'title', label: 'Copy title', icon: <Copy size={14} /> },
      { value: 'locate', label: 'Copy location for AI', icon: <MapPin size={14} /> },
      recordDownload({ type: 'task', items: [task] }),
      'divider',
      { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true },
    ]} trigger={p => <IconButton small label={`More for “${task.title}”`} {...p}><MoreHorizontal size={16} /></IconButton>} />
  </>
}
