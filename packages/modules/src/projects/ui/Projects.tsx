import { useState } from 'react'
import { isOn } from '@devflow/core/modules/flags'
import type { Project } from '@devflow/core/model/schemas'
import { Bot, Download, Flag, FolderKanban, Github, MoreHorizontal, Pin, Plus } from 'lucide-react'
import { activeClaim, progressOf } from '@devflow/core/model/plan'
import { StatusLabel } from '@devflow/kit/layout/status'
import { PROJECT_STATUS } from '@devflow/core/model/schemas'
import { Page } from '@devflow/kit/layout/Page'
import { ProjectMark } from '@devflow/kit/forms/options'
import { day, todayIso } from '@devflow/kit/data/format'
import { projectHref, useProjects, useRecords, useTasks } from '@devflow/kit/data/hooks'
import { href } from '@devflow/kit/routing/router'
import { STAND_IN, TASKS } from '@devflow/kit/data/samples'
import { cx, Button, EmptyState, Ghost, IconButton, Menu, Pill, Segmented, useTicks } from '@devflow/ui'
import { downloadProjects } from '@devflow/kit/downloads/downloads'
import { zipFormats } from '@devflow/kit/downloads/formats'
import { openDownload } from '@devflow/kit/downloads/DownloadForm'
import { newProject } from './NewProject'
import { useProjectQuick } from '@devflow/kit/projects/quick'

/** A finished project keeps its pin, but doesn't stand above the open ones. */
const onTop = (p: Project) => p.pinned && p.status !== 'Done'

function CardMenu({ project }: { project: Project }) {
  const quick = useProjectQuick(project)
  return <Menu label={`${project.name} options`} placement="bottom-end" items={quick.items} onPick={quick.pick}
    trigger={p => <IconButton small label={`${project.name} options`} {...p}><MoreHorizontal size={16} /></IconButton>} />
}

