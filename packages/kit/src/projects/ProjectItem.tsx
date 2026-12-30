import { CircleDot, GitPullRequest } from 'lucide-react'
import { isClosed, progressOf } from '@devflow/core/model/plan'
import type { RepoSnapshot } from '@devflow/core/github/repo'
import type { Project, Task } from '@devflow/core/model/schemas'
import { ProjectMark } from '../forms/options'
import { plural } from '../data/format'
import { projectHref } from '../data/hooks'
import { isOn } from '@devflow/core/modules/flags'
import { href } from '../routing/router'

export const Progress = ({ percent, label }: { percent: number; label?: string }) => (
  <span className="progress-inline"><progress max={100} value={percent} aria-label={label ?? 'Progress'} /><span className="num">{percent}%</span></span>
)

/** A project with how far along it is. */
export function ProjectItem({ project: p, tasks, repo }: { project: Project; tasks: Task[]; repo?: RepoSnapshot }) {
  const own = tasks.filter(t => t.projectId === p.id), { percent } = progressOf(own)
  const open = own.filter(t => !isClosed(t)), doing = open.filter(t => t.status === 'In Progress' || t.status === 'In Review').length
  return (
    <div className="row home-project">
      <a className="row-open" href={href(projectHref(p))} aria-label={`Open ${p.name}${own.length ? `, ${percent}% done` : ''}`} />
      <ProjectMark project={p} size="m" />
      <div className="home-what"><span>{p.name}</span><span>{!isOn('tasks') ? p.goal : !own.length ? 'No tasks yet' : open.length ? [`${open.length} open`, doing > 0 && `${doing} in progress`].filter(Boolean).join(' · ') : 'All done'}</span></div>
      {repo && <span className="home-end" title={`${plural(repo.openPulls, 'open pull request')}, ${plural(repo.openIssues, 'open issue')}`}>
        <span className="link-mark"><GitPullRequest size={13} aria-hidden="true" />{repo.openPulls}<span className="visually-hidden"> open pull requests</span></span>
        <span className="link-mark"><CircleDot size={13} aria-hidden="true" />{repo.openIssues}<span className="visually-hidden"> open issues</span></span></span>}
      {own.length > 0 && <><b>{percent}%</b><span className="home-bar" aria-hidden="true"><span style={{ width: `${percent}%` }} /></span></>}
    </div>
  )
}
