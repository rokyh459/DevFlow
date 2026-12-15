import React, { useMemo, useState } from 'react'
import { Columns3, List, ListTodo } from 'lucide-react'
import { isClosed, isReady } from '../../core/model/plan'
import type { Project, Task } from '../../core/model/schemas'
import { EmptyState, SearchField, Segmented, Select, Skeleton } from '../../ui'
import { Section } from '../../app/Shell'
import { usePlan, useTasks } from '../../app/hooks'
import { Board } from './Board'
import { QuickAdd, TaskRow } from './TaskRow'

const ORDER = ['In Progress', 'In Review', 'Todo', 'Backlog'] as const
const VIEW_KEY = 'devflow-tasks-view'

export function ProjectTasks({ project }: { project: Project }) {
  const data = usePlan(project.id)
  const all = useTasks()
  const [view, setView] = useState<'list' | 'board'>(() => (localStorage.getItem(VIEW_KEY) === 'board' ? 'board' : 'list'))
  const [search, setSearch] = useState('')
  const [only, setOnly] = useState<string | null>(null)
  const [milestone, setMilestone] = useState<string | null>(null)
  const [label, setLabel] = useState<string | null>(null)
  const [showDone, setShowDone] = useState(false)
  const tasks = data?.tasks
  const labels = useMemo(() => [...new Set((tasks ?? []).flatMap(t => t.labels))].sort(), [tasks])
  if (!data || !all || !tasks) return <Skeleton />

  const words = search.toLowerCase().trim().replace(/^#/, '')
  const shown = tasks.filter(t =>
    (!words || t.title.toLowerCase().includes(words) || `${project.key}-${t.number}`.toLowerCase().includes(words) || t.labels.some(l => l.toLowerCase().includes(words)))
    && (!milestone || (milestone === 'none' ? !t.milestoneId : t.milestoneId === milestone))
    && (!label || t.labels.includes(label))
    && (!only || (only === 'ready' ? isReady(t, all.byId) : only === 'blocked' ? !isClosed(t) && !isReady(t, all.byId) && (t.status === 'Todo' || t.status === 'Backlog') : t.priority === 'High' || t.priority === 'Urgent')))
  const milestones = data.plan.flatMap(p => p.milestones.map(m => m.milestone))
  const filtering = !!(words || milestone || label || only)
  const done = shown.filter(isClosed).sort((a, b) => (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt))
  const row = (t: Task) => <TaskRow key={t.id} task={t} project={project} byId={all.byId} showStatus={false} />

  return (
    <div className="stack">
      <div className="toolbar">
        <SearchField wrapperClassName="toolbar-search" value={search} onChange={setSearch} placeholder="Find a task…" aria-label="Find a task" />
        <Select label="Show" className="compact" value={only} allowEmpty="All tasks" options={[{ value: 'ready', label: 'Ready to start' }, { value: 'blocked', label: 'Waiting for others' }, { value: 'important', label: 'High and urgent' }]} onChange={setOnly} />
        {milestones.length > 0 && <Select label="Milestone" className="compact" value={milestone} allowEmpty="Every milestone" options={[...milestones.map(m => ({ value: m.id, label: m.title })), { value: 'none', label: 'No milestone' }]} onChange={setMilestone} />}
        {labels.length > 0 && <Select label="Label" className="compact" value={label} allowEmpty="Every label" options={labels} onChange={setLabel} />}
        <span className="page-spacer" />
        <Segmented size="s" label="View" value={view} onChange={v => { setView(v); localStorage.setItem(VIEW_KEY, v) }}
          options={[{ value: 'list', label: 'List', icon: <List size={14} /> }, { value: 'board', label: 'Board', icon: <Columns3 size={14} /> }]} />
      </div>
      {!filtering && <div className="rows"><QuickAdd defaults={{ projectId: project.id }} placeholder="Add a task…" /></div>}
      {!shown.length ? (
        filtering ? <EmptyState icon={<ListTodo size={18} />} title="No task matches">Change or clear the filters above.</EmptyState>
          : <EmptyState icon={<ListTodo size={18} />} title="No tasks yet">Add the first one above, plan them on the Roadmap, or ask an agent to write the plan.</EmptyState>
      ) : view === 'board' ? <Board tasks={shown} project={project} byId={all.byId} /> : (
        <>
          {ORDER.map(status => {
            const group = shown.filter(t => t.status === status).sort((a, b) => a.order - b.order)
            return group.length ? <Section key={status} title={status} count={group.length}><div className="rows">{group.map(row)}</div></Section> : null
          })}
          {done.length > 0 && (
            <Section title="Finished" count={done.length} actions={<button type="button" className="btn ghost small" aria-expanded={showDone} onClick={() => setShowDone(s => !s)}>{showDone ? 'Hide' : 'Show'}</button>}>
              {showDone && <div className="rows">{done.map(row)}</div>}
            </Section>
          )}
        </>
      )}
    </div>
  )
}
