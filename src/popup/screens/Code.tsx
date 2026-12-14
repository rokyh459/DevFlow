import React, { useMemo, useState } from 'react'
import { CircleDot, ExternalLink, GitBranch, GitCommit, GitPullRequest, Github, Link2, Plus, RefreshCw, MessageSquare, Unlink } from 'lucide-react'
import type { Task } from '../../core/model/schemas'
import type { IssueSummary } from '../../core/github/code'
import { act, useKey, useRecords } from '../../app/hooks'
import { ago, useAuth } from '../../app/format'
import { parseRepoInput, useLinkedRepos, useRepoOverview, type LinkedRepo } from '../../app/repos'
import { Button, IconButton, Input, Pill, SearchField, Segmented, Select, Skeleton } from '../../ui'
import { Empty, Group, ScreenHead } from '../parts'
import { back, open, openInApp, openUrl } from '../nav'

/** Code: every linked GitHub repo, its open issues and PRs at a glance. Link one in a line. */
export function CodeTab() {
  const repos = useLinkedRepos()
  const projects = useRecords('project') ?? []
  const auth = useAuth()
  const { data, loading, refresh } = useRepoOverview(repos)
  const [linking, setLinking] = useState(false)

  if (!repos) return <Skeleton rows={4} />
  const totals = (data ?? []).reduce((acc, d) => {
    const prs = d.issues.filter(i => i.isPr).length
    return { issues: acc.issues + d.issues.length - prs, prs: acc.prs + prs, mine: acc.mine + (auth ? d.issues.filter(i => i.assignees.includes(auth.login) || (i.isPr && i.author === auth.login)).length : 0) }
  }, { issues: 0, prs: 0, mine: 0 })

  return (
    <div className="p-stack">
      {auth === null && (
        <p className="notice p-notice">
          <Github size={14} />
          <span>Without a GitHub token only public repos show. <button type="button" className="link-btn" onClick={() => openInApp('settings')}>Connect GitHub</button></span>
        </p>
      )}
      {repos.length > 0 && data && (
        <div className="p-stats">
          <div><strong className="num">{totals.issues}</strong><span>open issues</span></div>
          <div><strong className="num">{totals.prs}</strong><span>pull requests</span></div>
          {auth && <div><strong className="num">{totals.mine}</strong><span>on you</span></div>}
        </div>
      )}
      <Group title="Repositories" count={repos.length}
        aside={<span className="p-aside">
          {repos.length > 0 && <IconButton small label="Refresh from GitHub" onClick={refresh}><RefreshCw size={13} className={loading ? 'spin' : ''} /></IconButton>}
          <Button small variant="ghost" icon={<Link2 size={12} />} onClick={() => setLinking(l => !l)} aria-expanded={linking}>Link</Button>
        </span>}>
        {linking && <LinkRepoForm projects={projects} onDone={() => setLinking(false)} />}
        <div className="rows">
          {repos.map(r => <RepoRow key={r.fullName} repo={r} overview={data?.find(d => d.repo === r.fullName)} />)}
        </div>
      </Group>
      {!repos.length && !linking && (
        <Empty icon={<GitBranch size={16} />} title="No repos linked"
          action={<Button small variant="primary" icon={<Link2 size={12} />} onClick={() => setLinking(true)}>Link a repo</Button>}>
          Link a GitHub repo to see its issues, pull requests and commits here, and turn issues into tasks.
        </Empty>
      )}
    </div>
  )
}

