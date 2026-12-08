import React, { useEffect, useMemo, useState } from 'react'
import {
  CircleDot, ExternalLink, GitBranch, GitCommit, GitPullRequest, Github, Link2, Plus, RefreshCw, Unlink, MessageSquare,
} from 'lucide-react'
import type { Project, Task } from '../../core/model/schemas'
import { overview, type IssueSummary, type RepoOverview } from '../../core/github/code'
import { Page, ago, useAuth } from '../../app/Shell'
import { act, useRecords, useWorkspace } from '../../app/hooks'
import { href, setParam, useRoute } from '../../app/router'
import { openForm, confirmAction } from '../../app/FormDialog'
import { displayKey } from '../../core/model/ids'
import { Avatar, Button, EmptyState, IconButton, Pill, SearchField, Segmented, Select, Skeleton } from '../../ui'

export interface LinkedRepo {
  fullName: string
  project: Project | null
  /** The repository record, when the link was made from Repositories (not just set on a project). */
  recordId: string | null
}

/** Every GitHub repo linked to this workspace: repository records plus repos set on projects. */
export function useLinkedRepos(): LinkedRepo[] | undefined {
  const records = useRecords('repository')
  const projects = useRecords('project')
  return useMemo(() => {
    if (!records || !projects) return undefined
    const byName = new Map<string, LinkedRepo>()
    for (const r of records) {
      byName.set(r.fullName.toLowerCase(), { fullName: r.fullName, project: projects.find(p => p.id === r.projectId) ?? null, recordId: r.id })
    }
    for (const p of projects) {
      if (!p.repoFullName) continue
      const key = p.repoFullName.toLowerCase()
      const existing = byName.get(key)
      if (existing) existing.project ??= p
      else byName.set(key, { fullName: p.repoFullName, project: p, recordId: null })
    }
    return [...byName.values()].sort((a, b) => a.fullName.localeCompare(b.fullName))
  }, [records, projects])
}

function useOverview(repos: LinkedRepo[] | undefined) {
  const [data, setData] = useState<RepoOverview[] | null>(null)
  const [loading, setLoading] = useState(false)
  const names = repos?.map(r => r.fullName).join(',') ?? ''
  const load = async (fresh = false) => {
    if (!repos) return
    setLoading(true)
    setData(await overview(repos.map(r => r.fullName), fresh))
    setLoading(false)
  }
  useEffect(() => { load() }, [names]) // eslint-disable-line react-hooks/exhaustive-deps
  return { data, loading, refresh: () => load(true) }
}