export function Projects() {
  const projects = useProjects()
  const tasks = useTasks()
  const milestones = useRecords('milestone')
  const [show, setShow] = useState<'open' | 'all'>('open')
  const list = projects?.filter(p => show === 'all' || p.status !== 'Done').sort((a, b) => Number(onTop(b)) - Number(onTop(a)) || PROJECT_STATUS.indexOf(a.status === 'Idea' ? 'Paused' : a.status) - PROJECT_STATUS.indexOf(b.status === 'Idea' ? 'Paused' : b.status) || a.order - b.order)
  const finished = projects?.filter(p => p.status === 'Done').length ?? 0
  const ticks = useTicks({ items: tasks && list || [], loading: !tasks || !list, idOf: p => p.id, noun: ['project', 'projects'], actions: () => [
    { id: 'download', label: 'Download', icon: <Download size={15} />, formats: zipFormats(), run: async (some, clear, as) => { if (await downloadProjects(some.length === 1 ? some[0].name : `Projects ${todayIso()}`, some.map(p => p.id), ['tasks', 'notes', 'docs', 'snippets'], as)) clear() } },
  ], table: { Name: p => p.name, Status: p => p.status, Goal: p => p.goal, Repository: p => p.repo ?? '', Due: p => p.targetDate ?? '', Tasks: p => tasks?.list.filter(t => t.projectId === p.id && t.status !== 'Cancelled').length ?? 0, Done: p => tasks?.list.filter(t => t.projectId === p.id && t.status === 'Done').length ?? 0 } })
  return (
    <Page title="Projects" icon={FolderKanban} count={list?.length} actions={<>{!!projects?.length && <Button icon={<Download size={14} />} onClick={() => void openDownload()}>Download…</Button>}<Button variant="primary" icon={<Plus size={14} />} onClick={newProject}>New project</Button></>}
      views={(!!list?.length || finished > 0) && <>{!!list?.length && ticks.all}{finished > 0 && <Segmented size="s" label="Show" value={show} onChange={setShow} options={[{ value: 'open', label: 'Open' }, { value: 'all', label: 'All' }]} />}</>}>
      <Ghost on={!list || !tasks}>{!list || !tasks || list.length ? (
        <div className="stack"><div className="project-grid">
          {(tasks && list || STAND_IN.project).map(p => {
            const mine = (tasks && list ? tasks.list : TASKS).filter(t => t.projectId === p.id && t.status !== 'Cancelled')
            const progress = progressOf(mine)
            const done = mine.filter(t => t.status === 'Done').length
            const doing = mine.filter(t => t.status === 'In Progress' || t.status === 'In Review').length
            const todo = mine.length - done - doing
            const agents = [...new Set(mine.map(t => activeClaim(t)?.agent).filter(Boolean))]
            const next = (milestones ?? []).filter(m => m.projectId === p.id && !m.completedAt).sort((a, b) => (a.targetDate ?? '9999').localeCompare(b.targetDate ?? '9999') || a.order - b.order)[0]
            const late = (d: string | null) => !!d && d < todayIso() && p.status !== 'Done'
            const share = (n: number) => `${(n / mine.length) * 100}%`
            return (
              <article key={p.id} className="item-card project-card">
                <header>{ticks.box(p)}<ProjectMark project={p} size="m" />
                  <div><h2><a className="stretched" href={href(projectHref(p))}>{p.name}</a></h2>
                    {isOn('github.repos') && <p className="project-repo">{p.repo ? <><Github size={12} aria-hidden="true" />{p.repo}</> : 'No GitHub repo yet'}</p>}</div>
                  {(p.status !== 'Active' || p.customStatus) && <Pill outline><StatusLabel record={p} /></Pill>}
                  {p.pinned && <Pin size={14} className="note-pin" aria-label="Pinned" />}<CardMenu project={p} /></header>
                {p.goal && <p className="project-goal">{p.goal}</p>}
                {!isOn('tasks') ? null : mine.length ? (
                  <div className="project-progress">
                    <div className="project-progress-head"><span>{mine.length} {mine.length === 1 ? 'task' : 'tasks'}</span><strong className="num">{progress.percent}%</strong></div>
                    <div className="project-bar" role="img" aria-label={`${done} done, ${doing} in progress, ${todo} to do`}>
                      {done > 0 && <span data-part="done" style={{ width: share(done) }} />}{doing > 0 && <span data-part="doing" style={{ width: share(doing) }} />}
                    </div>
                    <ul className="project-legend">
                      {done > 0 && <li data-part="done">{done} done</li>}{doing > 0 && <li data-part="doing">{doing} in progress</li>}{todo > 0 && <li data-part="todo">{todo} to do</li>}
                    </ul>
                  </div>
                ) : <p className="project-empty">No tasks yet.</p>}
                {(next || isOn('roadmap') || agents.length > 0 || p.targetDate) && <footer>
                  {next ? <span className={cx('project-next', late(next.targetDate) && 'late')}><Flag size={13} aria-hidden="true" />{next.title}{next.targetDate && <span className="faint"> · {day(next.targetDate)}</span>}</span>
                    : isOn('roadmap') && <span className="faint">No milestone ahead</span>}
                  {agents.length > 0 && <span className="claim"><Bot size={13} aria-hidden="true" />{agents.join(', ')}</span>}
                  {p.targetDate && <span className={cx('project-due', late(p.targetDate) && 'late')}>Due {day(p.targetDate)}</span>}
                </footer>}
              </article>
            )
          })}
        </div>{ticks.dock}</div>
      ) : <EmptyState art="projects" title="No projects yet" actions={<Button variant="primary" icon={<Plus size={14} />} onClick={newProject}>New project</Button>}>
        {isOn('github.repos') ? 'Start from a GitHub repo, or without one.' : 'Give what you work on a place.'}</EmptyState>}</Ghost>
    </Page>
  )
}