function RepoRow({ repo, overview }: { repo: LinkedRepo; overview?: { issues: IssueSummary[]; commits: { date: string }[]; error: string | null } }) {
  const prs = overview?.issues.filter(i => i.isPr).length ?? 0
  const issues = (overview?.issues.length ?? 0) - prs
  const last = overview?.commits[0]
  return (
    <div className="row p-row">
      <button className="row-open" aria-label={`Open ${repo.fullName}`} onClick={() => open({ kind: 'repo', fullName: repo.fullName })} />
      <Github size={15} className="faint" />
      <div className="row-main p-row-main">
        <span className="row-title mono p-repo-name">{repo.fullName}</span>
        <span className="p-row-sub">
          {repo.project ? <span>{repo.project.name}</span> : <span className="faint">No project</span>}
          {last && <span className="faint">pushed {ago(last.date)}</span>}
        </span>
      </div>
      <div className="row-meta">
        {overview?.error ? <Pill tone={/limit/i.test(overview.error) ? 'amber' : 'red'} title={overview.error}>{/limit/i.test(overview.error) ? 'Rate limited' : 'Can’t read'}</Pill>
          : !overview ? <span className="faint">…</span> : (
            <>
              <span className="p-count" title="Open issues"><CircleDot size={12} />{issues}</span>
              <span className="p-count" title="Open pull requests"><GitPullRequest size={12} />{prs}</span>
            </>
          )}
      </div>
    </div>
  )
}

function LinkRepoForm({ projects, onDone }: { projects: { id: string; name: string; repoFullName: string | null }[]; onDone: () => void }) {
  const [repo, setRepo] = useState('')
  const [projectId, setProjectId] = useState<string | null>(null)
  const fullName = parseRepoInput(repo)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!fullName) return
    const ok = await act('repository.create', { fullName, projectId }, { quiet: true })
    const project = projects.find(p => p.id === projectId)
    if (ok && project && !project.repoFullName) await act('project.update', { id: project.id, repoFullName: fullName }, { quiet: true })
    if (ok) onDone()
  }
  return (
    <form className="p-link-form" onSubmit={submit}>
      <Input size="s" autoFocus value={repo} onChange={e => setRepo(e.target.value)} placeholder="owner/repo or github.com URL" aria-label="GitHub repo" />
      <div className="p-inline-form">
        <Select size="s" label="Project" value={projectId} allowEmpty="No project" options={projects.map(p => ({ value: p.id, label: p.name }))} onChange={setProjectId} />
        <Button small type="submit" variant="primary" disabled={!fullName}>Link repo</Button>
        <Button small variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  )
}

type RepoView = 'issues' | 'prs' | 'commits'

