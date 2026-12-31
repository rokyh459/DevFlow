import React, { useMemo, useState } from 'react'
import { Ban, CheckCircle2, ChevronRight, CircleDashed, CircleX, Clock, Download, ExternalLink, ListTodo, Loader2, MinusCircle, MoreHorizontal, Play, Power, PowerOff, RotateCcw, Trash2, Workflow as WorkflowIcon } from 'lucide-react'
import type { Project, Task } from '@devflow/core/model/schemas'
import { ciTask } from '@devflow/core/github/ciTask'
import type { RepoSnapshot } from '@devflow/core/github/repo'
import { artifactZip, artifacts, dispatchInputs, jobLog, jobs, logSections, readKey, run as readRun, runs as readRuns, workflows as readWorkflows, type Job, type Run, type Workflow } from '@devflow/core/github/reads'
import { ago } from '@devflow/kit/data/format'
import { act, repoAct, useBusy, useRecord, useSnapshot, useTasks } from '@devflow/kit/data/hooks'
import { confirmAction, openForm } from '@devflow/kit/forms/FormDialog'
import { setParam, setParams, useRoute } from '@devflow/kit/routing/router'
import { Button, ButtonLink, Dropdown, EmptyState, Ghost, IconButton, Menu, Pill, WindowPanel, type TableColumn, type TableFilter, type Tone, useGhosted } from '@devflow/ui'
import { useRefOptions } from './BranchPicker'
import { GhList } from './lists'
import { ScopeNotice } from './ScopeNotice'
import { JOBS, LOG, RUNS } from './samples'
import { usePages, useRead } from './useRead'
import './actions.css'

/* GitHub Actions: the workflows, their runs, a run's jobs and logs, and running them again or by hand. */

type Status = { label: string; tone: Tone; icon: React.ReactNode }
export function runStatus(r: { status: string; conclusion: string | null }): Status {
  if (r.status !== 'completed') return r.status === 'in_progress'
    ? { label: 'Running', tone: 'amber', icon: <Loader2 size={15} className="spin" /> }
    : { label: r.status === 'waiting' ? 'Waiting' : 'Queued', tone: 'amber', icon: <Clock size={15} /> }
  switch (r.conclusion) {
    case 'success': return { label: 'Passed', tone: 'green', icon: <CheckCircle2 size={15} /> }
    case 'failure': case 'timed_out': case 'startup_failure': return { label: r.conclusion === 'timed_out' ? 'Timed out' : 'Failed', tone: 'red', icon: <CircleX size={15} /> }
    case 'cancelled': return { label: 'Cancelled', tone: undefined, icon: <Ban size={15} /> }
    case 'skipped': return { label: 'Skipped', tone: undefined, icon: <MinusCircle size={15} /> }
    case 'action_required': return { label: 'Needs approval', tone: 'amber', icon: <CircleDashed size={15} /> }
    default: return { label: r.conclusion ?? 'Done', tone: undefined, icon: <CircleDashed size={15} /> }
  }
}
const took = (from: string | null, to: string | null) => {
  if (!from || !to) return null
  const s = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000))
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}
const EVENT: Record<string, string> = { push: 'Push', pull_request: 'Pull request', workflow_dispatch: 'By hand', schedule: 'Schedule', release: 'Release', pull_request_target: 'Pull request', merge_group: 'Merge queue' }

