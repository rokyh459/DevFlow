import { TurnedOff } from '@devflow/kit/layout/TurnedOff'
import { isOn } from '@devflow/core/modules/flags'
import React, { useEffect, useState } from 'react'
import { CirclePlus, TriangleAlert } from 'lucide-react'
import { github } from '@devflow/core/github/token'
import { linkUrl, parseGitHubUrl } from '@devflow/core/github/repo'
import type { RestCommit } from '@devflow/core/github/wire/code'
import type { RestIssue } from '@devflow/core/github/wire/work'
import type { Task, TaskLink } from '@devflow/core/model/schemas'
import { Page } from '@devflow/kit/layout/Page'
import { act, projectHref, useBusy, useProjects, useTasks } from '@devflow/kit/data/hooks'
import { navigate, useRoute } from '@devflow/kit/routing/router'
import { Button, Dropdown, EmptyState, Field, Ghost, Input, RadioGroup } from '@devflow/ui'
import { newProject } from '@devflow/kit/forms/create'
import { projectOptions } from '@devflow/kit/forms/options'

const NAME = { issue: 'issue', pr: 'pull request', branch: 'branch', commit: 'commit', repo: 'repo' }

const nothing = () => {}
/** The form below before there is anything to fill it with. */
const AddShape = () => (
  <div className="card add-form">
    <p className="muted">Pull request in someone/dashboard#200</p>
    <RadioGroup legend="Add as" hideLegend variant="cards" columns={2} value="new" onChange={nothing} options={[{ value: 'new', label: 'A new task' }, { value: 'link', label: 'A link on a task' }]} />
    <Field label="Title" required><Input value="" onChange={nothing} /></Field>
    {isOn('projects') && <Field label="Project"><Dropdown value={null} allowEmpty="Unsorted" options={[]} onChange={nothing} /></Field>}
    <footer><Button variant="primary">Add task</Button></footer>
  </div>
)

/** "Add to DevFlow" on github.com: a repo becomes a project, anything else a new task or a link on one. */
export function AddPage() {
  const url = useRoute().params.get('url') ?? ''
  const target = parseGitHubUrl(url)
  const projects = useProjects()
  const tasks = useTasks()
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [how, setHow] = useState<'new' | 'link'>('new')
  const [projectId, setProjectId] = useState<string | null>(null)
  const [taskId, setTaskId] = useState<string | null>(null)
  const [busy, run] = useBusy()
  const known = projects?.find(p => p.repo?.toLowerCase() === target?.repo.toLowerCase())
  useEffect(() => { if (known) setProjectId(known.id) }, [known?.id])
  useEffect(() => {
    if (!target?.ref) return
    if (target.kind === 'branch') return setTitle(target.ref)
    const read = async () => {
      const g = await github(), at = `/repos/${target.repo}`
      if (target.kind === 'commit') return { title: (await g.call<RestCommit>('GET', `${at}/commits/${target.ref}`))!.commit.message.split('\n')[0], body: '' }
      const x = (await g.call<RestIssue>('GET', `${at}/issues/${target.ref}`))!
      return { title: x.title, body: target.kind === 'issue' ? x.body ?? '' : '' }
    }
    read().then(x => { setTitle(x.title); setBody(x.body) }, e => setError((e as Error).message))
  }, [url])
  if (!projects || !tasks) return <Page title="Add to DevFlow" icon={CirclePlus} narrow><Ghost><AddShape /></Ghost></Page>
  if (!target) return <Page title="Add to DevFlow" icon={CirclePlus} narrow><EmptyState art="missing" title="That isn’t something on GitHub">Open something on github.com and choose “Add to DevFlow”.</EmptyState></Page>

  if (target.kind === 'repo') {
    return (
      <Page title="Add to DevFlow" icon={CirclePlus} narrow>
        <EmptyState art="link" title={known ? `${target.repo} is ${known.name}` : target.repo}
          actions={known ? <Button variant="primary" onClick={() => navigate(projectHref(known))}>Open the project</Button> : isOn('projects') && <Button variant="primary" onClick={() => newProject(target.repo)}>Make it a project</Button>}>
          {known ? 'This repo is already connected.' : ''}
        </EmptyState>
      </Page>
    )
  }
  if (!isOn('tasks')) return <TurnedOff page="inbox" />
  const link: TaskLink = { kind: target.kind, repo: target.repo, ref: target.ref! }
  const already = tasks.list.find(t => t.links.some(l => l.kind === link.kind && l.ref === link.ref && l.repo.toLowerCase() === link.repo.toLowerCase()))
  const open = (t: Task) => navigate(t.projectId ? projectHref(t.projectId, 'tasks') : 'inbox', { task: t.id })
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      const done = how === 'link' ? await act('task.link', { id: taskId, link })
        : projectId ? await act('task.create', { projectId, title: title.trim(), description: body, links: [link] })
          : await act('task.capture', { title: title.trim(), description: body, sourceUrl: linkUrl(link) })
      if (done) open(done)
    })
  }
  return (
    <Page title="Add to DevFlow" icon={CirclePlus} narrow>
      <Ghost on={false}>
      {already && <div className="notice"><span style={{ flex: 1 }}>This {NAME[target.kind]} is already on the task “{already.title}”.</span><Button small onClick={() => open(already)}>Open it</Button></div>}
      {error && <p className="notice amber"><TriangleAlert size={15} />{error}</p>}
      <form className="card add-form" onSubmit={submit}>
        <p className="muted">{NAME[target.kind].replace(/^./, c => c.toUpperCase())} in <a className="mono" href={url} target="_blank" rel="noreferrer">{target.repo}{target.kind === 'issue' || target.kind === 'pr' ? `#${target.ref}` : ''}</a></p>
        <RadioGroup legend="Add as" hideLegend variant="cards" columns={2} value={how} onChange={setHow} options={[{ value: 'new', label: 'A new task' }, { value: 'link', label: 'A link on a task' }]} />
        {how === 'new' ? <>
          <Field label="Title" required><Input value={title} onChange={e => setTitle(e.target.value)} autoFocus /></Field>
          {isOn('projects') && <Field label="Project"><Dropdown value={projectId} allowEmpty="Unsorted" options={projectOptions(projects)} onChange={setProjectId} /></Field>}
        </> : <Field label="Task"><Dropdown searchable placeholder="Choose a task" value={taskId} onChange={setTaskId}
          options={tasks.list.filter(t => (t.projectId || !isOn('projects')) && t.status !== 'Cancelled').sort((a, b) => Number(b.projectId === known?.id) - Number(a.projectId === known?.id) || b.updatedAt.localeCompare(a.updatedAt)).slice(0, 200)
            .map(t => ({ value: t.id, label: t.title, group: projects.find(p => p.id === t.projectId)?.name }))} /></Field>}
        <footer><Button type="submit" variant="primary" loading={busy} disabled={how === 'new' ? !title.trim() : !taskId}>{how === 'new' ? 'Add task' : 'Add link'}</Button></footer>
      </form>
      </Ghost>
    </Page>
  )
}
