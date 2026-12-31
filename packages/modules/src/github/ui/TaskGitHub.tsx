import React from 'react'
import { CircleDot, ClipboardPaste, GitBranch, GitCommitHorizontal, GitPullRequest, Link2, Plus, X } from 'lucide-react'
import { linkLabel } from '@devflow/core/actions/entities/links'
import { linkUrl, parseGitHubUrl } from '@devflow/core/github/repo'
import { taskKey } from '@devflow/core/model/plan'
import type { Project, Task, TaskLink } from '@devflow/core/model/schemas'
import { act, projectHref, repoAct, useBusy, useRecord, useSnapshot } from '@devflow/kit/data/hooks'
import { href, navigate, setParam, useRoute } from '@devflow/kit/routing/router'
import { useUi } from '@devflow/kit/data/state'
import { Button, Dropdown, IconButton, WindowForm, openWindow } from '@devflow/ui'
import { Markdown } from '@devflow/ui/Markdown'

export const makeBranch = (task: Task, project: Project) => repoAct('branch.create', { projectId: project.id, taskId: task.id })
export const publish = (task: Task) => { openWindow(close => <PublishForm id={task.id} onClose={close} />, { id: `publish-${task.id}`, icon: <CircleDot size={16} /> }) }

/** What a task is linked to in its project's repo. */
export function TaskGitHub({ task }: { task: Task }) {
  const project = useRecord('project', task.projectId), snap = useSnapshot(project?.repo)
  if (!project?.repo) return null
  return (
    <>
      <dt><Link2 size={14} />GitHub</dt>
      <dd className="links">
        {task.links.map(l => <LinkPill key={`${l.kind}${l.ref}`} link={l} project={project} onRemove={() => act('task.unlink', { id: task.id, link: l })} />)}
        <LinkPicker task={task} project={project} items={[
          ...(snap?.pulls ?? []).map(p => ({ kind: 'pr' as const, ref: String(p.number), title: p.title, open: p.state === 'open' })),
          ...(snap?.issues ?? []).map(i => ({ kind: 'issue' as const, ref: String(i.number), title: i.title, open: i.state === 'open' })),
          ...(snap?.branches ?? []).filter(b => b.name !== snap?.defaultBranch).map(b => ({ kind: 'branch' as const, ref: b.name, title: b.name, open: true })),
        ]} />
      </dd>
    </>
  )
}

const LINK_ICON = { issue: CircleDot, pr: GitPullRequest, branch: GitBranch, commit: GitCommitHorizontal }
/** A pull request, issue or commit of the project's own repo opens in DevFlow; anything else on GitHub. */
function LinkPill({ link, project, onRemove }: { link: TaskLink; project?: Project | null; onRemove?: () => void }) {
  const Icon = LINK_ICON[link.kind]
  const here = !!project?.repo && link.kind !== 'branch' && link.repo.toLowerCase() === project.repo.toLowerCase()
  const route = useRoute()
  const open = (e: React.MouseEvent) => {
    if (!here || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    if (route.path[0] === 'projects' && route.path[1] === project!.id) setParam(link.kind, link.ref)
    else navigate(projectHref(project!, 'github'), { [link.kind]: link.ref })
  }
  return (
    <span className="link-pill">
      <a href={here ? href(projectHref(project!, 'github'), { [link.kind]: link.ref }) : linkUrl(link)} {...(here ? {} : { target: '_blank', rel: 'noreferrer' })} onClick={open}
        title={here ? `Open ${linkLabel(link)}` : `${link.repo} ${linkLabel(link)} on GitHub`}><Icon size={13} /><span>{linkLabel(link)}</span></a>
      {onRemove && <button type="button" aria-label={`Remove link to ${linkLabel(link)}`} onClick={onRemove}><X size={11} /></button>}
    </span>
  )
}

function LinkPicker({ task, project, items }: { task: Task; project: Project; items: { kind: TaskLink['kind']; ref: string; title: string; open: boolean }[] }) {
  const free = items.filter(i => !task.links.some(l => l.kind === i.kind && l.ref === i.ref && l.repo.toLowerCase() === project.repo!.toLowerCase()))
  const paste = async () => {
    const text = await navigator.clipboard.readText().catch(() => '')
    const u = parseGitHubUrl(text.trim())
    if (!u || u.kind === 'repo' || !u.ref) return useUi.getState().toast({ text: 'Copy a GitHub link first.', tone: 'error' })
    act('task.link', { id: task.id, link: { kind: u.kind, repo: u.repo, ref: u.ref } })
  }
  return (
    <>
      <Dropdown variant="ghost" size="s" className="link-add" label="Link something from GitHub" icon={task.links.length ? <Plus size={13} /> : undefined} placeholder={task.links.length ? 'Link' : 'Link a PR, issue or branch'} value={null} searchable searchPlaceholder="Issue, PR or branch…" emptyText="Nothing matches"
        options={free.slice(0, 120).map(i => ({ value: `${i.kind} ${i.ref}`, label: i.kind === 'branch' ? i.title : `#${i.ref} ${i.title}`, group: { pr: 'Pull requests', issue: 'Issues', branch: 'Branches', commit: 'Commits' }[i.kind], description: i.open ? undefined : 'Closed' }))}
        onChange={v => { if (!v) return; const at = v.indexOf(' '); act('task.link', { id: task.id, link: { kind: v.slice(0, at), repo: project.repo, ref: v.slice(at + 1) } }) }} />
      <IconButton small className="link-paste" label="Link the GitHub address you copied" onClick={paste}><ClipboardPaste size={13} /></IconButton>
    </>
  )
}

function PublishForm({ id, onClose }: { id: string; onClose: () => void }) {
  const task = useRecord('task', id)
  const project = useRecord('project', task?.projectId)
  const [busy, run] = useBusy()
  if (!task || !project) return null
  const list = task.acceptance.map(a => `- [${a.done ? 'x' : ' '}] ${a.text}`).join('\n')
  return (
    <WindowForm title="Open an issue from this task" name={`Issue: ${task.title}`} description={<>In <strong>{project.repo}</strong>. Notes aren’t sent.</>}
      onSubmit={e => { e.preventDefault(); run(async () => { if (await repoAct('task.publish', { projectId: project.id, taskId: task.id })) onClose() }) }}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Open issue</Button></>}>
      <div className="issue-preview"><h3>{task.title}</h3><Markdown source={[task.description, list && `### Done when\n\n${list}`, `_${taskKey(task, project)}_`].filter(Boolean).join('\n\n')} /></div>
    </WindowForm>
  )
}