/** The Actions view: runs (of one workflow, or all), filtered, and the workflows to run or turn off. */
export function Actions({ project, snap, branch }: { project: Project; snap: RepoSnapshot; branch?: string }) {
  const route = useRoute(), ghosted = useGhosted()
  const workflow = Number(route.params.get('workflow')) || undefined
  const flows = useRead(readKey(snap.repo, 'workflows'), () => readWorkflows(snap.repo), [])
  const pages = usePages(readKey(snap.repo, 'runs', workflow ?? 'all', branch ?? '', snap.at), page => readRuns(snap.repo, page, { workflow, branch }), RUNS)
  const current = flows.data?.find(w => w.id === workflow)
  const columns = useMemo<TableColumn<Run>[]>(() => [
    { id: 'title', header: 'Run', hideable: false, card: 'title', sortValue: r => r.title, searchValue: r => [r.title, r.name, r.branch, r.actor].join(' '), cell: r => <button type="button" className="cell-open" onClick={() => setParam('run', String(r.id))}>{r.title}</button> },
    { id: 'workflow', header: 'Workflow', width: '10rem', card: 'subtitle', sortValue: r => r.name, cell: r => r.name },
    { id: 'status', header: 'Status', width: '8rem', card: 'plain', sortValue: r => runStatus(r).label, cell: r => <Pill tone={runStatus(r).tone}>{runStatus(r).label}</Pill> },
    { id: 'branch', header: 'Branch', width: '9rem', card: 'meta', sortValue: r => r.branch, cell: r => <span className="mono">{r.branch}</span> },
    { id: 'when', header: 'When', width: '7rem', align: 'end', card: 'meta', sortValue: r => new Date(r.at), cell: r => <span className="muted">{ago(r.at)}</span> },
  ], [])
  const filters = useMemo<TableFilter<Run>[]>(() => {
    const opts = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))].map(v => ({ value: v, label: EVENT[v] ?? v }))
    return [
      { id: 'status', label: 'Status', options: opts(pages.items.map(r => runStatus(r).label)), value: r => runStatus(r).label },
      { id: 'event', label: 'Event', options: opts(pages.items.map(r => r.event)), value: r => r.event },
      { id: 'actor', label: 'Who', options: opts(pages.items.map(r => r.actor)), value: r => r.actor },
    ]
  }, [pages.items])
  const picker = (
    <span className="button-row">
      <Dropdown<string> size="s" label="Workflow" value={workflow ? String(workflow) : null} allowEmpty="Every workflow" icon={<WorkflowIcon size={14} />}
        options={(flows.data ?? []).map(w => ({ value: String(w.id), label: w.name, description: w.state === 'active' ? w.path : 'Turned off', icon: w.state === 'active' ? <WorkflowIcon size={14} /> : <PowerOff size={14} /> }))}
        onChange={v => setParam('workflow', v)} />
      {current && <WorkflowMenu project={project} snap={snap} flow={current} onChanged={flows.reload} />}
    </span>
  )
  if (flows.data && !flows.data.length && !ghosted) return <EmptyState art="repo" title="No workflows" actions={<ButtonLink href={`${snap.url}/actions/new`} target="_blank" rel="noreferrer" icon={<ExternalLink size={14} />}>Set one up on GitHub</ButtonLink>}>
    Workflows are YAML files in <code>.github/workflows</code>. They build, test and deploy on every push.</EmptyState>
  if (pages.error && !pages.items.length) return <><ScopeNotice scope="workflow" /><p className="notice amber">{pages.error} <button type="button" className="link-btn" onClick={pages.retry}>Try again</button></p></>
  if (!pages.loaded) return <Ghost><Actions project={project} snap={snap} branch={branch} /></Ghost>
  return <Ghost on={false}><GhList id="runs" projectId={project.id} noun={['run', 'runs']} items={pages.items} columns={columns} filters={filters} rowId={r => String(r.id)} open={r => setParam('run', String(r.id))}
    pageKey={`${workflow ?? 'all'}:${branch ?? ''}`} lead={picker}
    more={pages.more || pages.error ? { load: pages.error ? pages.retry : pages.loadMore, loading: pages.busy, failed: !!pages.error } : null}
    icon={r => ({ icon: runStatus(r).icon })} row={r => <RunRow key={r.id} run={r} />} /></Ghost>
}

function RunRow({ run: r }: { run: Run }) {
  const s = runStatus(r)
  return (
    <div className="row gh-row">
      <button type="button" className="row-open" aria-label={`Open run: ${r.title}`} onClick={() => setParam('run', String(r.id))} />
      <span className={`run-mark tone-${s.tone ?? 'none'}`} aria-label={s.label}>{s.icon}</span>
      <div className="gh-main"><span className="row-title">{r.title}</span><span className="faint">{r.name} #{r.number} · {EVENT[r.event] ?? r.event}{r.actor && ` by ${r.actor}`}</span></div>
      <div className="row-meta">{r.branch && <span className="mono gh-branch">{r.branch}</span>}<span className="muted">{ago(r.at)}</span></div>
    </div>
  )
}

