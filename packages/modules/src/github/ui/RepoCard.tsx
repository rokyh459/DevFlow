import { ArrowLeftRight, CircleDot, ExternalLink, GitPullRequest, Github, MoreHorizontal, RefreshCw, Unplug, Workflow } from 'lucide-react'
import { refreshRepo } from '@devflow/core/github/automation'
import type { Project } from '@devflow/core/model/schemas'
import { ago, plural } from '@devflow/kit/data/format'
import { act, projectHref, useBusy, useSnapshot } from '@devflow/kit/data/hooks'
import { confirmAction } from '@devflow/kit/forms/FormDialog'
import { href } from '@devflow/kit/routing/router'
import { useCommands } from '@devflow/kit/shortcuts/shortcuts'
import { useUi } from '@devflow/kit/data/state'
import { SNAP } from '@devflow/kit/data/samples'
import { Avatar, Card, CardHeader, Ghost, IconButton, Menu } from '@devflow/ui'
import { ListItem } from '@devflow/kit/layout/lists'
import { isOn } from '@devflow/core/modules/flags'
import { connectRepo } from './connect'
import { useFreshRepo } from './fresh'

/** In the project's header: reads its repo now. */
export function ReadNow({ project }: { project: Project }) {
  const snap = useSnapshot(project.repo), [busy, run] = useBusy()
  useCommands({ 'project.refresh': project.repo ? async () => { await refreshRepo(project); useUi.getState().toast({ text: `Read ${project.repo} again` }) } : null }, !!project.repo && !project.deletedAt)
  if (!project.repo) return null
  return <IconButton small label={snap ? 'Check GitHub now' : 'Read the repo'} disabled={busy} onClick={() => run(() => refreshRepo(project))}><RefreshCw size={14} className={busy ? 'spin' : ''} /></IconButton>
}

/** The repo in short: what waits there, and the last thing that happened. */
export function RepoCard({ project }: { project: Project }) {
  const repo = project.repo!, read = useFreshRepo(project), update = (patch: Partial<Project>) => act('project.update', { id: project.id, ...patch }, { quiet: true })
  const snap = read ?? SNAP
  const failing = snap.pulls.some(p => p.state === 'open' && p.checks === 'failing')
  const commit = snap.commits[0]
  const pick = (v: string) => (v === 'open' ? window.open(`https://github.com/${repo}`, '_blank', 'noopener') : v === 'read' ? refreshRepo(project) : v === 'follow' ? update({ automation: !project.automation }) : v === 'change' ? connectRepo(project)
    : confirmAction(`Disconnect ${repo}?`, 'Tasks keep their links. Nothing changes on GitHub.', 'Disconnect', () => act('project.update', { id: project.id, repo: null })))
  return (
    <Card className="home-list repo-card">
      <CardHeader title={<><Github size={15} aria-hidden="true" /><span title={repo}>{repo.split('/')[1]}</span></>} actions={
        <Menu label="GitHub actions" placement="bottom-end" onPick={pick} items={[{ value: 'open', label: 'Open on GitHub', icon: <ExternalLink size={14} /> }, { value: 'read', label: 'Read the repo now', icon: <RefreshCw size={14} /> },
          ...(isOn('github.automation') ? [{ value: 'follow', label: 'Follow GitHub', icon: <Workflow size={14} />, checked: project.automation, hint: 'Moves tasks' }] : []), 'divider', { value: 'change', label: 'Connect a different repo…', icon: <ArrowLeftRight size={14} /> }, { value: 'disconnect', label: 'Disconnect repo…', icon: <Unplug size={14} />, danger: true }]}
          trigger={p => <IconButton small label="GitHub actions" {...p}><MoreHorizontal size={15} /></IconButton>} />} />
      {snap.error && <p className="notice amber">{snap.error}</p>}
      <Ghost on={!read}><div className="rows">
        <ListItem sign={<GitPullRequest size={16} />} tone={failing ? 'red' : undefined} title={plural(snap.openPulls, 'pull request')} sub={failing ? 'Checks failing' : undefined} label="Open the pull requests" to={href(projectHref(project, 'github'), { show: 'pulls' })} />
        <ListItem sign={<CircleDot size={16} />} title={plural(snap.openIssues, 'open issue')} label="Open the issues" to={href(projectHref(project, 'github'), { show: 'issues' })} />
        {commit && <ListItem sign={<Avatar login={commit.author && !commit.author.includes(' ') ? commit.author : null} name={commit.author ?? 'Someone'} />} title={commit.message.split('\n')[0]} sub={`${commit.author} · ${ago(commit.date)}`} label="Open the latest commit on GitHub" to={commit.url} />}
      </div></Ghost>
    </Card>
  )
}
