import { CircleDot, GitPullRequest, Milestone as MilestoneIcon, Pencil, Tag, Users, ListTree } from 'lucide-react'
import type { Issue, Pull } from '@devflow/core/github/repo'
import type { Project } from '@devflow/core/model/schemas'
import { issueExtra, issueLinks, labels as readLabels, milestones as readMilestones, people as readPeople, readKey } from '@devflow/core/github/reads'
import { repoAct } from '@devflow/kit/data/hooks'
import { openForm } from '@devflow/kit/forms/FormDialog'
import { setParam } from '@devflow/kit/routing/router'
import { Avatar, IconButton } from '@devflow/ui'
import { useRead } from './useRead'

const dot = (color: string) => <i className="gh-label-dot" style={{ background: `#${color}` }} />

/** The labels, assignees, milestone and links of an issue or pull request; each one changed in place. */
export function IssueFacts({ project, item, kind, canPush }: { project: Project; item: Issue | Pull; kind: 'issue' | 'pr'; canPush: boolean }) {
  const repo = project.repo!
  const number = item.number
  const extra = useRead(readKey(repo, 'issue-extra', number), () => issueExtra(repo, number))
  const links = useRead(readKey(repo, 'issue-links', number), () => issueLinks(repo, number))
  const labels = 'labels' in item ? item.labels ?? [] : []
  const assignees = 'assignees' in item ? (item as Issue).assignees : []
  const base = { projectId: project.id, number }

  const editLabels = async () => {
    const all = await readLabels(repo).catch(() => [])
    openForm({
      title: `Labels on #${number}`, submitLabel: 'Save', icon: <Tag size={16} />,
      fields: [{ key: 'labels', label: 'Labels', type: 'multiselect', initial: labels.map(l => l.name).join(','), options: all.map(l => ({ value: l.name, label: l.name, description: l.description || undefined, icon: dot(l.color) })) }],
      onSubmit: async v => { if (!(await repoAct('issue.edit', { ...base, labels: v.labels ? v.labels.split(',') : [] }))) return 'GitHub didn’t accept it.' },
    })
  }
  const editAssignees = async () => {
    const all = [...new Set([...(await readPeople(repo).catch(() => [])), ...assignees])]
    openForm({
      title: `Assignees on #${number}`, description: 'Up to ten people.', submitLabel: 'Save', icon: <Users size={16} />,
      fields: all.length
        ? [{ key: 'who', label: 'Assignees', type: 'multiselect', initial: assignees.join(','), options: all.map(l => ({ value: l, label: l, icon: <Avatar login={l} /> })) }]
        : [{ key: 'who', label: 'Assignees', initial: assignees.join(', '), hint: 'GitHub logins, separated by commas.' }],
      onSubmit: async v => { if (!(await repoAct('issue.edit', { ...base, assignees: v.who.split(',').map(x => x.trim()).filter(Boolean) }))) return 'GitHub didn’t accept it.' },
    })
  }
  const editMilestone = async () => {
    const all = (await readMilestones(repo).catch(() => [])).filter(m => m.state === 'open' || m.number === extra.data?.milestone?.number)
    openForm({
      title: `Milestone of #${number}`, submitLabel: 'Save', icon: <MilestoneIcon size={16} />,
      fields: [{ key: 'm', label: 'Milestone', type: 'select', initial: extra.data?.milestone ? String(extra.data.milestone.number) : '', options: all.map(m => ({ value: String(m.number), label: m.title, description: m.due ? `Due ${m.due.slice(0, 10)}` : undefined })) }],
      onSubmit: async v => { if (!(await repoAct('issue.edit', { ...base, milestone: v.m ? Number(v.m) : null }))) return 'GitHub didn’t accept it.'; extra.reload() },
    })
  }
  const editSub = () => openForm({
    title: `Sub-issues of #${number}`, description: 'Issue numbers, separated by commas.', submitLabel: 'Save', icon: <ListTree size={16} />,
    fields: [{ key: 'subs', label: 'Sub-issues', initial: (links.data?.subIssues ?? []).map(s => s.number).join(', ') }],
    onSubmit: async v => {
      const now = v.subs.split(/[\s,#]+/).map(Number).filter(n => n > 0)
      const had = (links.data?.subIssues ?? []).map(s => s.number)
      const add = now.filter(n => !had.includes(n)), remove = had.filter(n => !now.includes(n))
      if (!add.length && !remove.length) return
      if (!(await repoAct('issue.sub', { ...base, add, remove }))) return 'GitHub didn’t accept it.'
      links.reload()
    },
  })

  const edit = (label: string, run: () => void) => canPush && <IconButton small label={`Change ${label.toLowerCase()}`} onClick={run}><Pencil size={13} /></IconButton>
  return (
    <dl className="gh-facts">
      <dt>Labels{edit('Labels', editLabels)}</dt>
      <dd>{labels.length ? <span className="labels">{labels.map(l => <span key={l.name} className="gh-label">{dot(l.color)}{l.name}</span>)}</span> : <span className="faint">None</span>}</dd>
      {kind === 'issue' && <><dt>Assignees{edit('Assignees', editAssignees)}</dt>
        <dd>{assignees.length ? assignees.map(a => <span key={a} className="gh-person"><Avatar login={a} />{a}</span>) : <span className="faint">Nobody</span>}</dd></>}
      <dt>Milestone{edit('Milestone', editMilestone)}</dt>
      <dd>{extra.data?.milestone ? extra.data.milestone.title : <span className="faint">{extra.data ? 'None' : '…'}</span>}</dd>
      {kind === 'issue' && <>
        <dt>Sub-issues{edit('Sub-issues', editSub)}</dt>
        <dd>{links.data?.subIssues.length ? <ul className="gh-links">{links.data.subIssues.map(s => <li key={s.number}><button type="button" className="link" onClick={() => setParam('issue', String(s.number))}><CircleDot size={13} className={s.state === 'open' ? 'gh-open' : 'gh-done'} />#{s.number} {s.title}</button></li>)}</ul> : <span className="faint">None</span>}
          {links.data?.parent && <p className="faint">Part of <button type="button" className="link" onClick={() => setParam('issue', String(links.data!.parent!.number))}>#{links.data.parent.number} {links.data.parent.title}</button></p>}</dd>
      </>}
      {!!links.data?.links.length && <><dt>Linked</dt>
        <dd><ul className="gh-links">{links.data.links.map(l => {
          const here = l.repo.toLowerCase() === repo.toLowerCase()
          const label = <>{l.kind === 'pr' ? <GitPullRequest size={13} /> : <CircleDot size={13} />}{here ? '' : `${l.repo}`}#{l.number} {l.title}{l.closes && <span className="faint"> · closes this</span>}</>
          return <li key={`${l.repo}#${l.number}`}>{here ? <button type="button" className="link" onClick={() => setParam(l.kind, String(l.number))}>{label}</button> : <a href={l.url} target="_blank" rel="noreferrer">{label}</a>}</li>
        })}</ul></dd></>}
    </dl>
  )
}
