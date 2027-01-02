import { CircleDot, GitBranch, GitPullRequest } from 'lucide-react'
import type { Pull, RepoSnapshot } from '@devflow/core/github/repo'
import type { Project } from '@devflow/core/model/schemas'
import { repoAct } from '@devflow/kit/data/hooks'
import { openForm } from '@devflow/kit/forms/FormDialog'
import { labels, milestones, people } from '@devflow/core/github/reads'
import { Avatar } from '@devflow/ui'

const branchOptions = (snap: RepoSnapshot) => snap.branches.map(b => ({ value: b.name, label: b.name, icon: <GitBranch size={14} />, description: b.name === snap.defaultBranch ? 'Default branch' : undefined }))

/** Change a pull request's title, text or base. */
export const editPull = (project: Project, snap: RepoSnapshot, pull: Pull) => openForm({
  title: `Edit #${pull.number}`, submitLabel: 'Save', icon: <GitPullRequest size={16} />,
  fields: [
    { key: 'title', label: 'Title', required: true, initial: pull.title },
    { key: 'body', label: 'Description', type: 'textarea', initial: pull.body },
    { key: 'base', label: 'Into', type: 'select', required: true, initial: pull.base, options: branchOptions(snap) },
  ],
  onSubmit: async v => {
    const changes = { ...(v.title !== pull.title ? { title: v.title } : {}), ...(v.body !== pull.body.trim() ? { body: v.body } : {}), ...(v.base !== pull.base ? { base: v.base } : {}) }
    if (!Object.keys(changes).length) return
    if (!(await repoAct('pr.edit', { projectId: project.id, number: pull.number, ...changes }))) return 'GitHub didn’t accept it.'
  },
})

/** A new issue, with its labels, assignees and milestone when the repo has them. */
export async function newIssue(project: Project, snap: RepoSnapshot) {
  const repo = project.repo!
  const [ls, ms, ps] = await Promise.all([labels(repo).catch(() => []), milestones(repo).catch(() => []), snap.canPush ? people(repo).catch(() => []) : Promise.resolve([])])
  openForm({
    title: 'New issue', description: `Opens on ${repo} right away.`, submitLabel: 'Open issue', icon: <CircleDot size={16} />,
    fields: [
      { key: 'title', label: 'Title', required: true },
      { key: 'body', label: 'Description', type: 'textarea', placeholder: 'Markdown works' },
      ...(ls.length ? [{ key: 'labels', label: 'Labels', type: 'multiselect' as const, options: ls.map(l => ({ value: l.name, label: l.name, description: l.description || undefined, icon: <i className="gh-label-dot" style={{ background: `#${l.color}` }} /> })) }] : []),
      ...(ps.length ? [{ key: 'assignees', label: 'Assignees', type: 'multiselect' as const, half: true, options: ps.map(l => ({ value: l, label: l, icon: <Avatar login={l} /> })) }] : []),
      ...(ms.some(m => m.state === 'open') ? [{ key: 'milestone', label: 'Milestone', type: 'select' as const, half: true, options: ms.filter(m => m.state === 'open').map(m => ({ value: String(m.number), label: m.title, description: m.due ? `Due ${m.due.slice(0, 10)}` : undefined })) }] : []),
    ],
    onSubmit: async v => {
      const list = (x?: string) => (x ? x.split(',').filter(Boolean) : [])
      if (!(await repoAct('issue.open', { projectId: project.id, title: v.title, body: v.body ?? '', labels: list(v.labels), assignees: list(v.assignees), ...(v.milestone ? { milestone: Number(v.milestone) } : {}) }))) return 'GitHub didn’t accept it.'
    },
  })
}