/** Run a workflow by hand, or turn it on or off. */
function WorkflowMenu({ project, snap, flow, onChanged }: { project: Project; snap: RepoSnapshot; flow: Workflow; onChanged: () => void }) {
  const refs = useRefOptions(snap)
  const on = flow.state === 'active'
  const pick = async (v: 'dispatch' | 'toggle' | 'file' | 'github') => {
    if (v === 'toggle') { if (await repoAct('workflow.enable', { projectId: project.id, workflow: flow.id, enabled: !on, name: flow.name })) onChanged() }
    else if (v === 'file') setParams({ show: 'code', path: flow.path, workflow: null })
    else if (v === 'github') window.open(flow.url, '_blank', 'noopener')
    else await dispatchForm(project, snap, flow, refs)
  }
  return <Menu<'dispatch' | 'toggle' | 'file' | 'github'> label={`More for ${flow.name}`} placement="bottom-end" onPick={v => void pick(v)} items={[
    ...(on ? [{ value: 'dispatch' as const, label: 'Run…', icon: <Play size={14} /> }] : []),
    { value: 'file', label: 'See the workflow file', icon: <WorkflowIcon size={14} /> },
    { value: 'github', label: 'Open on GitHub', icon: <ExternalLink size={14} /> },
    'divider',
    { value: 'toggle', label: on ? 'Turn off' : 'Turn on', icon: on ? <PowerOff size={14} /> : <Power size={14} /> },
  ]} trigger={p => <IconButton small label={`More for ${flow.name}`} {...p}><MoreHorizontal size={16} /></IconButton>} />
}

/** A form built from the workflow's own `workflow_dispatch` inputs. */
async function dispatchForm(project: Project, snap: RepoSnapshot, flow: Workflow, refs: ReturnType<typeof useRefOptions>) {
  const branch = snap.defaultBranch ?? 'main'
  const inputs = await dispatchInputs(snap.repo, flow.path, branch).catch(() => null)
  if (!inputs) return void confirmAction(`${flow.name} can’t be run by hand`, 'It has no workflow_dispatch trigger.', 'See the file', () => setParams({ show: 'code', path: flow.path, workflow: null }))
  openForm({
    title: `Run ${flow.name}`, description: flow.path, submitLabel: 'Run workflow', icon: <Play size={16} />,
    fields: [
      { key: '__ref', label: 'On', type: 'select', initial: branch, required: true, options: refs },
      ...inputs.map(i => i.type === 'boolean'
        ? { key: i.key, label: i.description || i.key, type: 'checkbox' as const, initial: i.default === 'true' ? 'true' : '' }
        : i.options.length || i.type === 'choice'
          ? { key: i.key, label: i.description || i.key, type: 'select' as const, initial: i.default, required: i.required, options: i.options }
          : { key: i.key, label: i.description || i.key, initial: i.default, required: i.required, hint: i.key !== i.description ? i.key : undefined }),
    ],
    onSubmit: async v => {
      const values = Object.fromEntries(inputs.map(i => [i.key, i.type === 'boolean' ? String(v[i.key] === 'true') : v[i.key] ?? '']))
      if (!(await repoAct('workflow.dispatch', { projectId: project.id, workflow: flow.id, ref: v.__ref, inputs: values }))) return 'GitHub didn’t accept it.'
      setParams({ show: 'actions', workflow: String(flow.id) })
    },
  })
}

