import React, { useMemo, useState } from 'react'
import { CircleCheck, GitPullRequest, ListTodo, TriangleAlert } from 'lucide-react'
import { compare, labels, people, readKey, type Compare } from '@devflow/core/github/reads'
import type { Commit, RepoSnapshot } from '@devflow/core/github/repo'
import { taskKey } from '@devflow/core/model/plan'
import type { Project } from '@devflow/core/model/schemas'
import { plural, useAuth } from '@devflow/kit/data/format'
import { repoAct, useSnapshot, useTasks } from '@devflow/kit/data/hooks'
import { setParam } from '@devflow/kit/routing/router'
import { Avatar, Button, Checkbox, Dropdown, Field, Ghost, Input, Segmented, TextArea, WindowForm, openWindow, Paged } from '@devflow/ui'
import { useRefOptions } from './BranchPicker'
import { Diff } from '@devflow/kit/code/Diff'
import { CommitLine } from './rows'
import { DiffCount } from '@devflow/kit/code/marks'
import { pullBody, pullTitle } from './pullText'
import { COMPARE } from './samples'
import { useRead } from './useRead'

/** GitHub lists at most this many files in a compare. */
const MOST_FILES = 300

interface Start { base?: string; head?: string; commits?: Commit[] }

/** Open a pull request: what it would merge is shown under the form, before it's opened. */
export function newPull(project: Project, snap: RepoSnapshot, at: Start = {}) {
  openWindow(close => <NewPull project={project} first={snap} at={at} close={close} />, { icon: <GitPullRequest size={16} /> })
}

/** The branch asked for, else the latest one that has no open pull request yet. */
function startFrom(snap: RepoSnapshot, at: Start) {
  const base = at.base ?? snap.defaultBranch
  if (at.head && at.head !== base) return at.head
  const others = snap.branches.filter(b => b.name !== base).sort((a, b) => b.date.localeCompare(a.date))
  return (others.find(b => !snap.pulls.some(p => p.state === 'open' && p.head === b.name)) ?? others[0])?.name ?? ''
}

