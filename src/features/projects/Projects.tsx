import React, { useState } from 'react'
import { FolderKanban, Plus, Github } from 'lucide-react'
import { PROJECT_CATEGORY, PROJECT_STATUS, PRIORITY, type Project, type Task } from '../../core/model/schemas'
import { Page } from '../../app/Shell'
import { act, useRecords } from '../../app/hooks'
import { href, navigate, useRoute } from '../../app/router'
import { openForm } from '../../app/FormDialog'
import { Button, EmptyState, Pill, Segmented, Skeleton, type Tone } from '../../ui'

export const statusTone = (s: Project['status']): Tone =>
  s === 'Active' ? 'green' : s === 'On Hold' ? 'amber' : s === 'Completed' ? 'blue' : undefined

export function newProject() {
  openForm({
    title: 'New project',
    fields: [
      { key: 'name', label: 'Name', required: true, placeholder: 'e.g. Billing service' },
      { key: 'description', label: 'What is it for?', type: 'textarea', placeholder: 'One or two lines' },
      { key: 'status', label: 'Status', type: 'select', options: PROJECT_STATUS, required: true, initial: 'Active', half: true },
      { key: 'category', label: 'Category', type: 'select', options: PROJECT_CATEGORY, required: true, half: true },
      { key: 'repoFullName', label: 'Code repo', placeholder: 'owner/repo', hint: 'Shows its issues, PRs and commits on the project’s Repo tab.' },
    ],
    submitLabel: 'Create project',
    onSubmit: async v => {
      const created = await act<Project>('project.create', { ...v, repoFullName: v.repoFullName || null })
      if (created) navigate(`projects/${created.id}`)
    },
  })
}

type Filter = 'open' | 'done' | 'all'

export function Projects() {
  const projects = useRecords('project')
  const tasks = useRecords('task', t => !t.parentId)
  const [filter, setFilter] = useState<Filter>('open')
  if (!projects) return <Page title="Projects"><Skeleton /></Page>

  const shown = projects
    .filter(p => filter === 'all' || (filter === 'open' ? !['Completed', 'Archived'].includes(p.status) : ['Completed', 'Archived'].includes(p.status)))
    .sort((a, b) => PROJECT_STATUS.indexOf(a.status) === PROJECT_STATUS.indexOf(b.status)
      ? PRIORITY.indexOf(b.priority) - PRIORITY.indexOf(a.priority) || a.name.localeCompare(b.name)
      : ['Active', 'Planning', 'Idea', 'On Hold', 'Completed', 'Archived'].indexOf(a.status) - ['Active', 'Planning', 'Idea', 'On Hold', 'Completed', 'Archived'].indexOf(b.status))

  return (
    // With nothing yet, the empty state carries the one primary action and there's nothing to filter.
    <Page title="Projects" actions={projects.length > 0 && <>
      <Segmented label="Show projects" value={filter} onChange={setFilter} options={[{ value: 'open', label: 'Open' }, { value: 'done', label: 'Done' }, { value: 'all', label: 'All' }]} />
      <Button variant="primary" icon={<Plus size={14} />} onClick={newProject}>New project</Button>
    </>}>
      {shown.length ? (
        <div className="rows project-rows">
          {shown.map(p => <ProjectRow key={p.id} project={p} tasks={(tasks ?? []).filter(t => t.projectId === p.id)} />)}
        </div>
      ) : (
        <EmptyState icon={<FolderKanban size={18} />} title={projects.length ? 'No projects match' : 'No projects yet'}
          actions={!projects.length && <Button variant="primary" icon={<Plus size={14} />} onClick={newProject}>New project</Button>}>
          {projects.length ? 'Try another filter.' : 'A project groups tasks, bugs, milestones and docs, and can link to its code repo on GitHub.'}
        </EmptyState>
      )}
    </Page>
  )
}

function ProjectRow({ project, tasks }: { project: Project; tasks: Task[] }) {
  const done = tasks.filter(t => t.status === 'Done').length
  const open = tasks.filter(t => t.status !== 'Done' && t.status !== 'Cancelled').length
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0
  return (
    <div className="row project-row">
      <a className="row-open" href={href(`projects/${project.id}`)} aria-label={`Open project ${project.name}`} />
      <div className="row-main" style={{ display: 'grid', gap: 0 }}>
        <span className="row-title" style={{ fontWeight: 500 }}>{project.name}</span>
        {project.description && <span className="muted row-title" style={{ font: 'var(--t-meta)' }}>{project.description}</span>}
      </div>
      <div className="row-meta">
        {project.repoFullName && <span className="hide-narrow" title={project.repoFullName}><Github size={13} /></span>}
        <span className="hide-narrow num">{open} open</span>
        <span className="progress-inline hide-narrow" title={`${done} of ${tasks.length} tasks done`}>
          <progress max={100} value={pct} aria-label={`${pct}% done`} /><span className="num">{pct}%</span>
        </span>
        <Pill tone={statusTone(project.status)}>{project.status}</Pill>
      </div>
    </div>
  )
}

export function useProjectRoute() {
  const route = useRoute()
  return { id: route.path[1], tab: route.path[2] ?? 'tasks' }
}
