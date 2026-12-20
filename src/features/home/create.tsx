import React from 'react'
import { ChevronDown, Code2, FileText, FolderKanban, ListTodo, Plus, StickyNote } from 'lucide-react'
import { starter, TEMPLATES } from '../../core/docs/templates'
import { DOC_TEMPLATE, type Doc, type Project } from '../../core/model/schemas'
import { openForm } from '../../app/FormDialog'
import { act, placeHref, useMedia } from '../../app/hooks'
import { navigate } from '../../app/router'
import { Button, Menu } from '../../ui'
import { newProject } from '../projects/NewProject'
import { openSnippet } from '../snippets/Snippets'
import { priorityOptions, projectOptions } from '../../app/options'
import { TEMPLATE_ICON } from '../docs/TemplatePicker'

/** Where it goes: the only project when there is one, else Unsorted until someone chooses. */
const projectField = (projects: Project[], half = false) => ({
  key: 'projectId', label: 'Project', type: 'select' as const, required: true, half, initial: projects.length === 1 ? projects[0].id : 'unsorted',
  options: [{ value: 'unsorted', label: 'Unsorted' }, ...projectOptions(projects)],
})
const placeOf = (id: string) => (id === 'unsorted' ? null : id)
const FAILED = 'It wasn’t saved.'

export const newTask = (projects: Project[]) => openForm({
  title: 'New task', icon: <ListTodo size={16} />, submitLabel: 'Add task',
  fields: [
    { key: 'title', label: 'Title', required: true, placeholder: 'What needs to be done' },
    projectField(projects),
    { key: 'priority', label: 'Priority', type: 'select', required: true, half: true, initial: 'None', options: priorityOptions() },
    { key: 'dueDate', label: 'Due', type: 'date', half: true, timeKey: 'dueTime' },
    { key: 'description', label: 'Description', type: 'textarea', placeholder: 'Markdown works here' },
  ],
  onSubmit: async v => {
    if (!await act('task.create', { title: v.title, projectId: placeOf(v.projectId), priority: v.priority, dueDate: v.dueDate || null, dueTime: (v.dueDate && v.dueTime) || null, description: v.description })) return FAILED
  },
})

export const newNote = (projects: Project[]) => openForm({
  title: 'New note', icon: <StickyNote size={16} />, submitLabel: 'Add note',
  fields: [{ key: 'title', label: 'Title' }, { key: 'body', label: 'Note', type: 'textarea', required: true, placeholder: 'Markdown works here' }, projectField(projects)],
  onSubmit: async v => { if (!await act('note.create', { title: v.title, body: v.body, projectId: placeOf(v.projectId) })) return FAILED },
})

export const newDoc = (projects: Project[]) => openForm({
  title: 'New doc', icon: <FileText size={16} />, submitLabel: 'Create and write',
  fields: [
    { key: 'title', label: 'Title', required: true }, projectField(projects, true),
    { key: 'template', label: 'Template', type: 'select', required: true, half: true, initial: 'blank', options: DOC_TEMPLATE.map(t => ({ value: t, label: TEMPLATES[t].label, description: TEMPLATES[t].use, icon: React.createElement(TEMPLATE_ICON[t], { size: 14 }) })) },
  ],
  onSubmit: async v => {
    const template = v.template as Doc['template']
    const doc = await act<Doc>('doc.create', { title: v.title, projectId: placeOf(v.projectId), template, format: 'md', body: starter(template) }, { quiet: true })
    if (!doc) return FAILED
    navigate(placeHref(doc.projectId, 'docs', doc.id), { edit: '1' })
  },
})

/** Everything that can be made from Home: side by side, or behind one button where there is no room. */
export function CreateButtons({ projects }: { projects: Project[] }) {
  const narrow = useMedia('(max-width: 70rem)')
  const kinds = [
    { value: 'task', label: 'Task', icon: <ListTodo size={14} />, run: () => newTask(projects) },
    { value: 'note', label: 'Note', icon: <StickyNote size={14} />, run: () => newNote(projects) },
    { value: 'doc', label: 'Doc', icon: <FileText size={14} />, run: () => newDoc(projects) },
    { value: 'snippet', label: 'Snippet', icon: <Code2 size={14} />, run: () => openSnippet() },
    { value: 'project', label: 'Project', icon: <FolderKanban size={14} />, run: newProject },
  ]
  return (
    <>
      {narrow ? (
        <Menu label="Create" placement="bottom-end" items={kinds.map(({ value, label, icon }) => ({ value, icon, label: `New ${label.toLowerCase()}` }))} onPick={v => kinds.find(k => k.value === v)!.run()}
          trigger={p => <Button variant="primary" icon={<Plus size={14} />} iconRight={<ChevronDown size={13} />} {...p}>New</Button>} />
      ) : <>
        {kinds.slice(1).map(k => <Button key={k.value} icon={<Plus size={14} />} aria-label={`New ${k.value}`} onClick={k.run}>{k.label}</Button>)}
        <Button variant="primary" icon={<Plus size={14} />} onClick={kinds[0].run}>New task</Button>
      </>}
    </>
  )
}