function NewPull({ project, first, at, close }: { project: Project; first: RepoSnapshot; at: Start; close: () => void }) {
  const repo = project.repo!
  const snap = useSnapshot(repo) ?? first
  const auth = useAuth()
  const [head, setHead] = useState(() => startFrom(snap, at))
  const [base, setBase] = useState(at.base ?? snap.defaultBranch ?? '')
  // null: not touched, so it follows the branches chosen.
  const [title, setTitle] = useState<string | null>(null)
  const [body, setBody] = useState<string | null>(null)
  const [task, setTask] = useState<string | null>(null)
  const [reviewers, setReviewers] = useState<string[]>([])
  const [assignees, setAssignees] = useState<string[]>([])
  const [picked, setPicked] = useState<string[]>([])
  const [draft, setDraft] = useState(false)
  const [tab, setTab] = useState<'commits' | 'files'>('commits')
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const sha = (name: string) => snap.branches.find(b => b.name === name)?.sha
  const same = head === base
  const diff = useRead(head && base && !same ? readKey(repo, 'compare', base, head, sha(base), sha(head)) : null, () => compare(repo, base, head))
  const who = useRead(readKey(repo, 'people'), () => people(repo))
  const tags = useRead(readKey(repo, 'labels'), () => labels(repo))
  const refs = useRefOptions(snap, false)
  // A branch made a moment ago isn't in the snapshot yet.
  const branches = (value: string) => (!value || refs.some(o => o.value === value) ? refs : [{ value, label: value }, ...refs])

  const all = useTasks()
  const tasks = useMemo(() => (all?.list ?? []).filter(t => t.projectId === project.id && t.status !== 'Done' && t.status !== 'Cancelled').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [all, project.id])
  // A branch named after a task (df-12-…) links to it by itself.
  const named = tasks.find(t => new RegExp(`^${taskKey(t, project)}(?!\\d)`, 'i').test(head))
  const taskId = task ?? named?.id ?? ''

  const data = diff.data, changes = data ?? COMPARE
  const commits = data?.commits ?? (head === at.head ? at.commits : undefined)
  const shownTitle = title ?? pullTitle(head, commits)
  const shownBody = body ?? pullBody(commits, data?.ahead)
  const already = snap.pulls.find(p => p.state === 'open' && p.head === head && p.base === base)
  const blocked = !head || !base || same || !!already || data?.ahead === 0

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (blocked || busy) return
    if (!shownTitle.trim()) return setMissing(true)
    setBusy(true)
    setError(null)
    const r = await repoAct('pr.open', { projectId: project.id, title: shownTitle.trim(), body: shownBody.trim(), head, base, draft, reviewers, assignees, labels: picked, ...(taskId ? { taskId } : {}) })
    setBusy(false)
    if (!r) return setError('GitHub didn’t accept it.')
    close()
    setParam('pr', String(r.number))
  }
  const person = (login: string) => ({ value: login, label: login, icon: <Avatar login={login} /> })
  const others = (who.data ?? []).filter(l => l !== auth?.login)

  return (
    <WindowForm title="New pull request" name={shownTitle} size="xl" description={`On ${repo}.`} onSubmit={submit}
      footer={<>
        <Button variant="ghost" onClick={close}>Cancel</Button>
        <Button type="submit" variant="primary" loading={busy} disabled={blocked}>{draft ? 'Open as a draft' : 'Open pull request'}</Button>
      </>}>
      <div className="form-grid">
        <Field className="half" label="From"><Dropdown value={head || null} options={branches(head)} searchable searchPlaceholder="Find a branch…" onChange={v => v && setHead(v)} /></Field>
        <Field className="half" label="Into"><Dropdown value={base || null} options={branches(base)} searchable searchPlaceholder="Find a branch…" onChange={v => v && setBase(v)} /></Field>
        <div className="pull-sum" role="status">
          {already ? <><TriangleAlert size={15} className="warn" /><span>#{already.number} is already open for these branches.</span><button type="button" className="link-btn" onClick={() => { close(); setParam('pr', String(already.number)) }}>Open #{already.number}</button></>
            : same ? <><TriangleAlert size={15} className="warn" /><span>Choose two different branches.</span></>
            : diff.error ? <><TriangleAlert size={15} className="warn" /><span>The changes couldn’t be read. {diff.error}</span><button type="button" className="link-btn" onClick={diff.reload}>Try again</button></>
            : !data ? <span className="muted">Comparing the branches…</span>
            : !data.ahead ? <><TriangleAlert size={15} className="warn" /><span>Nothing to merge: {base} already has everything in {head}.</span></>
            : <Sum data={data} base={base} />}
        </div>
        <Field label="Title" required error={missing ? 'Title is required.' : undefined}><Input value={shownTitle} autoFocus onChange={e => { setTitle(e.target.value); setMissing(false) }} /></Field>
        <Field label="Description" hint="Markdown."><TextArea rows={4} autosize value={shownBody} onChange={e => setBody(e.target.value)} /></Field>
        {others.length > 0 && <Field className="half" label="Reviewers"><Dropdown multiple value={reviewers} options={others.map(person)} placeholder="None" onChange={setReviewers} /></Field>}
        {!!who.data?.length && <Field className="half" label="Assignees"><Dropdown multiple value={assignees} options={who.data.map(person)} placeholder="None" onChange={setAssignees} /></Field>}
        {!!tags.data?.length && <Field className="half" label="Labels"><Dropdown multiple value={picked} placeholder="None" onChange={setPicked}
          options={tags.data.map(l => ({ value: l.name, label: l.name, description: l.description || undefined, icon: <i className="gh-label-dot" style={{ background: `#${l.color}` }} /> }))} /></Field>}
        {tasks.length > 0 && <Field className="half" label="Task"><Dropdown value={taskId || null} allowEmpty="None" onChange={v => setTask(v ?? '')}
          options={tasks.map(t => ({ value: t.id, label: t.title, description: taskKey(t, project), icon: <ListTodo size={14} /> }))} /></Field>}
        <Checkbox checked={draft} onChange={setDraft} label="Open as a draft" />
        {error && <p className="notice red" role="alert">{error}</p>}
      </div>
      {!same && !diff.error && (!data || data.ahead > 0) && <Ghost on={!data}><section className="pull-changes" aria-label="Changes">
        <Segmented size="s" label="Show" value={tab} onChange={setTab} options={[
          { value: 'commits', label: <>Commits<span className="tab-count">{changes.ahead}</span></> },
          { value: 'files', label: <>Files changed<span className="tab-count">{fileCount(changes)}</span></> },
        ]} />
        {tab === 'commits' ? <>
          <Paged items={changes.commits} size={10} noun={['commit', 'commits']}>{page => <div className="rows">{page.map(c => <CommitLine key={c.sha} commit={c} />)}</div>}</Paged>
          {changes.ahead > changes.commits.length && <p className="faint">{changes.commits.length} of {changes.ahead} commits are shown.</p>}
        </> : <>
          {changes.files.length >= MOST_FILES && <p className="faint">GitHub shows the first {MOST_FILES} files.</p>}
          <Diff key={`${base}...${head}`} files={changes.files} fileUrl={f => `${snap.url}/blob/${encodeURIComponent(head)}/${f.filename.split('/').map(encodeURIComponent).join('/')}`} />
        </>}
      </section></Ghost>}
    </WindowForm>
  )
}

const fileCount = (d: Compare) => `${d.files.length}${d.files.length >= MOST_FILES ? '+' : ''}`

/** What would be merged, in one line. */
function Sum({ data, base }: { data: Compare; base: string }) {
  const add = data.files.reduce((n, f) => n + f.additions, 0), del = data.files.reduce((n, f) => n + f.deletions, 0)
  return <>
    <CircleCheck size={15} className="ok" />
    <span><strong>{plural(data.ahead, 'commit')}</strong> to merge</span>
    <span>{data.files.length >= MOST_FILES ? `${MOST_FILES}+ files` : plural(data.files.length, 'file')} <DiffCount additions={add} deletions={del} /></span>
    {data.behind > 0 && <span className="muted">{plural(data.behind, 'commit')} behind {base}</span>}
  </>
}