const parseRepo = (input: string) => /(?:github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(input.trim())?.[1] ?? null

export function linkRepo(projects: Project[]) {
  openForm({
    title: 'Link a GitHub repo',
    description: 'DevFlow shows its open issues, pull requests and commits, and lets you turn issues into tasks. '
      + 'Private repos need your token to have read access (Settings → GitHub account).',
    fields: [
      { key: 'repo', label: 'Repository', placeholder: 'owner/repo or a github.com URL', required: true },
      { key: 'projectId', label: 'Project', type: 'select', options: [{ value: '', label: 'No project' }, ...projects.map(p => ({ value: p.id, label: p.name }))] },
    ],
    submitLabel: 'Link repo',
    onSubmit: async ({ repo, projectId }) => {
      const fullName = parseRepo(repo)
      if (!fullName) return 'Use the form owner/repo'
      await act('repository.create', { fullName, projectId: projectId || null }, { quiet: true })
      const project = projects.find(p => p.id === projectId)
      if (project && !project.repoFullName) await act('project.update', { id: project.id, repoFullName: fullName }, { quiet: true })
    },
  })
}

function unlink(repo: LinkedRepo) {
  confirmAction(`Unlink ${repo.fullName}?`, 'Its issues and commits stop showing in DevFlow. Nothing changes on GitHub, and tasks keep their links.', 'Unlink', async () => {
    if (repo.recordId) await act('repository.delete', { id: repo.recordId }, { quiet: true })
    if (repo.project?.repoFullName?.toLowerCase() === repo.fullName.toLowerCase()) {
      await act('project.update', { id: repo.project.id, repoFullName: null }, { quiet: true })
    }
  })
}

function NoToken() {
  const auth = useAuth()
  if (auth) return null
  return (
    <p className="notice">
      <Github size={15} />
      <span>Only public repos show without a GitHub token, with a low rate limit. <a href={href('settings')}>Connect GitHub</a> to see private repos.</span>
    </p>
  )
}

/** Repositories: every linked code repo, with open work and recent commits across all of them. */
export function Repositories() {
  const repos = useLinkedRepos()
  const projects = useRecords('project') ?? []
  const { data, loading, refresh } = useOverview(repos)
  const commits = (data ?? []).flatMap(d => d.commits).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30)
  const multi = (repos?.length ?? 0) > 1

  return (
    <Page title="Repositories" subtitle="GitHub repos linked to this workspace, and what’s happening in them."
      actions={<>
        {!!repos?.length && <IconButton label="Refresh from GitHub" onClick={refresh}><RefreshCw size={15} className={loading ? 'spin' : ''} /></IconButton>}
        {!!repos?.length && <Button variant="primary" icon={<Link2 size={14} />} onClick={() => linkRepo(projects)}>Link repo</Button>}
      </>}>
      <NoToken />
      {!repos ? <Skeleton /> : !repos.length ? (
        <EmptyState icon={<GitBranch size={18} />} title="No repos linked yet"
          actions={<Button variant="primary" icon={<Link2 size={14} />} onClick={() => linkRepo(projects)}>Link a repo</Button>}>
          Link your project’s GitHub repos to track their issues and pull requests next to your tasks, and see commits as they land.
        </EmptyState>
      ) : (
        <>
          <div className="rows repo-rows">
            {repos.map(r => {
              const o = data?.find(d => d.repo === r.fullName)
              const prs = o?.issues.filter(i => i.isPr).length ?? 0
              const issues = (o?.issues.length ?? 0) - prs
              const last = o?.commits[0]
              return (
                <div key={r.fullName} className="row repo-row">
                  <a className="row-open" href={href('issues', { repo: r.fullName })} aria-label={`Open issues and PRs of ${r.fullName}`} />
                  <Github size={15} className="faint" />
                  <div className="row-main repo-main">
                    <span className="row-title mono">{r.fullName}</span>
                    <span className="repo-sub">
                      {r.project ? <a href={href(`projects/${r.project.id}/repo`)}>{r.project.name}</a> : <span className="faint">No project</span>}
                      {last && <span className="faint"> · last commit {ago(last.date)}{last.author ? ` by ${last.author}` : ''}</span>}
                    </span>
                  </div>
                  <div className="row-meta">
                    {o?.error ? <Pill tone={/limit/i.test(o.error) ? 'amber' : 'red'} title={o.error}>{/limit/i.test(o.error) ? 'Rate limited' : /not found|404/i.test(o.error) ? 'Not found' : 'Can’t read'}</Pill> : !o ? <span className="faint">…</span> : (
                      <>
                        <span className="repo-count" title="Open issues"><CircleDot size={13} />{issues}</span>
                        <span className="repo-count" title="Open pull requests"><GitPullRequest size={13} />{prs}</span>
                      </>
                    )}
                    <IconButton small label={`Open ${r.fullName} on GitHub`} onClick={() => window.open(`https://github.com/${r.fullName}`, '_blank', 'noreferrer')}><ExternalLink size={13} /></IconButton>
                    <IconButton small label={`Unlink ${r.fullName}`} onClick={() => unlink(r)}><Unlink size={13} /></IconButton>
                  </div>
                </div>
              )
            })}
          </div>

          <section className="section">
            <div className="section-head"><h2>Recent commits</h2></div>
            {!data ? <Skeleton rows={6} /> : commits.length ? (
              <div className="rows">
                {commits.map(c => (
                  <div key={`${c.repo}${c.sha}`} className="row">
                    <a className="row-open" href={c.url} target="_blank" rel="noreferrer" aria-label={`Open commit ${c.sha.slice(0, 7)} on GitHub`} />
                    <GitCommit size={14} className="faint" />
                    <div className="row-main"><span className="row-title">{c.message}</span></div>
                    <div className="row-meta">
                      {multi && <span className="mono hide-narrow">{c.repo.split('/')[1]}</span>}
                      {c.author && <span className="hide-narrow">{c.author}</span>}
                      <span className="key">{c.sha.slice(0, 7)}</span>
                      <span>{ago(c.date)}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : <p className="muted">No commits yet.</p>}
          </section>
        </>
      )}
    </Page>
  )
}

type Kind = 'all' | 'issues' | 'prs'

/** Issues & PRs: one tracker across every linked repo, tied to DevFlow tasks. */
export function IssuesPage() {
  const repos = useLinkedRepos()
  const projects = useRecords('project') ?? []
  const tasks = useRecords('task')
  const workspace = useWorkspace()
  const auth = useAuth()
  const { data, loading, refresh } = useOverview(repos)
  // The repo filter lives in the URL (#/issues?repo=owner/name), so Repositories can link straight to it.
  const repo = useRoute().params.get('repo')
  const setRepo = (v: string | null) => setParam('repo', v)
  const [kind, setKind] = useState<Kind>('all')
  const [mine, setMine] = useState(false)
  const [search, setSearch] = useState('')

  // Which task each issue is linked to: links look like owner/repo#12.
  const taskFor = useMemo(() => {
    const map = new Map<string, Task>()
    for (const t of tasks ?? []) for (const l of t.links) map.set(l.toLowerCase(), t)
    return map
  }, [tasks])

  const q = search.trim().toLowerCase().replace(/^#/, '')
  const items = (data ?? []).flatMap(d => d.issues)
    .filter(i => !repo || i.repo === repo)
    .filter(i => kind === 'all' || (kind === 'prs' ? i.isPr : !i.isPr))
    .filter(i => !mine || (auth && (i.assignees.includes(auth.login) || i.author === auth.login)))
    .filter(i => !q || String(i.number).startsWith(q) || i.title.toLowerCase().includes(q) || i.labels.some(l => l.toLowerCase().includes(q)))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const errors = (data ?? []).filter(d => d.error)

  const toTask = (i: IssueSummary) => {
    const projectId = repos?.find(r => r.fullName === i.repo)?.project?.id ?? null
    return act('task.create', {
      title: i.title, projectId, links: [`${i.repo}#${i.number}`],
      assignees: auth && i.assignees.includes(auth.login) ? [auth.login] : [],
    })
  }

  return (
    <Page title="Issues & PRs" subtitle="Open issues and pull requests from every linked repo. Turn any of them into a task."
      actions={<>
        {!!repos?.length && <IconButton label="Refresh from GitHub" onClick={refresh}><RefreshCw size={15} className={loading ? 'spin' : ''} /></IconButton>}
        {!!repos?.length && <Button variant="primary" icon={<Link2 size={14} />} onClick={() => linkRepo(projects)}>Link repo</Button>}
      </>}>
      <NoToken />
      {!repos ? <Skeleton /> : !repos.length ? (
        <EmptyState icon={<CircleDot size={18} />} title="Link a repo to track its issues"
          actions={<Button variant="primary" icon={<Link2 size={14} />} onClick={() => linkRepo(projects)}>Link a repo</Button>}>
          DevFlow lists open issues and pull requests from your linked GitHub repos here, shows which ones already have a task, and turns the rest into tasks in one click.
        </EmptyState>
      ) : (
        <>
          <div className="filters">
            <Segmented<Kind> label="Show" value={kind} onChange={setKind}
              options={[{ value: 'all', label: 'All' }, { value: 'issues', label: 'Issues' }, { value: 'prs', label: 'Pull requests' }]} />
            {repos.length > 1 && <Select label="Repository" className="compact" value={repo} allowEmpty="All repos" options={repos.map(r => r.fullName)} onChange={setRepo} />}
            {auth && (
              <label className="check-label">
                <input type="checkbox" checked={mine} onChange={e => setMine(e.target.checked)} /> Mine
              </label>
            )}
            <SearchField wrapperClassName="filter-search" value={search} onChange={setSearch} placeholder="Filter by title, #number or label" aria-label="Filter issues" />
          </div>
          {errors.map(e => <p key={e.repo} className="notice red"><span><strong className="mono">{e.repo}</strong>: {e.error}</span></p>)}
          {!data ? <Skeleton rows={6} /> : items.length ? (
            <div className="rows" role="list">
              {items.map(i => {
                const task = taskFor.get(`${i.repo}#${i.number}`.toLowerCase())
                return (
                  <div key={`${i.repo}#${i.number}`} role="listitem" className="row issue-row">
                    <a className="row-open" href={i.url} target="_blank" rel="noreferrer" aria-label={`Open ${i.isPr ? 'pull request' : 'issue'} #${i.number} ${i.title} on GitHub`} />
                    {i.isPr ? <GitPullRequest size={14} className="issue-icon" /> : <CircleDot size={14} className="issue-icon" />}
                    <div className="row-main repo-main">
                      <span className="row-title">{i.title}</span>
                      <span className="repo-sub faint">
                        <span className="mono">{repos.length > 1 ? i.repo.split('/')[1] : ''}#{i.number}</span>
                        {i.author && <> · {i.author}</>} · updated {ago(i.updatedAt)}
                      </span>
                    </div>
                    <div className="row-meta">
                      {i.draft && <Pill>Draft</Pill>}
                      {i.labels.slice(0, 2).map(l => <span key={l} className="hide-narrow"><Pill outline>{l}</Pill></span>)}
                      {i.comments > 0 && <span className="repo-count hide-narrow" title="Comments"><MessageSquare size={12} />{i.comments}</span>}
                      {i.assignees.slice(0, 2).map(a => <Avatar key={a} login={a} />)}
                      {task ? (
                        <button type="button" className="pill outline task-link" onClick={() => setParam('task', task.id)}
                          title={`Linked to task “${task.title}”`}>
                          {task.status === 'Done' ? '✓ ' : ''}{displayKey(workspace?.key, task.id)}
                        </button>
                      ) : (
                        <Button small className="row-actions" icon={<Plus size={12} />} onClick={() => toTask(i)}>Task</Button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          ) : errors.length === data.length ? null
            : <p className="muted">{q || mine || kind !== 'all' || repo ? 'Nothing matches these filters.' : 'No open issues or pull requests.'}</p>}
        </>
      )}
    </Page>
  )
}
