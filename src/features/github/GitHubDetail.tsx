import React, { useEffect, useState } from 'react'
import { ExternalLink, GitBranch, GitMerge, Plus, RotateCcw, TriangleAlert, X } from 'lucide-react'
import { github } from '../../core/github/client'
import { previewRepoAction } from '../../core/actions/repoActions'
import type { Issue, Pull } from '../../core/github/repo'
import type { Project } from '../../core/model/schemas'
import { act, repoAct, useBusy, useRecord, useSnapshot, useTasks } from '../../app/hooks'
import { ago, plural } from '../../app/format'
import { Avatar, Button, ButtonLink, Modal, ModalPresence, Pill, RadioGroup, WindowPanel, Skeleton } from '../../ui'
import { Markdown } from '../../ui/Markdown'
import '../tasks/detail.css'
import { TaskRow } from '../tasks/TaskRow'
import { issueTask } from '../projects/NewProject'
import { ChecksMark, IssueIcon, linkedTasks, PullIcon, REVIEW } from './rows'

interface Comment { id: number; author: string | null; body: string; at: string }

/** An issue or pull request, with its conversation and what you can do about it. */
export function GitHubDetail({ projectId, kind, number }: { projectId: string; kind: 'issue' | 'pr'; number: number }) {
  const project = useRecord('project', projectId)
  const snap = useSnapshot(project?.repo)
  const tasks = useTasks()
  const pull = kind === 'pr' ? snap?.pulls.find(p => p.number === number) : undefined
  const issue = kind === 'issue' ? snap?.issues.find(i => i.number === number) : undefined
  const item: Pull | Issue | undefined = pull ?? issue
  const [comments, setComments] = useState<Comment[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [merging, setMerging] = useState(false)
  const [busy, run] = useBusy()
  const load = async () => {
    const gh = await github()
    const list = (await gh.call<any[]>('GET', `/repos/${project!.repo}/issues/${number}/comments?per_page=100`)) ?? []
    setComments(list.map(c => ({ id: c.id, author: c.user?.login ?? null, body: c.body ?? '', at: c.created_at })))
  }
  useEffect(() => { if (project?.repo) load().catch(e => setError((e as Error).message)) }, [project?.repo, number])
  if (!project || !tasks) return null
  if (!item) return <WindowPanel label="GitHub details"><p className="muted">#{number} isn’t among the repo’s recent {kind === 'pr' ? 'pull requests' : 'issues'}. <a href={`https://github.com/${project.repo}/issues/${number}`} target="_blank" rel="noreferrer">Open it on GitHub</a></p></WindowPanel>
  const linked = linkedTasks(tasks.list, project, kind, number)
  const open = item.state === 'open'
  const base = { projectId: project.id, number }
  const makeTask = () => act('task.create', issue ? issueTask(project, issue) : { projectId: project.id, title: item.title, status: 'In Review', links: [{ kind: 'pr', repo: project.repo, ref: String(number) }] })

  return (
    <WindowPanel label={kind === 'pr' ? 'Pull request details' : 'Issue details'} name={`#${number} ${item.title}`} header={<span className="detail-crumb">{pull ? <PullIcon pull={pull} /> : <IssueIcon issue={issue!} />}<span className="key">#{number}</span><span className="faint">{item.author} · {ago(item.createdAt)}</span></span>}>
      <h2 className="detail-title">{item.title}</h2>
      {pull && <div className="pr-facts">
        <p className="mono"><GitBranch size={13} />{pull.head} → {pull.base}</p>
        <p className="muted">{plural(pull.files, 'file')}, <span className="add">+{pull.additions}</span> <span className="del">−{pull.deletions}</span></p>
        {open && <p><ChecksMark checks={pull.checks} />{pull.review && <Pill tone={REVIEW[pull.review].tone}>{REVIEW[pull.review].text}</Pill>}{pull.mergeable === false && <Pill tone="red">Has conflicts</Pill>}</p>}
      </div>}
      {issue && issue.labels.length > 0 && <p className="labels">{issue.labels.map(l => <span key={l.name} className="gh-label"><i style={{ background: `#${l.color}` }} />{l.name}</span>)}</p>}
      <div className="button-row">
        <ButtonLink size="s" href={item.url} target="_blank" rel="noreferrer" icon={<ExternalLink size={13} />}>GitHub</ButtonLink>
        {!linked.length && <Button small icon={<Plus size={13} />} onClick={makeTask}>Make a task</Button>}
        {open ? <Button small icon={<X size={13} />} disabled={busy} onClick={() => run(() => repoAct('issue.close', base))}>Close</Button> : item.state === 'closed' && <Button small icon={<RotateCcw size={13} />} disabled={busy} onClick={() => run(() => repoAct('issue.reopen', base))}>Reopen</Button>}
        {pull && open && !pull.draft && <Button small variant="primary" icon={<GitMerge size={13} />} onClick={() => setMerging(true)}>Merge…</Button>}
      </div>
      {linked.length > 0 && <section className="section"><div className="section-head"><h2>Tasks</h2></div><div className="rows">{linked.map(t => <TaskRow key={t.id} task={t} project={project} byId={tasks.byId} />)}</div></section>}
      {item.body ? <Markdown source={item.body} /> : <p className="faint">No description.</p>}
      <section className="section">
        <div className="section-head"><h2>Conversation {!!comments?.length && <span className="count">{comments.length}</span>}</h2></div>
        {error ? <p className="notice amber">{error}</p> : !comments ? <Skeleton rows={2} /> : comments.map(c => (
          <article key={c.id} className="gh-comment"><header><Avatar login={c.author} /><strong>{c.author}</strong><span className="faint">{ago(c.at)}</span></header><Markdown source={c.body} /></article>
        ))}
        <form className="note-composer" onSubmit={e => { e.preventDefault(); if (text.trim()) run(async () => { if (await repoAct('issue.comment', { ...base, body: text.trim() })) { setText(''); await load() } }) }}>
          <textarea value={text} onChange={e => setText(e.target.value)} rows={3} placeholder={`Comment on GitHub as yourself`} aria-label="Comment" />
          <footer><span className="page-spacer" /><Button small type="submit" variant="primary" loading={busy} disabled={!text.trim()}>Comment</Button></footer>
        </form>
      </section>
      <ModalPresence>{merging && pull && <MergeModal project={project} pull={pull} onClose={() => setMerging(false)} />}</ModalPresence>
    </WindowPanel>
  )
}

function MergeModal({ project, pull, onClose }: { project: Project; pull: Pull; onClose: () => void }) {
  const [method, setMethod] = useState<'squash' | 'merge' | 'rebase'>('squash')
  const [details, setDetails] = useState<{ label: string; text: string }[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, run] = useBusy()
  const input = { projectId: project.id, number: pull.number, method, sha: pull.headSha }
  useEffect(() => { previewRepoAction('pr.merge', input).then(p => setDetails(p.details), e => setError((e as Error).message)) }, [pull.headSha])
  return (
    <Modal open onClose={onClose} title={`Merge #${pull.number} into ${pull.base}?`} description={pull.title}
      onSubmit={e => { e.preventDefault(); run(async () => { if (await repoAct('pr.merge', input)) onClose() }) }}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" icon={<GitMerge size={14} />} loading={busy} disabled={!details}>Merge</Button></>}>
      <div className="form-grid">
        {error ? <p className="notice red"><TriangleAlert size={15} />{error}</p> : !details ? <Skeleton rows={2} /> : <dl className="facts">{details.filter(d => d.label !== 'How').map(d => <React.Fragment key={d.label}><dt>{d.label}</dt><dd>{d.text}</dd></React.Fragment>)}</dl>}
        <RadioGroup legend="How" value={method} onChange={setMethod} options={[{ value: 'squash', label: 'Squash into one commit' }, { value: 'merge', label: 'Merge commit' }, { value: 'rebase', label: 'Rebase' }]} />
      </div>
    </Modal>
  )
}
