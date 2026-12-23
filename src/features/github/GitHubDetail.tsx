import React, { useEffect, useState, type ReactNode } from 'react'
import { ArrowLeftRight, ArrowRightLeft, ChevronDown, CircleCheck, CircleDashed, CircleX, CircleSlash, CircleMinus, Copy, ExternalLink, GitBranch, GitCommitHorizontal, GitMerge, GitPullRequestDraft, ListEnd, Lock, LockOpen, MoreHorizontal, Pencil, Pin, PinOff, Plus, RefreshCw, RotateCcw, TriangleAlert, UserPlus, X } from 'lucide-react'
import { github } from '../../core/github/client'
import { previewRepoAction } from '../../core/actions/repoActions'
import type { Issue, Pull } from '../../core/github/repo'
import type { Project } from '../../core/model/schemas'
import { act, repoAct, useBusy, useRecord, useSnapshot, useTasks } from '../../app/hooks'
import { ago, plural } from '../../app/format'
import { Avatar, Button, ButtonLink, Ghost, IconButton, Menu, Pill, RadioGroup, Segmented, WindowForm, WindowPanel, openWindow } from '../../ui'
import { issueComments, issueExtra, pullCommits, readKey, type IssueComment } from '../../core/github/reads'
import type { RepoSnapshot } from '../../core/github/repo'
import { confirmAction, openForm } from '../../app/FormDialog'
import { setParam, setParams } from '../../app/router'
import { CommentItem, Reactions } from './Conversation'
import { IssueFacts } from './IssueFacts'
import { PullReview, Reviewers } from './Review'
import { useAuth } from '../../app/format'
import { editPull } from './forms'
import { COMMITS } from '../../app/samples'
import { COMMENTS } from './samples'
import { useRead } from './useRead'
import { Markdown } from '../../ui/Markdown'
import '../tasks/detail.css'
import { DetailShape } from '../tasks/DetailShape'
import { TaskRow } from '../tasks/TaskRow'
import { issueTask } from '../projects/NewProject'
import { ChecksMark, CommitLine, DiffCount, IssueIcon, linkedTasks, PullIcon, REVIEW } from './rows'

type Tab = 'conversation' | 'commits' | 'files'