/** One repo: open issues, PRs and recent commits. Make a task from any issue; see which have one. */
export function RepoScreen({ fullName }: { fullName: string }) {
  const repos = useLinkedRepos()
  const repo = repos?.find(r => r.fullName === fullName)
  const target = useMemo(() => [{ fullName }], [fullName])
  const { data, loading, refresh } = useRepoOverview(target)
  const tasks = useRecords('task')
  const auth = useAuth()
  const key = useKey()
  const [view, setView] = useState<RepoView>('issues')
  const [q, setQ] = useState('')
  const o = data?.[0]

  const taskFor = useMemo(() => {
    const map = new Map<string, Task>()
    for (const t of tasks ?? []) for (const l of t.links) map.set(l.toLowerCase(), t)
    return map
  }, [tasks])

  const term = q.trim().toLowerCase().replace(/^#/, '')
  const issues = (o?.issues ?? []).filter(i => (view === 'prs') === i.isPr)
    .filter(i => !term || String(i.number).startsWith(term) || i.title.toLowerCase().includes(term) || i.labels.some(l => l.toLowerCase().includes(term)))
  const commits = (o?.commits ?? []).filter(c => !term || c.message.toLowerCase().includes(term) || c.sha.startsWith(term))
  const prCount = o?.issues.filter(i => i.isPr).length ?? 0

  const toTask = async (i: IssueSummary) => {
    const t = await act<Task>('task.create', {
      title: i.title, projectId: repo?.project?.id ?? null, links: [`${i.repo}#${i.number}`],
      assignees: auth && i.assignees.includes(auth.login) ? [auth.login] : [],
    })
    return t
  }
  const unlink = async () => {
    if (!repo) return
    if (repo.recordId) await act('repository.delete', { id: repo.recordId }, { quiet: true })
    if (repo.project?.repoFullName?.toLowerCase() === fullName.toLowerCase()) await act('project.update', { id: repo.project.id, repoFullName: null })
    back()
  }

  return (
    <div className="p-screen">
      <ScreenHead title={<span className="mono">{fullName}</span>} sub={repo?.project?.name}
        actions={<>
          <IconButton small label="Refresh from GitHub" onClick={refresh}><RefreshCw size={13} className={loading ? 'spin' : ''} /></IconButton>
          <IconButton small label="Open on GitHub" onClick={() => openUrl(`https://github.com/${fullName}`)}><ExternalLink size={14} /></IconButton>
          {repo && <IconButton small label="Unlink repo" onClick={unlink}><Unlink size={13} /></IconButton>}
        </>} />
      <div className="p-detail">
        <Segmented<RepoView> size="s" label="Show" value={view} onChange={setView}
          options={[
            { value: 'issues', label: `Issues · ${(o?.issues.length ?? 0) - prCount}` },
            { value: 'prs', label: `PRs · ${prCount}` },
            { value: 'commits', label: 'Commits' },
          ]} />
        <SearchField size="s" value={q} onChange={setQ} placeholder={view === 'commits' ? 'Filter by message or sha' : 'Filter by title, #number or label'} aria-label="Filter" />
        {o?.error && <p className="notice red p-notice"><span>{o.error}</span></p>}
        {!o ? <Skeleton rows={5} /> : view === 'commits' ? (
          <div className="rows">
            {commits.map(c => (
              <div key={c.sha} className="row p-row">
                <button className="row-open" aria-label={`Open commit ${c.sha.slice(0, 7)} on GitHub`} onClick={() => openUrl(c.url)} />
                <GitCommit size={14} className="faint" />
                <div className="row-main p-row-main">
                  <span className="row-title">{c.message}</span>
                  <span className="p-row-sub"><span className="mono">{c.sha.slice(0, 7)}</span>{c.author && <span>{c.author}</span>}<span>{ago(c.date)}</span></span>
                </div>
              </div>
            ))}
            {!commits.length && <p className="p-hint">No commits{term ? ' match' : ''}.</p>}
          </div>
        ) : (
          <div className="rows">
            {issues.map(i => {
              const task = taskFor.get(`${i.repo}#${i.number}`.toLowerCase())
              return (
                <div key={i.number} className="row p-row">
                  <button className="row-open" aria-label={`Open #${i.number} ${i.title} on GitHub`} onClick={() => openUrl(i.url)} />
                  {i.isPr ? <GitPullRequest size={14} className="p-issue-icon" /> : <CircleDot size={14} className="p-issue-icon" />}
                  <div className="row-main p-row-main">
                    <span className="row-title">{i.title}</span>
                    <span className="p-row-sub">
                      <span className="mono">#{i.number}</span>
                      {i.author && <span>{i.author}</span>}
                      <span>{ago(i.updatedAt)}</span>
                      {i.comments > 0 && <span className="p-count"><MessageSquare size={10} />{i.comments}</span>}
                      {i.draft && <span>draft</span>}
                    </span>
                  </div>
                  <div className="row-meta">
                    {task ? (
                      <button type="button" className="p-chip mono" onClick={() => open({ kind: 'task', id: task.id })} title={`Linked task: ${task.title}`}>
                        {task.status === 'Done' ? '✓ ' : ''}{key(task.id)}
                      </button>
                    ) : (
                      <Button small variant="ghost" className="row-actions" icon={<Plus size={12} />} onClick={() => toTask(i)}>Task</Button>
                    )}
                  </div>
                </div>
              )
            })}
            {!issues.length && !o.error && <p className="p-hint">{term ? 'Nothing matches.' : view === 'prs' ? 'No open pull requests.' : 'No open issues.'}</p>}
          </div>
        )}
      </div>
    </div>
  )
}

