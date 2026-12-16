import React, { useState } from 'react'
import { Bot, FolderKanban, GitBranch, Plus } from 'lucide-react'
import { activeClaim, isClosed, progressOf } from '../../core/model/plan'
import { StatusLabel } from '../statuses/status'
import { PROJECT_STATUS } from '../../core/model/schemas'
import { Page, ProjectMark } from '../../app/Shell'
import { day, plural, todayIso } from '../../app/format'
import { projectHref, useProjects, useTasks } from '../../app/hooks'
import { href } from '../../app/router'
import { cx, Button, EmptyState, Pill, Segmented, Skeleton } from '../../ui'
import { newProject } from './NewProject'

export const Progress = ({ percent, label }: { percent: number; label?: string }) => (
  <span className="progress-inline"><progress max={100} value={percent} aria-label={label ?? 'Progress'} /><span className="num">{percent}%</span></span>
)

export function Projects() {
  const projects = useProjects()
  const tasks = useTasks()
  const [show, setShow] = useState<'open' | 'all'>('open')
  const list = projects?.filter(p => show === 'all' || p.status !== 'Done').sort((a, b) => PROJECT_STATUS.indexOf(a.status === 'Idea' ? 'Paused' : a.status) - PROJECT_STATUS.indexOf(b.status === 'Idea' ? 'Paused' : b.status) || a.order - b.order)
  const finished = projects?.filter(p => p.status === 'Done').length ?? 0
  return (
    <Page title="Projects" icon={FolderKanban} count={list?.length} actions={<Button variant="primary" icon={<Plus size={14} />} onClick={newProject}>New project</Button>}
      views={finished > 0 && <Segmented size="s" label="Show" value={show} onChange={setShow} options={[{ value: 'open', label: 'Open' }, { value: 'all', label: 'All' }]} />}>
      {!list || !tasks ? <Skeleton /> : list.length ? (
        <div className="project-grid">
          {list.map(p => {
            const mine = tasks.list.filter(t => t.projectId === p.id)
            const progress = progressOf(mine)
            const doing = mine.filter(t => t.status === 'In Progress' || t.status === 'In Review').length
            const agents = [...new Set(mine.map(t => activeClaim(t)?.agent).filter(Boolean))]
            return (
              <article key={p.id} className="item-card project-card">
                <header><ProjectMark project={p} size="m" /><div><h2><a className="stretched" href={href(projectHref(p))}>{p.name}</a></h2>
                  <p className="faint mono">{p.repo ? <><GitBranch size={12} />{p.repo}</> : 'No repo yet'}</p></div>
                  {(p.status !== 'Active' || p.customStatus) && <Pill outline><StatusLabel record={p} /></Pill>}</header>
                {p.goal && <p className="project-goal">{p.goal}</p>}
                <footer>
                  <Progress percent={progress.percent} label={`${p.name}: progress`} />
                  <p className="muted">
                    {plural(mine.filter(t => !isClosed(t)).length, 'open task')}{doing > 0 && `, ${doing} in progress`}
                    {agents.length > 0 && <span className="claim"><Bot size={13} />{agents.join(', ')}</span>}
                    {p.targetDate && <span className={cx('project-due', p.targetDate < todayIso() && p.status !== 'Done' && 'late')}>by {day(p.targetDate)}</span>}
                  </p>
                </footer>
              </article>
            )
          })}
        </div>
      ) : <EmptyState art="projects" title="No projects yet" actions={<Button variant="primary" icon={<Plus size={14} />} onClick={newProject}>New project</Button>}>
        A project holds a roadmap, its tasks, notes and docs, and follows its GitHub repo.</EmptyState>}
    </Page>
  )
}