/** An issue or pull request, with its conversation and what you can do about it. */
export function GitHubDetail({ projectId, kind, number }: { projectId: string; kind: 'issue' | 'pr'; number: number }) {
  const project = useRecord('project', projectId)
  const snap = useSnapshot(project?.repo)
  const tasks = useTasks()
  const pull = kind === 'pr' ? snap?.pulls.find(p => p.number === number) : undefined
  const issue = kind === 'issue' ? snap?.issues.find(i => i.number === number) : undefined
  const item: Pull | Issue | undefined = pull ?? issue
  const auth = useAuth()
  const thread = useRead(project?.repo ? readKey(project.repo, 'comments', number) : null, () => issueComments(project!.repo!, number))
  const extra = useRead(project?.repo ? readKey(project.repo, 'issue-extra', number) : null, () => issueExtra(project!.repo!, number))
  const comments: IssueComment[] | null = thread.data ?? null
  const error = thread.error ?? null
  const [text, setText] = useState('')
  const [tab, setTab] = useState<Tab>('conversation')
  const [busy, run] = useBusy()
  const load = async () => thread.reload()
  if (project === undefined || !tasks) return <DetailShape label="GitHub details" />
  if (!project) return null
  if (!item) return <WindowPanel label="GitHub details"><p className="muted">#{number} isn’t among the repo’s recent {kind === 'pr' ? 'pull requests' : 'issues'}. <a href={`https://github.com/${project.repo}/issues/${number}`} target="_blank" rel="noreferrer">Open it on GitHub</a></p></WindowPanel>
  const linked = linkedTasks(tasks.list, project, kind, number)
  const open = item.state === 'open'
  const base = { projectId: project.id, number }
  const makeTask = () => act('task.create', issue ? issueTask(project, issue) : { projectId: project.id, title: item.title, status: 'In Review', links: [{ kind: 'pr', repo: project.repo, ref: String(number) }] })

  return (
    <WindowPanel width={kind === 'pr' ? 880 : undefined} label={kind === 'pr' ? 'Pull request details' : 'Issue details'} name={`#${number} ${item.title}`} header={<span className="detail-crumb">{pull ? <PullIcon pull={pull} /> : <IssueIcon issue={issue!} />}<span className="key">#{number}</span><span className="faint">{item.author} · {ago(item.createdAt)}</span></span>}>
      <h2 className="detail-title">{item.title}</h2>
      {pull && <p className="pr-status">
        <Pill tone={PR_STATE[pullState(pull)].tone}>{PR_STATE[pullState(pull)].text}</Pill>
        <span><strong>{pull.author ?? 'Someone'}</strong> {pull.state === 'merged' ? 'merged' : 'wants to merge'} <code>{pull.head}</code> into <code>{pull.base}</code></span>
        <span className="pr-size">{plural(pull.files, 'file')} <span className="add">+{pull.additions.toLocaleString('en-US')}</span> <span className="del">−{pull.deletions.toLocaleString('en-US')}</span></span>
      </p>}
      {issue && extra.data?.locked && <p className="notice"><Lock size={14} />The conversation is locked: only people with push access can comment.</p>}
      <div className="button-row">
        <ButtonLink size="s" href={item.url} target="_blank" rel="noreferrer" icon={<ExternalLink size={13} />}>GitHub</ButtonLink>
        {issue && !linked.length && <Button small icon={<Plus size={13} />} onClick={makeTask}>Make a task</Button>}
        {issue && (open ? <CloseButton base={base} /> : <Button small icon={<RotateCcw size={13} />} disabled={busy} onClick={() => run(() => repoAct('issue.reopen', base))}>Reopen</Button>)}
        {pull && snap && <PullMenu project={project} snap={snap} pull={pull} locked={!!extra.data?.locked} onLocked={extra.reload} linked={linked.length > 0} onMakeTask={makeTask} />}
        {issue && snap?.canPush && <IssueMenu project={project} issue={issue} locked={!!extra.data?.locked} onChanged={extra.reload} />}
      </div>
      {pull && open && snap && <MergeBox project={project} snap={snap} pull={pull} onMerge={() => mergePull(project, pull)} />}
      {pull && <Reviewers repo={project.repo!} pull={pull} />}
      {pull && <Segmented<Tab> size="s" label="Show" value={tab} onChange={setTab} options={[
        { value: 'conversation', label: <>Conversation{!!comments?.length && <span className="tab-count">{comments.length}</span>}</> },
        { value: 'commits', label: 'Commits' },
        { value: 'files', label: <>Files changed<span className="tab-count">{pull.files}</span></> },
      ]} />}
      {pull && tab === 'commits' && <PullCommits repo={project.repo!} pull={pull} />}
      {pull && tab === 'files' && <PullReview project={project} snap={snap!} pull={pull} />}
      {(!pull || tab === 'conversation') && <>
      {linked.length > 0 && <section className="section"><div className="section-head"><h2>Tasks</h2></div><div className="rows">{linked.map(t => <TaskRow key={t.id} task={t} project={project} byId={tasks.byId} />)}</div></section>}
      <IssueFacts project={project} item={item} kind={kind} canPush={!!snap?.canPush} />
      {item.body ? <Markdown source={item.body} /> : <p className="faint">No description.</p>}
      {(extra.data || !extra.error) && <Ghost on={!extra.data} quiet><Reactions counts={extra.data?.reactions ?? {}} onReact={r => run(async () => { if (await repoAct('issue.react', { ...base, content: r })) extra.reload() })} /></Ghost>}
      <section className="section">
        <div className="section-head"><h2>Conversation {!!comments?.length && <span className="count">{comments.length}</span>}</h2></div>
        {error ? <p className="notice amber">{error}</p> : <Ghost on={!comments}>{(comments ?? Array.from({ length: Math.min(item.comments ?? COMMENTS.length, 20) }, (_, id) => ({ ...COMMENTS[id % COMMENTS.length], id }))).map(c => (
          <CommentItem key={c.id} comment={c} mine={!!auth && c.author === auth.login} projectId={project.id} number={number} onChanged={thread.reload} />
        ))}</Ghost>}
        <form className="note-composer" onSubmit={e => { e.preventDefault(); if (text.trim()) run(async () => { if (await repoAct('issue.comment', { ...base, body: text.trim() })) { setText(''); await load() } }) }}>
          <textarea value={text} onChange={e => setText(e.target.value)} rows={3} placeholder={`Comment on GitHub as yourself`} aria-label="Comment" />
          <footer><span className="page-spacer" /><Button small type="submit" variant="primary" loading={busy} disabled={!text.trim()}>Comment</Button></footer>
        </form>
      </section>
      </>}
    </WindowPanel>
  )
}

/** Asks how to merge it, showing what it changes, and merges it. */
export const mergePull = (project: Project, pull: Pull, onMerged?: () => void) => {
  openWindow(close => <MergeForm project={project} opened={pull} onClose={close} onMerged={onMerged} />, { id: `merge-${project.repo}-${pull.number}`, icon: <GitMerge size={16} /> })
}
function MergeForm({ project, opened, onClose, onMerged }: { project: Project; opened: Pull; onClose: () => void; onMerged?: () => void }) {
  // As it is now: there can be new commits while this is open.
  const pull = useSnapshot(project.repo)?.pulls.find(p => p.number === opened.number) ?? opened
  const [method, setMethod] = useState<'squash' | 'merge' | 'rebase'>('squash')
  const [state, setState] = useState<'checking' | 'ready' | 'conflicts'>('checking')
  const [error, setError] = useState<string | null>(null)
  const [busy, run] = useBusy()
  const input = { projectId: project.id, number: pull.number, method, sha: pull.headSha }
  // Asks GitHub again: what is on this page can be a few minutes old.
  useEffect(() => {
    let gone = false
    setState('checking'); setError(null)
    previewRepoAction('pr.merge', input).then(p => { if (!gone) setState(p.details.some(d => d.label === 'Conflicts') ? 'conflicts' : 'ready') }, e => { if (!gone) setError((e as Error).message) })
    return () => { gone = true }
  }, [pull.headSha])
  const conflicts = state === 'conflicts' || pull.mergeable === false
  const warn = pull.checks === 'failing' ? 'Its checks fail.' : pull.checks === 'running' ? 'Its checks are still running.' : pull.review === 'changes' ? 'A reviewer asked for changes.' : null
  return (
    <WindowForm title={`Merge #${pull.number} into ${pull.base}?`}
      onSubmit={e => { e.preventDefault(); run(async () => { if (await repoAct('pr.merge', input)) { onClose(); onMerged?.() } }) }}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" icon={<GitMerge size={14} />} loading={busy} disabled={state !== 'ready' || conflicts || !!error}>Merge</Button></>}>
      <div className="form-grid">
        <div className="merge-sum">
          <div className="merge-sum-what"><strong>{pull.title}</strong><span><GitBranch size={13} aria-hidden="true" /><span className="mono">{pull.head}</span></span></div>
          <div className="merge-sum-size">
            <span>{plural(pull.files, 'file')}</span><DiffCount additions={pull.additions} deletions={pull.deletions} />
            <ChecksMark checks={pull.checks} />
            <span className="mono merge-sum-sha" title="The last commit in it">{pull.headSha.slice(0, 7)}</span>
          </div>
        </div>
        {error ? <p className="notice red"><TriangleAlert size={15} />{error}</p>
          : conflicts ? <p className="notice red"><TriangleAlert size={15} /><span>It conflicts with {pull.base}. <a href={`${pull.url}/conflicts`} target="_blank" rel="noreferrer">Resolve on GitHub</a></span></p>
            : warn && <p className="notice amber"><TriangleAlert size={15} />{warn}</p>}
        <RadioGroup legend="How to merge" variant="cards" columns={1} value={method} onChange={setMethod} options={[
          { value: 'squash', label: 'Squash into one commit', description: `${pull.base} gets a single commit with all the changes.`, icon: <GitCommitHorizontal size={16} /> },
          { value: 'merge', label: 'Merge commit', description: 'Keeps every commit, and adds one that joins them.', icon: <GitMerge size={16} /> },
          { value: 'rebase', label: 'Rebase', description: `Puts every commit on top of ${pull.base}, in a straight line.`, icon: <ListEnd size={16} /> },
        ]} />
      </div>
    </WindowForm>
  )
}

/** The less frequent things to do with a pull request. */
function PullMenu({ project, snap, pull, locked, onLocked, linked, onMakeTask }: { project: Project; snap: RepoSnapshot; pull: Pull; locked: boolean; onLocked: () => void; linked: boolean; onMakeTask: () => void }) {
  const base = { projectId: project.id, number: pull.number }
  const open = pull.state === 'open'
  type Pick = 'edit' | 'draft' | 'update' | 'reviewers' | 'compare' | 'branch' | 'lock' | 'task' | 'close' | 'reopen'
  const pick = (v: Pick) => {
    if (v === 'lock') return void lockForm(project.id, pull.number, locked, onLocked)
    if (v === 'task') return onMakeTask()
    if (v === 'close') return confirmAction(`Close #${pull.number} without merging?`, 'It can be reopened later.', 'Close pull request', () => repoAct('issue.close', base))
    if (v === 'reopen') return void repoAct('issue.reopen', base)
    if (v === 'edit') editPull(project, snap, pull)
    else if (v === 'draft') void repoAct('pr.draft', { ...base, draft: !pull.draft })
    else if (v === 'update') void repoAct('pr.update', { ...base, sha: pull.headSha })
    else if (v === 'reviewers') void reviewersForm(project, snap, pull)
    else if (v === 'compare') setParam('compare', `${pull.base}...${pull.head}`)
    else setParam('show', 'code')
  }
  return <Menu<Pick> label={`More for #${pull.number}`} placement="bottom-end" onPick={pick} items={[
    ...(!linked ? [{ value: 'task' as const, label: 'Make a task', icon: <Plus size={14} /> }] : []),
    { value: 'compare', label: 'Compare the branches', icon: <ArrowLeftRight size={14} /> },
    ...(snap.canPush ? [
      { value: 'edit' as const, label: 'Edit title, text or base…', icon: <Pencil size={14} /> },
      ...(open ? [
        { value: 'reviewers' as const, label: 'Ask for reviews…', icon: <UserPlus size={14} /> },
        { value: 'draft' as const, label: pull.draft ? 'Ready for review' : 'Turn into a draft', icon: <GitPullRequestDraft size={14} /> },
      ] : []),
      'divider' as const,
      { value: 'lock' as const, label: locked ? 'Unlock the conversation' : 'Lock the conversation…', icon: locked ? <LockOpen size={14} /> : <Lock size={14} /> },
      ...(open ? [{ value: 'close' as const, label: 'Close without merging…', icon: <X size={14} />, danger: true }]
        : pull.state === 'closed' ? [{ value: 'reopen' as const, label: 'Reopen', icon: <RotateCcw size={14} /> }] : []),
    ] : []),
  ]} trigger={p => <IconButton small label={`More for #${pull.number}`} {...p}><MoreHorizontal size={16} /></IconButton>} />
}

/** Who may review: the repo's collaborators (when the sign-in may see them), and whoever is asked already. */
async function reviewersForm(project: Project, snap: RepoSnapshot, pull: Pull) {
  const gh = await github()
  const people: string[] = ((await gh.call<any[]>('GET', `/repos/${project.repo}/collaborators?per_page=100`).catch(() => null)) ?? []).map(c => c.login)
  const logins = [...new Set([...people, ...pull.reviewers])].filter(l => l !== pull.author)
  openForm({
    title: `Reviews on #${pull.number}`, description: 'Everyone chosen is asked to review; anyone taken off isn’t any more.', submitLabel: 'Save', icon: <UserPlus size={16} />,
    fields: logins.length
      ? [{ key: 'who', label: 'Reviewers', type: 'multiselect', initial: pull.reviewers.join(','), options: logins.map(l => ({ value: l, label: l, icon: <Avatar login={l} /> })) }]
      : [{ key: 'who', label: 'Reviewers', initial: pull.reviewers.join(', '), hint: 'GitHub logins, separated by commas.' }],
    onSubmit: async v => {
      const now = v.who.split(',').map(x => x.trim()).filter(Boolean)
      const add = now.filter(l => !pull.reviewers.includes(l)), remove = pull.reviewers.filter(l => !now.includes(l))
      if (!add.length && !remove.length) return
      if (!(await repoAct('pr.reviewers', { projectId: project.id, number: pull.number, add, remove }))) return 'GitHub didn’t accept it.'
    },
  })
}

function PullCommits({ repo, pull }: { repo: string; pull: Pull }) {
  const c = useRead(readKey(repo, 'pull-commits', pull.number, pull.headSha), () => pullCommits(repo, pull.number), COMMITS.slice(0, 3))
  if (c.error) return <p className="notice amber">{c.error}</p>
  if (!c.data) return <Ghost><PullCommits repo={repo} pull={pull} /></Ghost>
  return (
    <Ghost on={false}><div className="rows">{c.data.map(x => <CommitLine key={x.sha} commit={x} />)}</div></Ghost>
  )
}

/** Close an issue as done, not planned or a duplicate. */
function CloseButton({ base }: { base: { projectId: string; number: number } }) {
  const [busy, run] = useBusy()
  const close = (reason: 'completed' | 'not_planned' | 'duplicate') => run(() => repoAct('issue.close', { ...base, reason }))
  return (
    <span className="split-button">
      <Button small icon={<CircleCheck size={13} />} disabled={busy} onClick={() => close('completed')}>Close as done</Button>
      <Menu<'not_planned' | 'duplicate'> label="Other ways to close" placement="bottom-end" onPick={close} items={[
        { value: 'not_planned', label: 'Close as not planned', icon: <CircleSlash size={14} />, hint: 'Won’t fix, can’t repeat, stale' },
        { value: 'duplicate', label: 'Close as a duplicate', icon: <Copy size={14} />, hint: 'Another issue covers it' },
      ]} trigger={p => <IconButton small label="Other ways to close" disabled={busy} {...p}><ChevronDown size={14} /></IconButton>} />
    </span>
  )
}

function lockForm(projectId: string, number: number, locked: boolean, onDone: () => void) {
  if (locked) return void repoAct('issue.lock', { projectId, number, locked: false }).then(ok => ok && onDone())
  openForm({
    title: `Lock the conversation on #${number}?`, description: 'Only people with push access can comment until it is unlocked.', submitLabel: 'Lock', icon: <Lock size={16} />,
    fields: [{ key: 'reason', label: 'Reason', type: 'select', initial: '', options: [{ value: 'off-topic', label: 'Off-topic' }, { value: 'too heated', label: 'Too heated' }, { value: 'resolved', label: 'Resolved' }, { value: 'spam', label: 'Spam' }] }],
    onSubmit: async v => { if (!(await repoAct('issue.lock', { projectId, number, locked: true, ...(v.reason ? { reason: v.reason } : {}) }))) return 'GitHub didn’t accept it.'; onDone() },
  })
}

/** The less frequent things to do with an issue. */
function IssueMenu({ project, issue, locked, onChanged }: { project: Project; issue: Issue; locked: boolean; onChanged: () => void }) {
  const base = { projectId: project.id, number: issue.number }
  type Pick = 'edit' | 'pin' | 'unpin' | 'lock' | 'transfer'
  const pick = (v: Pick) => {
    if (v === 'edit') openForm({
      title: `Edit #${issue.number}`, submitLabel: 'Save', icon: <Pencil size={16} />,
      fields: [{ key: 'title', label: 'Title', initial: issue.title, required: true }, { key: 'body', label: 'Text', type: 'textarea', initial: issue.body ?? '' }],
      onSubmit: async x => { if (!(await repoAct('issue.edit', { ...base, ...(x.title !== issue.title ? { title: x.title } : {}), ...(x.body !== (issue.body ?? '') ? { body: x.body } : {}) }))) return 'GitHub didn’t accept it.' },
    })
    else if (v === 'pin' || v === 'unpin') void repoAct('issue.pin', { ...base, pinned: v === 'pin' })
    else if (v === 'lock') lockForm(project.id, issue.number, locked, onChanged)
    else openForm({
      title: `Move #${issue.number} to another repo`, description: `A repo of ${project.repo!.split('/')[0]}. Labels and the milestone stay behind when the other repo doesn’t have them.`, submitLabel: 'Move', icon: <ArrowRightLeft size={16} />,
      fields: [{ key: 'to', label: 'Repo', required: true, placeholder: `${project.repo!.split('/')[0]}/other` }],
      onSubmit: async x => { if (!(await repoAct('issue.transfer', { ...base, to: x.to.trim() }))) return 'GitHub didn’t accept it.'; setParam('issue', null) },
    })
  }
  return <Menu<Pick> label={`More for #${issue.number}`} placement="bottom-end" onPick={pick} items={[
    { value: 'edit', label: 'Edit title or text…', icon: <Pencil size={14} /> },
    { value: 'pin', label: 'Pin to the repo’s issues', icon: <Pin size={14} /> },
    { value: 'unpin', label: 'Unpin', icon: <PinOff size={14} /> },
    { value: 'lock', label: locked ? 'Unlock the conversation' : 'Lock the conversation…', icon: locked ? <LockOpen size={14} /> : <Lock size={14} /> },
    'divider',
    { value: 'transfer', label: 'Move to another repo…', icon: <ArrowRightLeft size={14} />, danger: true },
  ]} trigger={p => <IconButton small label={`More for #${issue.number}`} {...p}><MoreHorizontal size={16} /></IconButton>} />
}

type PullState = 'open' | 'draft' | 'merged' | 'closed'
const pullState = (p: Pull): PullState => (p.state === 'open' ? (p.draft ? 'draft' : 'open') : p.state === 'merged' ? 'merged' : 'closed')
const PR_STATE: Record<PullState, { text: string; tone: 'green' | 'violet' | 'red' | undefined }> = {
  open: { text: 'Open', tone: 'green' }, draft: { text: 'Draft', tone: undefined }, merged: { text: 'Merged', tone: 'violet' }, closed: { text: 'Closed', tone: 'red' },
}

/**
 * Whether it can be merged, as a short list: review, checks, conflicts, how far behind its base. Each line that
 * blocks says how to fix it, and the merge button is at the end.
 */
function MergeBox({ project, snap, pull, onMerge }: { project: Project; snap: RepoSnapshot; pull: Pull; onMerge: () => void }) {
  const [busy, run] = useBusy()
  const base = { projectId: project.id, number: pull.number }
  const behind = snap.details?.branches[pull.head]?.behind ?? null
  // ok: true passes, false blocks, null is still coming, 'none' is nothing to wait for (no checks, no review asked for).
  type Ok = boolean | null | 'none'
  type Line = { ok: Ok; text: string; action?: ReactNode }
  const ask = snap.canPush && <Button small variant="ghost" icon={<UserPlus size={13} />} onClick={() => void reviewersForm(project, snap, pull)}>Ask</Button>
  const lines: Line[] = [
    pull.review === 'approved' ? { ok: true, text: 'Approved' }
      : pull.review === 'changes' ? { ok: false, text: 'Changes were asked for' }
        : pull.reviewers.length ? { ok: null, text: `Waiting for ${pull.reviewers.join(', ')}` }
          : pull.review === 'required' ? { ok: null, text: 'Needs a review', action: ask } : { ok: 'none', text: 'No review', action: ask },
    pull.checks === 'passing' ? { ok: true, text: 'Checks pass' }
      : pull.checks === 'failing' ? { ok: false, text: 'Checks fail', action: <Button small variant="ghost" onClick={() => setParams({ show: 'actions', ref: pull.head, pr: null })}>See runs</Button> }
        : pull.checks ? { ok: null, text: 'Checks are running' } : { ok: 'none', text: 'No checks' },
    pull.mergeable === false ? { ok: false, text: `Conflicts with ${pull.base}`, action: <ButtonLink size="s" variant="ghost" href={`${pull.url}/conflicts`} target="_blank" rel="noreferrer">Resolve on GitHub</ButtonLink> }
      : { ok: pull.mergeable === null ? null : true, text: pull.mergeable === null ? 'Checking for conflicts…' : 'No conflicts' },
    ...(behind ? [{ ok: 'none', text: `${plural(behind, 'commit')} behind ${pull.base}`, action: snap.canPush && <Button small variant="ghost" icon={<RefreshCw size={13} />} disabled={busy} onClick={() => run(() => repoAct('pr.update', { ...base, sha: pull.headSha }))}>Update branch</Button> } as Line] : []),
  ]
  const auto = useRead(pull.draft ? null : readKey(snap.repo, 'automerge', pull.number, pull.headSha), async () => !!(await (await github()).call('GET', `/repos/${snap.repo}/pulls/${pull.number}`))?.auto_merge)
  const setAuto = (on: boolean) => run(async () => { if (await repoAct('pr.automerge', { ...base, on })) auto.reload() })
  const blocked = pull.draft || pull.mergeable === false
  const failing = lines.some(l => l.ok === false), waiting = lines.some(l => l.ok === null)
  // One sentence for the whole box, so nobody has to add the lines up.
  const verdict: { tone: 'ready' | 'wait' | 'stop' | 'none'; title: string; note: string } =
    pull.draft ? { tone: 'none', title: 'Draft', note: 'A draft can’t be merged until it is ready for review.' }
      : auto.data ? { tone: 'wait', title: 'Merges when ready', note: 'GitHub merges it once the needed reviews and checks pass.' }
        : pull.mergeable === false ? { tone: 'stop', title: 'Can’t be merged', note: `It conflicts with ${pull.base}.` }
          : failing ? { tone: 'stop', title: 'Not ready', note: 'Merging now goes around what isn’t ready, if the repo allows it.' }
            : waiting ? { tone: 'wait', title: 'Waiting', note: 'It can be merged as soon as the rest is in.' }
              : { tone: 'ready', title: 'Ready to merge', note: lines.some(l => l.ok === true) ? 'Nothing stands in the way.' : 'No reviews or checks are needed.' }
  return (
    <section className="merge-box" aria-label="Merging">
      <header data-tone={verdict.tone}>
        <span className="merge-mark" aria-hidden="true">{pull.draft ? <GitPullRequestDraft size={16} /> : <GitMerge size={16} />}</span>
        <span className="merge-verdict"><strong>{verdict.title}</strong><span>{verdict.note}</span></span>
      </header>
      <ul>{lines.map(l => (
        <li key={l.text} data-ok={l.ok === null ? 'wait' : String(l.ok)}>
          {l.ok === true ? <CircleCheck size={15} /> : l.ok === false ? <CircleX size={15} /> : l.ok === 'none' ? <CircleMinus size={15} /> : <CircleDashed size={15} />}
          <span>{l.text}</span>{l.action}
        </li>))}</ul>
      {snap.canPush && <footer>
        {pull.draft
          ? <Button small variant="primary" icon={<GitPullRequestDraft size={13} />} disabled={busy} onClick={() => run(() => repoAct('pr.draft', { ...base, draft: false }))}>Ready for review</Button>
          : <>
            {auto.data ? <Button small disabled={busy} onClick={() => setAuto(false)}>Don’t merge by itself</Button>
              : (waiting || failing) && !blocked && auto.data === false && <Button small disabled={busy} onClick={() => confirmAction(`Merge #${pull.number} once it is ready?`, `GitHub squashes it into ${pull.base} by itself as soon as the needed reviews and checks pass.`, 'Merge when ready', () => setAuto(true))}>Merge when ready…</Button>}
            <Button small variant={verdict.tone === 'ready' ? 'primary' : undefined} icon={<GitMerge size={13} />} disabled={blocked} onClick={onMerge}>{verdict.tone === 'ready' ? 'Merge…' : 'Merge anyway…'}</Button>
          </>}
      </footer>}
    </section>
  )
}
