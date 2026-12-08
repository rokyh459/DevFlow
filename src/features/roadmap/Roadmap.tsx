import React from 'react'
import { Flag, Plus, Trash2 } from 'lucide-react'
import { MILESTONE_STATUS, type Milestone, type Task } from '../../core/model/schemas'
import { Page } from '../../app/Shell'
import { act, useRecords } from '../../app/hooks'
import { href } from '../../app/router'
import { openForm } from '../../app/FormDialog'
import { Button, EmptyState, IconButton, Pill, ScrollArea, Select, Skeleton, type Tone } from '../../ui'
import { dueLabel } from '../tasks/TaskRow'

const tone = (m: Milestone): Tone => (m.status === 'Done' ? 'green' : m.status === 'Missed' ? 'red' : m.status === 'Active' ? 'accent' : undefined)

export function newMilestone(projectId: string | null, projects: { id: string; name: string }[] = []) {
  openForm({
    title: 'New milestone',
    description: 'A dated goal, like a release. Attach tasks to it from their detail pane to track progress.',
    fields: [
      { key: 'title', label: 'Name', required: true, placeholder: 'e.g. v2.0 public beta' },
      ...(projectId ? [] : [{ key: 'projectId', label: 'Project', type: 'select' as const, options: projects.map(p => ({ value: p.id, label: p.name })) }]),
      { key: 'startDate', label: 'Starts', type: 'date', half: true },
      { key: 'dueDate', label: 'Due', type: 'date', half: true },
    ],
    submitLabel: 'Create milestone',
    onSubmit: async v => {
      await act('milestone.create', { title: v.title, projectId: projectId ?? (v.projectId || null), startDate: v.startDate || null, dueDate: v.dueDate || null, status: 'Planned' })
    },
  })
}

function MilestoneRow({ m, tasks, projectName }: { m: Milestone; tasks: Task[]; projectName?: string }) {
  const done = tasks.filter(t => t.status === 'Done').length
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0
  const due = dueLabel(m.dueDate, m.status === 'Done')
  return (
    <div className="row milestone-row">
      <Flag size={14} style={{ color: `var(--${tone(m) === 'accent' ? 'accent-text' : tone(m) ?? 'text-faint'})` }} />
      <div className="row-main" style={{ display: 'grid', gap: 0 }}>
        <span className="row-title" style={{ fontWeight: 500 }}>{m.title}</span>
        <span className="muted" style={{ font: 'var(--t-meta)' }}>
          {projectName && <>{projectName} · </>}{tasks.length ? `${done} of ${tasks.length} tasks done` : 'No tasks attached yet'}
        </span>
      </div>
      <div className="row-meta">
        <span className="progress-inline hide-narrow"><progress max={100} value={pct} aria-label={`${pct}% done`} /><span className="num">{pct}%</span></span>
        <span className="milestone-due">{due && (due.tone ? <Pill tone={due.tone}>{due.text}</Pill> : due.text)}</span>
        <Select label={`Status of ${m.title}`} className="compact" value={m.status} options={MILESTONE_STATUS} onChange={v => v && act('milestone.update', { id: m.id, status: v }, { quiet: true })} />
        <IconButton small label={`Move ${m.title} to Trash`} className="row-actions" onClick={() => act('milestone.delete', { id: m.id })}><Trash2 size={13} /></IconButton>
      </div>
    </div>
  )
}

export function MilestoneList({ projectId }: { projectId?: string }) {
  const milestones = useRecords('milestone', m => !projectId || m.projectId === projectId, [projectId])
  const tasks = useRecords('task', t => !!t.milestoneId)
  const projects = useRecords('project')
  if (!milestones) return <Skeleton />
  const sorted = [...milestones].sort((a, b) => (a.status === 'Done' ? 1 : 0) - (b.status === 'Done' ? 1 : 0) || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))
  return (
    <section className="section">
      <div className="section-head">
        <h2>Milestones <span className="count">{milestones.length}</span></h2>
        <Button variant="primary" icon={<Plus size={14} />} onClick={() => newMilestone(projectId ?? null, projects ?? [])}>New milestone</Button>
      </div>
      <div className="rows">
        {sorted.map(m => <MilestoneRow key={m.id} m={m} tasks={(tasks ?? []).filter(t => t.milestoneId === m.id)} projectName={projectId ? undefined : projects?.find(p => p.id === m.projectId)?.name} />)}
      </div>
      {!milestones.length && <EmptyState icon={<Flag size={18} />} title="No milestones yet">Milestones are dated goals, like releases. Their progress comes from the tasks you attach.</EmptyState>}
    </section>
  )
}

/** Roadmap: milestones across projects on a month timeline, then the full list. */
export function Roadmap() {
  const milestones = useRecords('milestone')
  const projects = useRecords('project')
  const dated = (milestones ?? []).filter(m => m.dueDate)
  const months = timelineMonths(dated)

  return (
    <Page title="Roadmap" subtitle="Milestones across all projects, by month.">
      {dated.length > 0 && (
        <ScrollArea axis="x" className="timeline-scroll" focusable={false}>
        <div className="timeline" style={{ gridTemplateColumns: `10rem repeat(${months.length}, minmax(5rem, 1fr))` }} role="table" aria-label="Milestone timeline">
          <div role="row" style={{ display: 'contents' }}>
            <span role="columnheader" />
            {months.map((m, i) => (
              <span key={m} role="columnheader" className="label timeline-month">
                {new Date(`${m}-01T12:00:00`).toLocaleDateString(undefined, i === 0 || m.endsWith('-01') ? { month: 'short', year: 'numeric' } : { month: 'short' })}
              </span>
            ))}
          </div>
          {(projects ?? []).filter(p => dated.some(m => m.projectId === p.id)).map(p => (
            <div role="row" key={p.id} style={{ display: 'contents' }}>
              <a role="rowheader" className="timeline-project" href={href(`projects/${p.id}/milestones`)}>{p.name}</a>
              {months.map(month => (
                <div role="cell" key={month} className="timeline-cell">
                  {dated.filter(m => m.projectId === p.id && m.dueDate!.slice(0, 7) === month).map(m => (
                    <Pill key={m.id} tone={tone(m)} title={`${m.title} · due ${m.dueDate}`}>{m.title}</Pill>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
        </ScrollArea>
      )}
      <MilestoneList />
    </Page>
  )
}

function timelineMonths(items: Milestone[]) {
  const now = new Date()
  const earliest = items.reduce((min, m) => (m.dueDate! < min ? m.dueDate! : min), '9999-12')
  const first = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  if (earliest < '9999') {
    const e = new Date(`${earliest.slice(0, 7)}-01T12:00:00`)
    if (e < first) first.setTime(Math.max(e.getTime(), new Date(now.getFullYear(), now.getMonth() - 6, 1).getTime()))
  }
  const lastDue = items.reduce((max, m) => (m.dueDate! > max ? m.dueDate! : max), now.toISOString().slice(0, 10))
  const last = new Date(`${lastDue.slice(0, 7)}-01T12:00:00`)
  const months: string[] = []
  for (let d = new Date(first); d <= last || months.length < 4; d.setMonth(d.getMonth() + 1)) {
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
    if (months.length >= 12) break
  }
  return months
}
