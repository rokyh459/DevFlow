import React, { useEffect, useState } from 'react'
import { GitPullRequest, CircleDot, GitCommit, Github, ExternalLink, Plus, Trash2, Link2 } from 'lucide-react'
import { PROJECT_STATUS, type Project } from '../../core/model/schemas'
import { Page, ago } from '../../app/Shell'
import { act, useRecord, useRecords } from '../../app/hooks'
import { href, navigate } from '../../app/router'
import { openForm } from '../../app/FormDialog'
import { Button, EmptyState, IconButton, Pill, Select, Skeleton } from '../../ui'
import { QuickAdd, TaskGroup } from '../tasks/TaskRow'
import { Board } from '../tasks/Board'
import { BugList } from '../bugs/Bugs'
import { MilestoneList } from '../roadmap/Roadmap'
import { NoteList } from '../notes/Notes'
import { listCommits, listIssues, type CommitSummary, type IssueSummary } from '../../core/github/code'
import { EditableText } from '../tasks/TaskDetail'
import { useProjectRoute } from './Projects'

const TABS = [
  { id: 'tasks', label: 'Tasks' },
  { id: 'board', label: 'Board' },
  { id: 'bugs', label: 'Bugs' },
  { id: 'milestones', label: 'Milestones' },
  { id: 'docs', label: 'Docs' },
  { id: 'repo', label: 'Repo' },
]

export function ProjectPage() {
  const { id, tab } = useProjectRoute()
  const project = useRecord('project', id)
  const tasks = useRecords('task', t => t.projectId === id && !t.parentId, [id])
  const bugs = useRecords('bug', b => b.projectId === id && !['Fixed', 'Verified', "Won't Fix"].includes(b.status), [id])

  if (project === undefined) return <Page title=" "><Skeleton /></Page>
  if (!project || project.deletedAt) {
    return (
      <Page title="Project not found" crumbs={[{ label: 'Projects', href: href('projects') }]}>
        <EmptyState icon={<CircleDot size={18} />} title={project?.deletedAt ? 'This project is in Trash' : 'No such project in this workspace'}
          actions={project?.deletedAt && <Button onClick={() => act('project.restore', { id: project.id })}>Restore project</Button>} />
      </Page>
    )
  }

  const update = (patch: Partial<Project>) => act('project.update', { id: project.id, ...patch }, { quiet: true })

  return (
    <Page wide={tab === 'board'} crumbs={[{ label: 'Projects', href: href('projects') }]}
      title={<EditableText key={project.id} fit className="detail-title page-title-edit" value={project.name} label="Project name" onSave={name => name && update({ name })} />}
      subtitle={<EditableText key={`d${project.id}`} className="detail-title subtitle-edit" value={project.description} label="Project description" placeholder="Add a one-line description" onSave={description => update({ description })} />}
      actions={<>
        <Select label="Project status" className="compact" value={project.status} options={PROJECT_STATUS} onChange={v => v && update({ status: v })} />
        <IconButton label="Move project to Trash" onClick={async () => { if (await act('project.delete', { id: project.id })) navigate('projects') }}><Trash2 size={15} /></IconButton>
      </>}>
      <nav className="tabs" aria-label="Project sections">
        {TABS.map(t => (
          <a key={t.id} href={href(`projects/${project.id}/${t.id}`)} aria-current={tab === t.id ? 'page' : undefined}>
            {t.label}
            {t.id === 'tasks' && <span className="key">{tasks?.filter(x => x.status !== 'Done' && x.status !== 'Cancelled').length ?? ''}</span>}
            {t.id === 'bugs' && (bugs?.length ?? 0) > 0 && <span className="key">{bugs!.length}</span>}
          </a>
        ))}
      </nav>
      {tab === 'tasks' && tasks && (
        <TaskGroup title="Tasks" tasks={tasks} showProject={false}>
          <QuickAdd defaults={{ projectId: project.id }} placeholder="Add a task…   !high  @login  due:fri" />
        </TaskGroup>
      )}
      {tab === 'board' && tasks && <Board tasks={tasks} />}
      {tab === 'bugs' && <BugList projectId={project.id} />}
      {tab === 'milestones' && <MilestoneList projectId={project.id} />}
      {tab === 'docs' && <NoteList projectId={project.id} kind="doc" />}
      {tab === 'repo' && <RepoPanel project={project} />}
    </Page>
  )
}

