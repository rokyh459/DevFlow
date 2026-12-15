import React from 'react'
import { FolderX, MoreHorizontal, RefreshCw, RotateCcw, Trash2 } from 'lucide-react'
import { refreshRepo } from '../../core/github/automation'
import type { Project } from '../../core/model/schemas'
import { Page, ProjectMark } from '../../app/Shell'
import { EditableText } from '../../app/EditableText'
import { act, projectHref, useBusy, useRecord, useSnapshot } from '../../app/hooks'
import { confirmAction } from '../../app/FormDialog'
import { href, navigate, useRoute } from '../../app/router'
import { Button, EmptyState, IconButton, Menu } from '../../ui'
import { ProjectTasks } from '../tasks/Tasks'
import { Roadmap } from '../roadmap/Roadmap'
import { ProjectNotes } from '../notes/Notes'
import { ProjectDocs } from '../docs/Docs'
import { DocPage } from '../docs/DocPage'
import { GitHubTab } from '../github/GitHubTab'
import { ActivityFeed } from '../activity/Activity'
import { Overview } from './Overview'

const TABS = [['', 'Overview'], ['roadmap', 'Roadmap'], ['tasks', 'Tasks'], ['notes', 'Notes'], ['docs', 'Docs'], ['github', 'GitHub'], ['activity', 'Activity']] as const

export function ProjectPage({ id }: { id: string }) {
  const project = useRecord('project', id)
  const route = useRoute()
  const tab = route.path[2] ?? ''
  if (project === undefined) return null
  if (!project || project.deletedAt) {
    return (
      <Page title="Project" crumbs={[{ label: 'Projects', href: href('projects') }]}>
        <EmptyState icon={<FolderX size={18} />} title={project ? `${project.name} is in Trash` : 'This project doesn’t exist'}
          actions={project && <Button variant="primary" icon={<RotateCcw size={14} />} onClick={() => act('project.restore', { id })}>Restore it</Button>}>
          {project ? 'Its tasks, notes and docs come back with it.' : 'It may have been deleted on another device.'}
        </EmptyState>
      </Page>
    )
  }
  if (tab === 'docs' && route.path[3]) return <DocPage key={route.path[3]} project={project} id={route.path[3]} />
  return (
    <Page title={<><ProjectMark project={project} size="m" /><EditableText fit className="page-title-edit" value={project.name} label="Project name" onSave={name => name && act('project.update', { id, name }, { quiet: true })} /></>}
      actions={<ProjectActions project={project} />}
      tabs={<nav className="tabs" aria-label="Project">{TABS.map(([path, label]) => <a key={path} href={href(projectHref(id, path))} aria-current={tab === path ? 'page' : undefined}>{label}</a>)}</nav>}>
      {tab === 'roadmap' ? <Roadmap project={project} /> : tab === 'tasks' ? <ProjectTasks project={project} /> : tab === 'notes' ? <ProjectNotes project={project} />
        : tab === 'docs' ? <ProjectDocs project={project} /> : tab === 'github' ? <GitHubTab project={project} /> : tab === 'activity' ? <ActivityFeed projectId={id} /> : <Overview project={project} />}
    </Page>
  )
}

function ProjectActions({ project }: { project: Project }) {
  const snap = useSnapshot(project.repo)
  const [busy, run] = useBusy()
  return (
    <>
      {project.repo && <IconButton small label={snap ? 'Check GitHub now' : 'Read the repo'} disabled={busy} onClick={() => run(() => refreshRepo(project))}><RefreshCw size={14} className={busy ? 'spin' : ''} /></IconButton>}
      <Menu label="Project actions" placement="bottom-end" items={[{ value: 'trash', label: 'Move project to Trash…', icon: <Trash2 size={14} />, danger: true }]}
        onPick={() => confirmAction(`Move ${project.name} to Trash?`, 'Its roadmap, tasks, notes and docs go with it, and come back if you restore it. Nothing changes on GitHub.', 'Move to Trash',
          async () => { if (await act('project.delete', { id: project.id })) navigate('projects') })}
        trigger={p => <IconButton small label="Project actions" {...p}><MoreHorizontal size={16} /></IconButton>} />
    </>
  )
}