/** One run: its jobs with their steps and logs, its artifacts, and running it again or stopping it. */
export function RunDetail({ projectId, id }: { projectId: string; id: number }) {
  const project = useRecord('project', projectId)
  const snap = useSnapshot(project?.repo)
  const repo = project?.repo
  const [n, setN] = useState(0)
  const r = useRead(repo ? readKey(repo, 'run', id, n) : null, () => readRun(repo!, id))
  const js = useRead(repo ? readKey(repo, 'jobs', id, n) : null, () => jobs(repo!, id))
  const arts = useRead(repo ? readKey(repo, 'artifacts', id, n) : null, () => artifacts(repo!, id))
  const [busy, act] = useBusy()
  if (!project || !repo) return null
  if (r.error) return <WindowPanel label="Workflow run"><p className="notice amber">{r.error}</p></WindowPanel>
  const run = r.data ?? RUNS[0], s = runStatus(run)
  const done = run.status === 'completed', failed = run.conclusion === 'failure' || run.conclusion === 'timed_out'
  const base = { projectId, id }
  const refresh = () => setN(x => x + 1)
  return (
    <WindowPanel width={820} label="Workflow run" name={r.data && `${run.name} #${run.number}`} header={r.data && <span className="detail-crumb"><span className={`run-mark tone-${s.tone ?? 'none'}`}>{s.icon}</span><span className="key">{run.name} #{run.number}</span><span className="faint">{ago(run.at)}</span></span>}>
      <Ghost on={!r.data}>
      <h2 className="detail-title">{run.title}</h2>
      <p className="muted run-facts">
        <Pill tone={s.tone}>{s.label}</Pill>
        <span>{EVENT[run.event] ?? run.event}{run.actor && ` by ${run.actor}`}</span>
        {run.branch && <span className="mono">{run.branch}</span>}
        <button type="button" className="link mono" onClick={() => setParam('commit', run.sha)}>{run.sha.slice(0, 7)}</button>
        {run.pr && <button type="button" className="link" onClick={() => setParam('pr', String(run.pr))}>#{run.pr}</button>}
        {done && <span>took {took(run.at, run.updated)}</span>}
        {run.attempt > 1 && <span>attempt {run.attempt}</span>}
      </p>
      <div className="button-row">
        <ButtonLink size="s" href={run.url} target="_blank" rel="noreferrer" icon={<ExternalLink size={13} />}>GitHub</ButtonLink>
        <Button small icon={<RotateCcw size={13} />} disabled={busy} onClick={() => act(async () => refresh())}>Refresh</Button>
        {snap?.canPush && (done ? <>
          {failed && <Button small variant="primary" icon={<RotateCcw size={13} />} disabled={busy} onClick={() => act(async () => { if (await repoAct('run.rerun', { ...base, failedOnly: true })) refresh() })}>Re-run failed jobs</Button>}
          <Button small icon={<RotateCcw size={13} />} disabled={busy} onClick={() => act(async () => { if (await repoAct('run.rerun', base)) refresh() })}>Re-run all</Button>
          <IconButton small label="Delete this run" onClick={() => confirmAction('Delete this run?', 'Its logs and artifacts go too.', 'Delete run', async () => { if (await repoAct('run.delete', base)) setParam('run', null) })}><Trash2 size={14} /></IconButton>
        </> : <Button small icon={<Ban size={13} />} disabled={busy} onClick={() => act(async () => { if (await repoAct('run.cancel', base)) refresh() })}>Cancel</Button>)}
      </div>
      </Ghost>
      <section className="section">
        <div className="section-head"><h2>Jobs</h2></div>
        {js.error ? <p className="notice amber">{js.error}</p> : <Ghost on={!js.data}><div className="run-jobs">{(js.data ?? JOBS).map(j => <JobItem key={j.id} repo={repo} job={j} run={r.data} base={base} canPush={!!snap?.canPush} onChanged={refresh} />)}</div></Ghost>}
      </section>
      {!!arts.data?.length && <section className="section">
        <div className="section-head"><h2>Artifacts</h2></div>
        <div className="rows">{arts.data.map(a => (
          <div key={a.id} className="row gh-row">
            <div className="gh-main"><span className="row-title">{a.name}</span><span className="faint">{(a.size / 1024 / 1024).toFixed(1)} MB{a.expired && ' · expired'}</span></div>
            {!a.expired && <IconButton small label={`Download ${a.name}`} onClick={() => act(async () => {
              const blob = await artifactZip(repo, a.id)
              if (!blob) return
              const url = URL.createObjectURL(blob), link = Object.assign(document.createElement('a'), { href: url, download: `${a.name}.zip` })
              link.click(); setTimeout(() => URL.revokeObjectURL(url), 10_000)
            })}><Download size={14} /></IconButton>}
          </div>))}</div>
      </section>}
    </WindowPanel>
  )
}

const didFail = (j: Job) => j.conclusion === 'failure' || j.conclusion === 'timed_out'
/** A failed job as a task: the form shows all that goes in it first, the end of the log too. */
async function taskFrom(repo: string, projectId: string, run: Run, job: Job) {
  // Without a log (GitHub deletes them after a while) the links are still worth a task.
  const start = ciTask(run, job, await jobLog(repo, job.id).catch(() => ''))
  openForm({
    title: 'Make a task', description: `From the failed job ${job.name}.`, submitLabel: 'Make task', icon: <ListTodo size={16} />,
    fields: [{ key: 'title', label: 'Title', required: true, initial: start.title }, { key: 'description', label: 'Description', type: 'textarea', initial: start.description }],
    onSubmit: async v => {
      const task = await act('task.create', { projectId, title: v.title.trim(), description: v.description, sourceUrl: start.sourceUrl, labels: ['ci'] })
      if (!task) return 'The task couldn’t be made.'
      setParams({ run: null, task: task.id })
    },
  })
}

function JobItem({ repo, run, job: j, base, canPush, onChanged }: { repo: string; run?: Run | null; job: Job; base: { projectId: string; id: number }; canPush: boolean; onChanged: () => void }) {
  const s = runStatus(j)
  const [open, setOpen] = useState(j.conclusion === 'failure'), [busy, wait] = useBusy()
  const task = useTasks()?.list.find(t => t.sourceUrl === j.url)
  return (
    <div className={`run-job${open ? ' open' : ''}`}>
      <div className="run-job-head">
        <button type="button" className="run-job-toggle" aria-expanded={open} onClick={() => setOpen(o => !o)}>
          <ChevronRight size={14} className="chev" /><span className={`run-mark tone-${s.tone ?? 'none'}`} aria-label={s.label}>{s.icon}</span><strong>{j.name}</strong>
          <span className="faint">{took(j.started, j.completed) ?? s.label}</span>
        </button>
        {didFail(j) && run && (task ? <Button size="s" onClick={() => setParams({ run: null, task: task.id })}>Open its task</Button>
          : <Button size="s" icon={<ListTodo size={13} />} loading={busy} aria-label={`Make a task from ${j.name}`} onClick={() => wait(() => taskFrom(repo, base.projectId, run, j))}>Make a task</Button>)}
        {canPush && j.status === 'completed' && <IconButton small label={`Re-run ${j.name}`} onClick={() => void repoAct('run.rerun', { ...base, jobId: j.id }).then(ok => ok && onChanged())}><RotateCcw size={13} /></IconButton>}
      </div>
      {open && <>
        <ol className="run-steps">{j.steps.map(st => { const x = runStatus(st); return <li key={st.number}><span className={`run-mark tone-${x.tone ?? 'none'}`} aria-label={x.label}>{x.icon}</span>{st.name}<span className="faint">{took(st.started, st.completed)}</span></li> })}</ol>
        {j.status === 'completed' && <JobLog repo={repo} id={j.id} />}
      </>}
    </div>
  )
}

/** The job's log, with its groups folded and errors marked. */
function JobLog({ repo, id }: { repo: string; id: number }) {
  const log = useRead(readKey(repo, 'job-log', id), () => jobLog(repo, id), LOG)
  const sections = useMemo(() => (log.data ? logSections(log.data) : []), [log.data])
  if (log.error) return <p className="notice amber">The log couldn’t be read: {log.error}</p>
  if (!log.data) return <Ghost><JobLog repo={repo} id={id} /></Ghost>
  return (
    <Ghost on={false}><div className="run-log mono">
      {sections.map((sec, i) => sec.title === null
        ? <LogLines key={i} lines={sec.lines} />
        : <details key={i}><summary>{sec.title}</summary><LogLines lines={sec.lines} /></details>)}
    </div></Ghost>
  )
}
const LogLines = ({ lines }: { lines: string[] }) => <>{lines.map((l, i) => <div key={i} className={/^##\[error\]/.test(l) ? 'log-error' : /^##\[warning\]/.test(l) ? 'log-warning' : undefined}>{l.replace(/^##\[(error|warning|notice|command)\]/, '') || '\u00a0'}</div>)}</>
