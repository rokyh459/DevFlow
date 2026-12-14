import React, { useMemo } from 'react'
import { Bug as BugIcon, CheckCircle2, MoreHorizontal, PanelRight, Plus, Trash2, XCircle } from 'lucide-react'
import { BUG_SEVERITY, BUG_STATUS, PRIORITY, type Bug, type Project } from '../../core/model/schemas'
import { Page, ago } from '../../app/Shell'
import { act, actMany, useKey, useRecords } from '../../app/hooks'
import { setParam } from '../../app/router'
import { openForm } from '../../app/FormDialog'
import { AiBadge, Avatar, Button, DataTable, IconButton, Menu, Pill, type BulkAction, type TableColumn, type TableFilter, type Tone } from '../../ui'

const CLOSED = ['Fixed', 'Verified', "Won't Fix"]
export const bugStatusTone = (s: Bug['status']): Tone =>
  s === 'Open' ? 'red' : s === 'Triaged' ? 'violet' : s === 'In Progress' ? 'amber' : s === 'Fixed' || s === 'Verified' ? 'green' : undefined
export const severityTone = (s: Bug['severity']): Tone => (s === 'Blocker' || s === 'Critical' ? 'red' : s === 'Major' ? 'amber' : undefined)

export function newBug(projectId?: string | null, projects: { id: string; name: string }[] = []) {
  openForm({
    title: 'Report a bug',
    fields: [
      { key: 'title', label: 'What’s wrong?', required: true, placeholder: 'e.g. Sync fails when the repo is empty' },
      { key: 'severity', label: 'Severity', type: 'select', options: BUG_SEVERITY, required: true, initial: 'Major', half: true },
      ...(projectId ? [] : [{ key: 'projectId', label: 'Project', type: 'select' as const, options: projects.map(p => ({ value: p.id, label: p.name })), half: true }]),
      { key: 'stepsToReproduce', label: 'Steps to reproduce', type: 'textarea', placeholder: '1. …\n2. …\nExpected … / Actual …' },
    ],
    submitLabel: 'Report bug',
    onSubmit: async v => { await act('bug.create', { ...v, projectId: projectId ?? (v.projectId || null) }) },
  })
}

