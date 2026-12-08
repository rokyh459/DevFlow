import React, { useEffect } from 'react'
import { X, Trash2, CircleDot, Flag, AlertTriangle, FolderKanban, Plus } from 'lucide-react'
import { BUG_SEVERITY, BUG_STATUS, PRIORITY, type Bug } from '../../core/model/schemas'
import { Button, IconButton, Select } from '../../ui'
import { act, useKey, useRecord, useRecords } from '../../app/hooks'
import { setParam } from '../../app/router'
import { ago } from '../../app/Shell'
import { EditableText } from '../tasks/TaskDetail'
import { Comments } from '../comments/Comments'

export function BugDetail({ id }: { id: string }) {
  const bug = useRecord('bug', id)
  const projects = useRecords('project')
  const key = useKey()
  const close = () => setParam('bug', null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target as HTMLElement).closest('dialog, .menu')) close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  if (!bug) return <aside className="detail" aria-label="Bug details"><div className="detail-inner"><IconButton label="Close" onClick={close}><X size={16} /></IconButton></div></aside>
  const update = (patch: Partial<Bug>) => act('bug.update', { id: bug.id, ...patch }, { quiet: true })

  return (
    <aside className="detail" aria-label="Bug details">
      <div className="detail-inner">
        <div className="detail-top">
          <span className="detail-meta"><span className="key">{key(bug.id)}</span> · reported {ago(bug.createdAt)}{bug.createdBy ? ` by @${bug.createdBy}` : ''}</span>
          <IconButton label="Move bug to Trash" onClick={async () => { if (await act('bug.delete', { id: bug.id })) close() }}><Trash2 size={15} /></IconButton>
          <IconButton label="Close details" onClick={close}><X size={16} /></IconButton>
        </div>
        <EditableText key={`t${bug.id}`} className="detail-title" value={bug.title} label="Title" onSave={title => title && update({ title })} />
        <dl className="props">
          <dt><CircleDot size={13} />Status</dt><dd><Select label="Status" value={bug.status} options={BUG_STATUS} onChange={v => v && update({ status: v })} /></dd>
          <dt><AlertTriangle size={13} />Severity</dt><dd><Select label="Severity" value={bug.severity} options={BUG_SEVERITY} onChange={v => v && update({ severity: v })} /></dd>
          <dt><Flag size={13} />Priority</dt><dd><Select label="Priority" value={bug.priority} options={PRIORITY} onChange={v => v && update({ priority: v })} /></dd>
          <dt><FolderKanban size={13} />Project</dt><dd><Select label="Project" value={bug.projectId} allowEmpty="No project" options={(projects ?? []).map(p => ({ value: p.id, label: p.name }))} onChange={v => update({ projectId: v })} /></dd>
        </dl>
        <section className="section">
          <div className="section-head"><h2>Steps to reproduce</h2></div>
          <EditableText key={`s${bug.id}`} multiline className="textarea mono-text" value={bug.stepsToReproduce} label="Steps to reproduce" placeholder="1. …  Expected … / Actual …" onSave={stepsToReproduce => update({ stepsToReproduce })} />
        </section>
        <section className="section">
          <div className="section-head"><h2>Notes</h2></div>
          <EditableText key={`d${bug.id}`} multiline className="textarea" value={bug.description} label="Description" placeholder="Logs, environment, suspected cause…" onSave={description => update({ description })} />
        </section>
        <Button icon={<Plus size={14} />} onClick={async () => {
          const task = await act<{ id: string }>('task.create', { title: `Fix: ${bug.title}`, projectId: bug.projectId, priority: bug.priority, description: `Bug ${key(bug.id)}` })
          if (task) { await update({ status: bug.status === 'Open' ? 'In Progress' : bug.status }); setParam('bug', null); setTimeout(() => setParam('task', task.id)) }
        }}>Create a fix task</Button>
        <Comments targetType="bug" targetId={bug.id} />
      </div>
    </aside>
  )
}