function RepoPanel({ project }: { project: Project }) {
  const [issues, setIssues] = useState<IssueSummary[] | null>(null)
  const [commits, setCommits] = useState<CommitSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const repo = project.repoFullName

  useEffect(() => {
    if (!repo) return
    setIssues(null); setCommits(null); setError(null)
    Promise.all([listIssues(repo), listCommits(repo)])
      .then(([i, c]) => { setIssues(i); setCommits(c) })
      .catch(e => setError(e.message))
  }, [repo])

  const link = () => openForm({
    title: repo ? 'Change linked repo' : 'Link a code repo',
    description: 'DevFlow shows its open issues, pull requests and recent commits here, and you can turn an issue into a task.',
    fields: [{ key: 'repo', label: 'Repository', placeholder: 'owner/repo or a github.com URL', required: true, initial: repo ?? '' }],
    submitLabel: 'Link repo',
    onSubmit: async ({ repo: input }) => {
      const m = /(?:github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(input)
      if (!m) return 'Use the form owner/repo'
      await act('project.update', { id: project.id, repoFullName: m[1] }, { quiet: true })
    },
  })

  if (!repo) {
    return (
      <EmptyState icon={<Github size={18} />} title="No code repo linked" actions={<Button variant="primary" icon={<Link2 size={14} />} onClick={link}>Link a repo</Button>}>
        Link the project’s GitHub repo to see its open issues, pull requests and commits beside your tasks.
      </EmptyState>
    )
  }

  const toTask = (i: IssueSummary) => act('task.create', { title: i.title, projectId: project.id, links: [`${repo}#${i.number}`] })

  return (
    <div className="repo-grid">
      <div className="section-head" style={{ gridColumn: '1 / -1' }}>
        <a href={`https://github.com/${repo}`} target="_blank" rel="noreferrer" className="mono" style={{ display: 'inline-flex', gap: 'var(--s-2)', alignItems: 'center' }}>
          <Github size={14} />{repo}<ExternalLink size={12} />
        </a>
        <Button small variant="quiet" onClick={link}>Change</Button>
      </div>
      {error && <p className="notice red" style={{ gridColumn: '1 / -1' }}>{error}</p>}
      <section className="section">
        <div className="section-head"><h2>Open issues & PRs <span className="count">{issues?.length ?? ''}</span></h2></div>
        {!issues && !error ? <Skeleton rows={5} /> : (
          <div className="rows">
            {issues?.map(i => (
              <div key={i.number} className="row">
                <a className="row-open" href={i.url} target="_blank" rel="noreferrer" aria-label={`Open #${i.number} on GitHub`} />
                {i.isPr ? <GitPullRequest size={14} style={{ color: 'var(--green)' }} /> : <CircleDot size={14} style={{ color: 'var(--green)' }} />}
                <div className="row-main"><span className="row-title">{i.title}</span><span className="key">#{i.number}</span></div>
                <div className="row-meta">
                  {i.draft && <Pill>Draft</Pill>}
                  <span className="hide-narrow">{ago(i.updatedAt)}</span>
                  {!i.isPr && <Button small className="row-actions" icon={<Plus size={12} />} onClick={() => toTask(i)}>Task</Button>}
                </div>
              </div>
            ))}
            {issues?.length === 0 && <p className="muted" style={{ padding: 'var(--s-3)' }}>No open issues or pull requests.</p>}
          </div>
        )}
      </section>
      <section className="section">
        <div className="section-head"><h2>Recent commits</h2></div>
        {!commits && !error ? <Skeleton rows={5} /> : (
          <div className="rows">
            {commits?.map(c => (
              <div key={c.sha} className="row">
                <a className="row-open" href={c.url} target="_blank" rel="noreferrer" aria-label={`Open commit ${c.sha.slice(0, 7)}`} />
                <GitCommit size={14} className="faint" />
                <div className="row-main"><span className="row-title">{c.message}</span></div>
                <div className="row-meta"><span className="key">{c.sha.slice(0, 7)}</span><span className="hide-narrow">{ago(c.date)}</span></div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
