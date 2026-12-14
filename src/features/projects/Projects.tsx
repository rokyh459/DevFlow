import React, { useMemo } from 'react'
import { Archive, ArrowUpRight, CheckCircle2, FolderKanban, Github, MoreHorizontal, PauseCircle, Plus, Trash2 } from 'lucide-react'
import { PROJECT_CATEGORY, PROJECT_STATUS, PRIORITY, type Project } from '../../core/model/schemas'
import { Page, ago } from '../../app/Shell'
import { act, actMany, useRecords } from '../../app/hooks'
import { navigate, useRoute } from '../../app/router'
import { openForm } from '../../app/FormDialog'
import { Button, DataTable, EmptyState, IconButton, Menu, Pill, Skeleton, type BulkAction, type TableColumn, type TableFilter, type Tone } from '../../ui'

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

const DONE: Project['status'][] = ['Completed', 'Archived']
/** Active work first, then what's coming, then what's parked or finished. */
const STATUS_ORDER: Project['status'][] = ['Active', 'Planning', 'Idea', 'On Hold', 'Completed', 'Archived']

/** A project with its task counts, so the table can sort and filter by them. */
interface ProjectRow extends Project { open: number; done: number; total: number; pct: number }

export function Projects() {
  const projects = useRecords('project')
  const tasks = useRecords('task', t => !t.parentId)

  const rows = useMemo<ProjectRow[] | undefined>(() => projects?.map(p => {
    const own = (tasks ?? []).filter(t => t.projectId === p.id)
    const done = own.filter(t => t.status === 'Done').length
    const open = own.filter(t => t.status !== 'Done' && t.status !== 'Cancelled').length
    return { ...p, open, done, total: own.length, pct: own.length ? Math.round((done / own.length) * 100) : 0 }
  }), [projects, tasks])

  const columns = useMemo<TableColumn<ProjectRow>[]>(() => [
    {
      id: 'name', header: 'Project', card: 'title', hideable: false, sortValue: p => p.name, searchValue: p => `${p.name} ${p.description}`, exportValue: p => p.name,
      cell: p => (
        <span className="cell-stack">
          <span className="cell-strong">{p.name}</span>
          {p.description && <span className="cell-sub">{p.description}</span>}
        </span>
      ),
    },
    { id: 'status', header: 'Status', width: '8rem', card: 'badge', cell: p => <Pill tone={statusTone(p.status)}>{p.status}</Pill>, sortValue: p => STATUS_ORDER.indexOf(p.status), exportValue: p => p.status, searchValue: p => p.status },
    { id: 'category', header: 'Category', width: '8rem', cell: p => p.category, sortValue: p => p.category },
    { id: 'priority', header: 'Priority', width: '6.5rem', cell: p => p.priority, sortValue: p => PRIORITY.indexOf(p.priority) },
    { id: 'open', header: 'Open tasks', width: '6.5rem', align: 'end', cell: p => p.open || <span className="faint">0</span>, sortValue: p => p.open },
    {
      id: 'progress', header: 'Progress', width: '9.5rem', sortValue: p => (p.total ? p.pct : null), exportValue: p => (p.total ? `${p.pct}%` : ''),
      cell: p => p.total
        ? <span className="progress-inline" title={`${p.done} of ${p.total} tasks done`}><progress max={100} value={p.pct} aria-label={`${p.pct}% done`} /><span className="num">{p.pct}%</span></span>
        : <span className="faint">No tasks</span>,
    },
    {
      id: 'repo', header: 'Repo', hiddenByDefault: true, sortValue: p => p.repoFullName, searchValue: p => p.repoFullName ?? '',
      cell: p => p.repoFullName ? <span className="cell-icon mono"><Github size={13} aria-hidden="true" />{p.repoFullName}</span> : <span className="faint">—</span>,
    },
    { id: 'updated', header: 'Updated', width: '7rem', align: 'end', cell: p => <span className="muted">{ago(p.updatedAt)}</span>, sortValue: p => p.updatedAt, exportValue: p => p.updatedAt },
  ], [])

  const filters = useMemo<TableFilter<ProjectRow>[]>(() => [
    { id: 'state', label: 'State', options: [{ value: 'open', label: 'Open' }, { value: 'done', label: 'Done' }], value: p => (DONE.includes(p.status) ? 'done' : 'open') },
    { id: 'status', label: 'Status', options: STATUS_ORDER.map(v => ({ value: v, label: v })), value: p => p.status },
    { id: 'category', label: 'Category', options: PROJECT_CATEGORY.map(v => ({ value: v, label: v })), value: p => p.category },
    { id: 'priority', label: 'Priority', options: [...PRIORITY].reverse().map(v => ({ value: v, label: v })), value: p => p.priority },
  ], [])

  const setStatus = (list: ProjectRow[], status: Project['status'], clear: () => void) => {
    actMany('project.update', list.map(p => ({ id: p.id, status })), `Marked {n} ${list.length === 1 ? 'project' : 'projects'} ${status}`)
    clear()
  }
  const bulk = (): BulkAction<ProjectRow>[] => [
    { id: 'hold', label: 'Put on hold', icon: <PauseCircle size={15} />, run: (l, c) => setStatus(l, 'On Hold', c) },
    { id: 'done', label: 'Complete', icon: <CheckCircle2 size={15} />, run: (l, c) => setStatus(l, 'Completed', c) },
    { id: 'archive', label: 'Archive', icon: <Archive size={15} />, run: (l, c) => setStatus(l, 'Archived', c) },
    { id: 'trash', label: 'Move to Trash', icon: <Trash2 size={15} />, danger: true, run: (l, c) => { actMany('project.delete', l.map(p => ({ id: p.id })), 'Moved {n} to Trash'); c() } },
  ]

  if (!rows) return <Page title="Projects"><Skeleton /></Page>
  return (
    <Page title="Projects" count={rows.length}
      actions={rows.length > 0 && <Button variant="primary" icon={<Plus size={14} />} onClick={newProject}>New project</Button>}>
      {/* With nothing yet, the empty state carries the one primary action and there's nothing to filter. */}
      {rows.length ? (
        <DataTable<ProjectRow>
          label="Projects" noun={['project', 'projects']} data={rows} getRowId={p => p.id}
          columns={columns} filters={filters} searchPlaceholder="Search projects…"
          defaultState={{ filters: { state: ['open'] }, sort: { id: 'status', direction: 'asc' } }}
          persistKey="projects" exportName="projects"
          onRowOpen={p => navigate(`projects/${p.id}`)}
          rowActions={p => (
            <Menu<string> label={`Actions for ${p.name}`} placement="bottom-end"
              onPick={v => (v === 'open' ? navigate(`projects/${p.id}`) : v === 'trash' ? act('project.delete', { id: p.id }) : act('project.update', { id: p.id, status: v }))}
              items={[
                { value: 'open', label: 'Open project', icon: <ArrowUpRight size={14} /> },
                'divider',
                ...STATUS_ORDER.map(st => ({ value: st, label: st, checked: p.status === st })),
                'divider',
                { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true },
              ]}
              trigger={t => <IconButton small label="Project actions" {...t}><MoreHorizontal size={16} /></IconButton>} />
          )}
          bulkActions={bulk}
        />
      ) : (
        <EmptyState icon={<FolderKanban size={18} />} title="No projects yet"
          actions={<Button variant="primary" icon={<Plus size={14} />} onClick={newProject}>New project</Button>}>
          A project groups tasks, bugs, milestones and docs, and can link to its code repo on GitHub.
        </EmptyState>
      )}
    </Page>
  )
}

export function useProjectRoute() {
  const route = useRoute()
  return { id: route.path[1], tab: route.path[2] ?? 'tasks' }
}
