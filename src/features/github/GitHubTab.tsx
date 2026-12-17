import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ExternalLink, GitBranch, Plus, RefreshCw, TriangleAlert } from 'lucide-react'
import { refreshRepo } from '../../core/github/automation'
import { refreshDetails } from '../../core/github/details'
import type { RepoSnapshot } from '../../core/github/repo'
import type { Project } from '../../core/model/schemas'
import { ago, useNow } from '../../app/format'
import { repoAct, useBusy, useTasks } from '../../app/hooks'
import { openForm } from '../../app/FormDialog'
import { setParam, useRoute } from '../../app/router'
import { Button, EmptyState, IconButton, Segmented, Skeleton } from '../../ui'
import { connectRepo } from '../projects/NewProject'
import { useFreshRepo } from '../projects/Overview'
import { Readme } from './Readme'
import { Branches, Commits, Issues, Pulls, Releases } from './lists'
import { Summary } from './Summary'
import './github.css'

type View = 'summary' | 'pulls' | 'issues' | 'commits' | 'branches' | 'releases' | 'readme'
const VIEWS: View[] = ['summary', 'pulls', 'issues', 'commits', 'branches', 'releases', 'readme']

/** Reads the repo's details when they are missing or older than the snapshot. Says what went wrong, or null. */
function useDetails(snap: RepoSnapshot | null | undefined) {
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    if (!snap || (snap.details && snap.details.days !== undefined && snap.details.at >= snap.at)) return
    let live = true
    setProblem(null)
    refreshDetails(snap).catch(e => { if (live) setProblem((e as Error).message) })
    return () => { live = false }
  }, [snap?.repo, snap?.at])
  return problem
}

export function GitHubTab({ project }: { project: Project }) {
  const snap = useFreshRepo(project)
  const problem = useDetails(snap)
  const all = useTasks()
  const tasks = useMemo(() => all?.list.filter(t => t.projectId === project.id) ?? [], [all, project.id])
  const route = useRoute()
  const view = VIEWS.find(v => v === route.params.get('show')) ?? 'summary'
  const [busy, run] = useBusy()
  useNow(60_000)
  // On a narrow screen the views scroll: keep the open one in sight, also when a link leads to it.
  const views = useRef<HTMLDivElement>(null)
  const ready = !!snap
  useEffect(() => {
    const box = views.current, on = box?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (box && on) box.scrollTo({ left: on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2 })
  }, [view, ready])
  if (!project.repo) {
    return <EmptyState art="repo" title="No repo connected" actions={<Button variant="primary" icon={<GitBranch size={14} />} onClick={() => connectRepo(project)}>Connect a repo</Button>}>
      With a repo, its issues, pull requests, commits and checks show up here, and tasks move along with their branches.</EmptyState>
  }
  if (snap === undefined) return null
  if (!snap) return <Skeleton rows={6} />
  const details = snap.details
  const newIssue = () => openForm({
    title: 'New issue', description: `Opens on ${project.repo} right away.`, submitLabel: 'Open issue',
    fields: [{ key: 'title', label: 'Title', required: true }, { key: 'body', label: 'Description', type: 'textarea' }],
    onSubmit: async v => { if (!(await repoAct('issue.open', { projectId: project.id, title: v.title, body: v.body }))) return 'GitHub didn’t accept it.' },
  })
  const viewUrl = `${snap.url}${{ summary: '', pulls: '/pulls', issues: '/issues', commits: '/commits', branches: '/branches', releases: '/releases', readme: '#readme' }[view]}`
  // GitHub sends the latest of a long list: say so, or a search that finds nothing looks like an answer.
  const part = { commits: [snap.commits.length, details?.totalCommits], branches: [snap.branches.length, details?.totalBranches], releases: [details?.releases.length, details?.totalReleases] }[view as 'commits']
  const WHY: Record<string, string> = {
    'pull requests': 'Push a branch and open one on GitHub. It shows up here with its checks and review, and moves the task it names.',
    issues: 'Nothing is waiting on GitHub. A task can be published as an issue from its menu.',
    commits: 'Commits on the default branch show up here.', branches: 'Branches show up here as they are pushed.', releases: 'Releases published on GitHub show up here.',
  }
  const none = (what: string) => <EmptyState art="repo" title={`No ${what}`} actions={what === 'issues' && <Button variant="primary" icon={<Plus size={14} />} onClick={newIssue}>New issue</Button>}>{WHY[what]}</EmptyState>

  return (
    <div className="stack">
      {(snap.error || problem) && <p className="notice amber"><TriangleAlert size={15} /><span>{snap.error ? 'GitHub couldn’t be read just now, so this may be out of date.' : details ? 'Some of this may be out of date.' : 'GitHub didn’t answer everything, so some of it is missing here.'} {snap.error || problem}</span></p>}
      <div className="toolbar gh-oneline">
        <div ref={views} className="gh-views">
          <Segmented<View> size="s" label="Show" value={view} onChange={v => setParam('show', v)} options={[
            { value: 'summary', label: 'Summary' },
            { value: 'pulls', label: <>Pull requests{!!snap.openPulls && <span className="tab-count">{snap.openPulls}</span>}</> },
            { value: 'issues', label: <>Issues{!!snap.openIssues && <span className="tab-count">{snap.openIssues}</span>}</> },
            { value: 'commits', label: 'Commits' }, { value: 'branches', label: 'Branches' }, { value: 'releases', label: 'Releases' }, { value: 'readme', label: 'README' }]} />
        </div>
        {part && part[0] !== undefined && part[1] !== undefined && part[1] > part[0] && <span className="toolbar-note">{part[0]} of {part[1].toLocaleString()}</span>}
        <span className="page-spacer" />
        <IconButton small label={`Open ${snap.repo} on GitHub · checked ${ago(snap.at)}`} onClick={() => window.open(viewUrl, '_blank', 'noopener')}><ExternalLink size={14} /></IconButton>
      </div>

      {view === 'summary' ? <Summary project={project} tasks={tasks} snap={snap} failed={!!problem} />
        : view === 'pulls' ? (snap.pulls.length ? <Pulls items={snap.pulls} project={project} tasks={tasks} /> : none('pull requests'))
          : view === 'issues' ? (snap.issues.length ? <Issues items={snap.issues} project={project} tasks={tasks} actions={<Button small icon={<Plus size={14} />} onClick={newIssue}>New issue</Button>} /> : none('issues'))
            : view === 'commits' ? (snap.commits.length ? <Commits projectId={project.id} items={snap.commits} details={details} /> : none('commits'))
              : view === 'branches' ? (snap.branches.length ? <Branches projectId={project.id} snap={snap} /> : none('branches'))
                : view === 'releases' ? (details ? (details.releases.length ? <Releases projectId={project.id} items={details.releases} /> : none('releases')) : !problem ? <Skeleton rows={4} />
                  : <EmptyState art="repo" title="Releases couldn’t be read" actions={<Button icon={<RefreshCw size={14} />} loading={busy} onClick={() => run(() => refreshRepo(project).catch(() => {}))}>Try again</Button>}>They are still on GitHub; DevFlow just didn’t get an answer.</EmptyState>)
                  : <Readme repo={snap.repo} branch={snap.defaultBranch} isPrivate={snap.private} fallback={snap.readme} />}
    </div>
  )
}
