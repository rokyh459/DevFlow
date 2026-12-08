import React, { useState } from 'react'
import { Bug as BugIcon, Plus } from 'lucide-react'
import { BUG_SEVERITY, BUG_STATUS, PRIORITY, type Bug } from '../../core/model/schemas'
import { Page } from '../../app/Shell'
import { act, useKey, useRecords } from '../../app/hooks'
import { setParam, useRoute } from '../../app/router'
import { openForm } from '../../app/FormDialog'
import { AiBadge, Avatar, Button, EmptyState, Pill, Segmented, Skeleton, type Tone } from '../../ui'

const CLOSED = ['Fixed', 'Verified', "Won't Fix"]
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

export function BugList({ projectId }: { projectId?: string }) {
  const bugs = useRecords('bug', b => !projectId || b.projectId === projectId, [projectId])
  const projects = useRecords('project')
  const [show, setShow] = useState<'open' | 'closed'>('open')
  const key = useKey()
  const route = useRoute()
  if (!bugs) return <Skeleton />
  const shown = bugs.filter(b => (show === 'open') !== CLOSED.includes(b.status))
    .sort((a, b) => BUG_SEVERITY.indexOf(b.severity) - BUG_SEVERITY.indexOf(a.severity) || PRIORITY.indexOf(b.priority) - PRIORITY.indexOf(a.priority))

  return (
    <section className="section">
      <div className="section-head">
        <Segmented label="Bug state" value={show} onChange={setShow} options={[
          { value: 'open', label: <>Open <span className="key">{bugs.filter(b => !CLOSED.includes(b.status)).length}</span></> },
          { value: 'closed', label: 'Closed' },
        ]} />
        <Button variant="primary" icon={<Plus size={14} />} onClick={() => newBug(projectId, projects)}>Report bug</Button>
      </div>
      <div className="rows">
        {shown.map(b => (
          <div key={b.id} className="row" data-selected={route.params.get('bug') === b.id}>
            <button className="row-open" aria-label={`Open bug ${b.title}`} onClick={() => setParam('bug', b.id)} />
            <BugIcon size={14} style={{ color: CLOSED.includes(b.status) ? 'var(--text-faint)' : `var(--${severityTone(b.severity) ?? 'text-muted'})` }} />
            <div className="row-main"><span className={`row-title ${CLOSED.includes(b.status) ? 'done' : ''}`}>{b.title}</span><span className="key hide-narrow">{key(b.id)}</span></div>
            <div className="row-meta">
              {b.via === 'agent' && <AiBadge />}
              {!projectId && <span className="hide-narrow">{projects?.find(p => p.id === b.projectId)?.name}</span>}
              <span>{b.status}</span>
              <Pill tone={severityTone(b.severity)}>{b.severity}</Pill>
              <span className="avatars">{b.assignees.slice(0, 2).map(a => <Avatar key={a} login={a} />)}</span>
            </div>
          </div>
        ))}
      </div>
      {!shown.length && (
        <EmptyState icon={<BugIcon size={18} />} title={show === 'open' ? 'No open bugs' : 'No closed bugs yet'}>
          {show === 'open' ? 'Report one when something breaks; agents can file bugs here too.' : 'Bugs marked Fixed, Verified or Won’t Fix collect here.'}
        </EmptyState>
      )}
    </section>
  )
}

export function Bugs() {
  return <Page title="Bugs" subtitle="Every open bug across projects, worst first."><BugList /></Page>
}

export { BUG_STATUS }
