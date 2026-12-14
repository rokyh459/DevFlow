import React, { useMemo, useState } from 'react'
import {
  CircleDot, Copy, ExternalLink, GitBranch, GitCommit, GitPullRequest, Github, Link2, ListPlus, MoreHorizontal, Plus, RefreshCw, Unlink, MessageSquare,
} from 'lucide-react'
import type { Project, Task } from '../../core/model/schemas'
import type { IssueSummary } from '../../core/github/code'
import { parseRepoInput, useLinkedRepos, useRepoOverview, type LinkedRepo } from '../../app/repos'
import { Page, ago, useAuth } from '../../app/Shell'
import { act, actMany, useRecords, useWorkspace } from '../../app/hooks'
import { href, setParam, useRoute } from '../../app/router'
import { openForm, confirmAction } from '../../app/FormDialog'
import { displayKey } from '../../core/model/ids'
import { Avatar, Button, DataTable, EmptyState, IconButton, Menu, Pill, Skeleton, type TableColumn, type TableFilter } from '../../ui'
import { useUi } from '../../app/state'

export { useLinkedRepos, type LinkedRepo }
const useOverview = useRepoOverview
const parseRepo = parseRepoInput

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

const issueId = (i: IssueSummary) => `${i.repo}#${i.number}`

/** Issues & PRs: one tracker across every linked repo, tied to DevFlow tasks. */
export function IssuesPage() {
  const repos = useLinkedRepos()
  const projects = useRecords('project') ?? []
  const tasks = useRecords('task')
  const workspace = useWorkspace()
  const auth = useAuth()
  const { data, loading, refresh } = useOverview(repos)
  // A repo picked in the URL (#/issues?repo=owner/name) starts the table filtered to it: Repositories links here.
  const repo = useRoute().params.get('repo')

  // Which task each issue is linked to: links look like owner/repo#12.
  const taskFor = useMemo(() => {
    const map = new Map<string, Task>()
    for (const t of tasks ?? []) for (const l of t.links) map.set(l.toLowerCase(), t)
    return map
  }, [tasks])
  const linked = (i: IssueSummary) => taskFor.get(issueId(i).toLowerCase())

  const items = useMemo(() => (data ?? []).flatMap(d => d.issues), [data])
  const errors = (data ?? []).filter(d => d.error)
  const multi = (repos?.length ?? 0) > 1

  const toTask = (i: IssueSummary) => ({
    title: i.title, projectId: repos?.find(r => r.fullName === i.repo)?.project?.id ?? null, links: [issueId(i)],
    assignees: auth && i.assignees.includes(auth.login) ? [auth.login] : [],
  })

  const columns = useMemo<TableColumn<IssueSummary>[]>(() => [
    {
      id: 'title', header: 'Title', card: 'title', hideable: false, sortValue: i => i.title, searchValue: i => `${i.title} #${i.number} ${i.number} ${i.labels.join(' ')}`,
      cell: i => (
        <span className="cell-title">
          {i.isPr ? <GitPullRequest size={14} className="issue-icon" aria-label="Pull request" /> : <CircleDot size={14} className="issue-icon" aria-label="Issue" />}
          <span>{i.title}</span>
          {i.draft && <Pill>Draft</Pill>}
        </span>
      ),
    },
    { id: 'number', header: 'Number', width: '7rem', card: 'subtitle', cell: i => <span className="key">{multi ? i.repo.split('/')[1] : ''}#{i.number}</span>, sortValue: i => i.number, exportValue: i => issueId(i) },
    ...(multi ? [{ id: 'repo', header: 'Repository', hiddenByDefault: true, cell: (i: IssueSummary) => <span className="mono">{i.repo}</span>, sortValue: (i: IssueSummary) => i.repo }] : []),
    {
      id: 'labels', header: 'Labels', searchValue: i => i.labels.join(' '), exportValue: i => i.labels.join(', '),
      cell: i => i.labels.length ? <span className="cell-tags">{i.labels.slice(0, 3).map(l => <Pill key={l} outline>{l}</Pill>)}{i.labels.length > 3 && <span className="faint">+{i.labels.length - 3}</span>}</span> : <span className="faint">—</span>,
    },
    { id: 'author', header: 'Author', width: '8rem', hiddenByDefault: true, cell: i => i.author ?? <span className="faint">—</span>, sortValue: i => i.author },
    { id: 'assignees', header: 'Assignees', width: '6.5rem', searchValue: i => i.assignees.join(' '), exportValue: i => i.assignees.join(', '),
      cell: i => i.assignees.length ? <span className="avatars">{i.assignees.slice(0, 3).map(a => <Avatar key={a} login={a} />)}</span> : <span className="faint">—</span> },
    { id: 'comments', header: 'Comments', width: '6.5rem', align: 'end', cell: i => (i.comments ? <span className="cell-icon"><MessageSquare size={12} aria-hidden="true" />{i.comments}</span> : <span className="faint">0</span>), sortValue: i => i.comments },
    { id: 'updated', header: 'Updated', width: '7rem', align: 'end', cell: i => <span className="muted">{ago(i.updatedAt)}</span>, sortValue: i => i.updatedAt, exportValue: i => i.updatedAt },
    {
      id: 'task', header: 'Task', width: '7rem', sortValue: i => (linked(i) ? displayKey(workspace?.key, linked(i)!.id) : null), exportValue: i => (linked(i) ? displayKey(workspace?.key, linked(i)!.id) : ''),
      cell: i => {
        const task = linked(i)
        return task ? (
          <button type="button" className="pill outline task-link" onClick={() => setParam('task', task.id)} title={`Linked to task “${task.title}”`}>
            {task.status === 'Done' ? '✓ ' : ''}{displayKey(workspace?.key, task.id)}
          </button>
        ) : <Button small icon={<Plus size={12} />} onClick={() => act('task.create', toTask(i))}>Task</Button>
      },
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [multi, taskFor, workspace, repos, auth])

  const filters = useMemo<TableFilter<IssueSummary>[]>(() => {
    const labels = [...new Set(items.flatMap(i => i.labels))].sort()
    return [
      { id: 'type', label: 'Type', options: [{ value: 'issue', label: 'Issues' }, { value: 'pr', label: 'Pull requests' }], value: i => (i.isPr ? 'pr' : 'issue') },
      ...(multi ? [{ id: 'repo', label: 'Repository', options: (repos ?? []).map(r => ({ value: r.fullName, label: r.fullName })), value: (i: IssueSummary) => i.repo }] : []),
      ...(auth ? [{
        id: 'mine', label: 'Involves', options: [{ value: 'assigned', label: 'Assigned to me' }, { value: 'authored', label: 'Opened by me' }],
        value: (i: IssueSummary) => [...(i.assignees.includes(auth.login) ? ['assigned'] : []), ...(i.author === auth.login ? ['authored'] : [])],
      }] : []),
      ...(labels.length ? [{ id: 'labels', label: 'Labels', options: labels.map(l => ({ value: l, label: l })), value: (i: IssueSummary) => i.labels }] : []),
      { id: 'task', label: 'Task', options: [{ value: 'linked', label: 'Has a task' }, { value: 'none', label: 'No task yet' }], value: i => (linked(i) ? 'linked' : 'none') },
    ]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, multi, repos, auth, taskFor])

  return (
    <Page title="Issues & PRs" subtitle="Open issues and pull requests from every linked repo. Turn any of them into a task."
      actions={!!repos?.length && <Button variant="primary" icon={<Link2 size={14} />} onClick={() => linkRepo(projects)}>Link repo</Button>}>
      <NoToken />
      {!repos ? <Skeleton /> : !repos.length ? (
        <EmptyState icon={<CircleDot size={18} />} title="Link a repo to track its issues"
          actions={<Button variant="primary" icon={<Link2 size={14} />} onClick={() => linkRepo(projects)}>Link a repo</Button>}>
          DevFlow lists open issues and pull requests from your linked GitHub repos here, shows which ones already have a task, and turns the rest into tasks in one click.
        </EmptyState>
      ) : (
        <>
          {errors.map(e => <p key={e.repo} className="notice red"><span><strong className="mono">{e.repo}</strong>: {e.error}</span></p>)}
          <DataTable<IssueSummary>
            label="Issues and pull requests" noun={['item', 'items']} data={items} getRowId={issueId}
            loading={!data} onReload={refresh} reloading={!!data && loading}
            columns={columns} filters={filters} searchPlaceholder="Search title, #number or label…"
            defaultState={{ sort: { id: 'updated', direction: 'desc' }, filters: repo && multi ? { repo: [repo] } : {} }}
            onStateChange={st => { const r = st.filters.repo ?? []; if (multi) queueMicrotask(() => setParam('repo', r.length === 1 ? r[0] : null)) }}
            persistKey="issues" exportName="issues"
            onRowOpen={i => window.open(i.url, '_blank', 'noreferrer')}
            rowActions={i => (
              <Menu<string> label={`Actions for #${i.number}`} placement="bottom-end"
                onPick={v => {
                  if (v === 'github') window.open(i.url, '_blank', 'noreferrer')
                  else if (v === 'copy') navigator.clipboard.writeText(i.url).then(() => useUi.getState().toast({ text: 'Link copied' }))
                  else if (v === 'task') { const t = linked(i); if (t) setParam('task', t.id); else act('task.create', toTask(i)) }
                }}
                items={[
                  { value: 'github', label: 'Open on GitHub', icon: <ExternalLink size={14} /> },
                  { value: 'copy', label: 'Copy link', icon: <Copy size={14} /> },
                  'divider',
                  linked(i) ? { value: 'task', label: 'Open linked task', icon: <ListPlus size={14} /> } : { value: 'task', label: 'Turn into a task', icon: <Plus size={14} /> },
                ]}
                trigger={t => <IconButton small label="Actions" {...t}><MoreHorizontal size={16} /></IconButton>} />
            )}
            bulkActions={() => [{
              id: 'tasks', label: 'Turn into tasks', icon: <ListPlus size={15} />,
              run: (list, clear) => {
                const fresh = list.filter(i => !linked(i))
                if (!fresh.length) return useUi.getState().toast({ text: 'Those already have tasks' })
                actMany('task.create', fresh.map(toTask), 'Created {n} tasks')
                clear()
              },
            }]}
            empty={{ icon: <CircleDot size={20} />, title: 'No open issues or pull requests', body: 'Nothing open in the linked repos right now.' }}
          />
        </>
      )}
    </Page>
  )
}