/** Bugs as a table: open ones by default, worst first. Used on the Bugs page and a project's Bugs tab. */
export function BugList({ projectId }: { projectId?: string }) {
  const bugs = useRecords('bug', b => !projectId || b.projectId === projectId, [projectId])
  const projects = useRecords('project')
  const key = useKey()
  const projectName = (id: string | null) => projects?.find(p => p.id === id)?.name ?? ''
  const assignees = useMemo(() => [...new Set((bugs ?? []).flatMap(b => b.assignees))].sort(), [bugs])

  const columns = useMemo<TableColumn<Bug>[]>(() => [
    { id: 'key', header: 'ID', width: '6.5rem', card: 'subtitle', cell: b => <span className="key">{key(b.id)}</span>, sortValue: b => b.createdAt, searchValue: b => key(b.id), exportValue: b => key(b.id) },
    {
      id: 'title', header: 'Bug', card: 'title', hideable: false, sortValue: b => b.title,
      cell: b => (
        <span className="cell-title">
          <BugIcon size={14} aria-hidden="true" style={{ color: CLOSED.includes(b.status) ? 'var(--text-faint)' : `var(--${severityTone(b.severity) ?? 'text-muted'})` }} />
          <span className={CLOSED.includes(b.status) ? 'done' : undefined}>{b.title}</span>
          {b.via === 'agent' && <AiBadge />}
        </span>
      ),
    },
    { id: 'status', header: 'Status', width: '8.5rem', card: 'badge', cell: b => <Pill tone={bugStatusTone(b.status)}>{b.status}</Pill>, sortValue: b => BUG_STATUS.indexOf(b.status), exportValue: b => b.status, searchValue: b => b.status },
    { id: 'severity', header: 'Severity', width: '7.5rem', cell: b => <Pill tone={severityTone(b.severity)} outline={!severityTone(b.severity)}>{b.severity}</Pill>, sortValue: b => BUG_SEVERITY.indexOf(b.severity), exportValue: b => b.severity },
    { id: 'priority', header: 'Priority', width: '6.5rem', cell: b => b.priority, sortValue: b => PRIORITY.indexOf(b.priority) },
    ...(projectId ? [] : [{ id: 'project', header: 'Project', cell: (b: Bug) => projectName(b.projectId) || <span className="faint">—</span>, sortValue: (b: Bug) => projectName(b.projectId) || null, searchValue: (b: Bug) => projectName(b.projectId) }]),
    {
      id: 'assignees', header: 'Assignees', width: '7rem', sortValue: b => b.assignees[0] ?? null, searchValue: b => b.assignees.join(' '), exportValue: b => b.assignees.join(', '),
      cell: b => b.assignees.length ? <span className="avatars">{b.assignees.slice(0, 3).map(a => <Avatar key={a} login={a} />)}</span> : <span className="faint">—</span>,
    },
    { id: 'updated', header: 'Updated', width: '7rem', align: 'end', cell: b => <span className="muted">{ago(b.updatedAt)}</span>, sortValue: b => b.updatedAt, exportValue: b => b.updatedAt },
    { id: 'created', header: 'Reported', width: '7rem', align: 'end', hiddenByDefault: true, cell: b => <span className="muted">{ago(b.createdAt)}</span>, sortValue: b => b.createdAt, exportValue: b => b.createdAt },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [projectId, projects, key])

  const filters = useMemo<TableFilter<Bug>[]>(() => [
    { id: 'state', label: 'State', options: [{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }], value: b => (CLOSED.includes(b.status) ? 'closed' : 'open') },
    { id: 'status', label: 'Status', options: BUG_STATUS.map(v => ({ value: v, label: v })), value: b => b.status },
    { id: 'severity', label: 'Severity', options: [...BUG_SEVERITY].reverse().map(v => ({ value: v, label: v })), value: b => b.severity },
    ...(projectId ? [] : [{ id: 'project', label: 'Project', options: (projects ?? []).map((p: Project) => ({ value: p.id, label: p.name })), value: (b: Bug) => b.projectId }]),
    ...(assignees.length ? [{ id: 'assignee', label: 'Assignee', options: assignees.map(a => ({ value: a, label: `@${a}` })), value: (b: Bug) => b.assignees }] : []),
  ], [projectId, projects, assignees])

  const setStatus = (rows: Bug[], status: Bug['status'], clear?: () => void) => {
    actMany('bug.update', rows.map(b => ({ id: b.id, status })), `Marked {n} ${rows.length === 1 ? 'bug' : 'bugs'} ${status}`)
    clear?.()
  }
  const bulk = (): BulkAction<Bug>[] => [
    { id: 'fixed', label: 'Mark fixed', icon: <CheckCircle2 size={15} />, run: (rows, clear) => setStatus(rows, 'Fixed', clear) },
    { id: 'wontfix', label: "Won't fix", icon: <XCircle size={15} />, run: (rows, clear) => setStatus(rows, "Won't Fix", clear) },
    { id: 'trash', label: 'Move to Trash', icon: <Trash2 size={15} />, danger: true, run: (rows, clear) => { actMany('bug.delete', rows.map(b => ({ id: b.id })), 'Moved {n} to Trash'); clear() } },
  ]

  return (
    <DataTable<Bug>
      label="Bugs" noun={['bug', 'bugs']} data={bugs ?? []} loading={!bugs} getRowId={b => b.id}
      columns={columns} filters={filters} searchPlaceholder="Search bugs…"
      defaultState={{ filters: { state: ['open'] }, sort: { id: 'severity', direction: 'desc' } }}
      persistKey={projectId ? 'project-bugs' : 'bugs'} exportName="bugs"
      onRowOpen={b => setParam('bug', b.id)}
      renderDetail={b => (
        <div className="row-detail">
          <div className="row-detail-main">
            <h4>Steps to reproduce</h4>
            {b.stepsToReproduce ? <p className="pre-line">{b.stepsToReproduce}</p> : <p className="faint">None written yet.</p>}
            {b.description && <><h4>Notes</h4><p className="pre-line">{b.description}</p></>}
          </div>
          <div className="row-detail-side">
            <Button size="s" icon={<PanelRight size={14} />} onClick={() => setParam('bug', b.id)}>Open bug</Button>
          </div>
        </div>
      )}
      rowActions={b => (
        <Menu<string> label={`Actions for ${b.title}`} placement="bottom-end"
          onPick={v => (v === 'open' ? setParam('bug', b.id) : v === 'trash' ? act('bug.delete', { id: b.id }) : act('bug.update', { id: b.id, status: v }))}
          items={[
            { value: 'open', label: 'Open', icon: <PanelRight size={14} /> },
            'divider',
            ...BUG_STATUS.map(st => ({ value: st, label: st, checked: b.status === st })),
            'divider',
            { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true },
          ]}
          trigger={t => <IconButton small label="Bug actions" {...t}><MoreHorizontal size={16} /></IconButton>} />
      )}
      bulkActions={bulk}
      actions={<Button size="s" variant="primary" icon={<Plus size={14} />} onClick={() => newBug(projectId, projects ?? [])}>Report bug</Button>}
      empty={{ icon: <BugIcon size={20} />, title: 'No bugs reported', body: 'Report one when something breaks; agents can file bugs here too.',
        action: <Button size="s" icon={<Plus size={14} />} onClick={() => newBug(projectId, projects ?? [])}>Report bug</Button> }}
    />
  )
}

export function Bugs() {
  return <Page title="Bugs" subtitle="Every open bug across projects, worst first."><BugList /></Page>
}

export { BUG_STATUS }
