import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ExternalLink, GitBranch, Plus, RefreshCw, Rocket, Tag, TriangleAlert } from 'lucide-react'
import { refreshRepo } from '../../core/github/automation'
import { refreshDetails } from '../../core/github/details'
import type { RepoSnapshot } from '../../core/github/repo'
import type { Project } from '../../core/model/schemas'
import { ago, useNow } from '../../app/format'
import { useBusy, useTasks } from '../../app/hooks'
import { SNAP } from '../../app/samples'
import { setParam, useRoute } from '../../app/router'
import { keysNow, PageCommands } from '../../app/shortcuts'
import { Button, EmptyState, Ghost, IconButton, Segmented } from '../../ui'
import { connectRepo } from '../projects/NewProject'
import { useFreshRepo } from '../projects/Overview'
import { Branches, Issues, Pulls, Releases, Tags } from './lists'
import { Code } from './Code'
import { BranchPicker } from './BranchPicker'
import { CommitGraph } from './CommitGraph'
import { Insights } from './Insights'
import { BranchBanner } from './Summary'
import { Actions } from './Actions'
import { Labels } from './Labels'
import { newRelease } from './details'
import { newIssue as openNewIssue } from './forms'
import { newPull } from './NewPull'
import { Summary } from './Summary'
import { Discussions } from './Discussions'
import { Security } from './Security'
import { RepoSettings } from './RepoSettings'
import { RepoMenu } from './RepoMenu'
import './github.css'

type View = 'summary' | 'code' | 'commits' | 'pulls' | 'issues' | 'actions' | 'releases' | 'insights' | 'branches' | 'tags' | 'labels' | 'discussions' | 'security' | 'settings'
const VIEWS: View[] = ['summary', 'code', 'commits', 'pulls', 'issues', 'actions', 'releases', 'insights', 'branches', 'tags', 'labels', 'discussions', 'security', 'settings']
/** Views reached from another one: its tab stays lit. Old links to the README open the code, which shows it. */
const UNDER: Partial<Record<View, View>> = { tags: 'releases', labels: 'issues' }
const OLD: Record<string, View> = { readme: 'code' }
/** Views that show the branch picked at the top. */
const ON_BRANCH = new Set<View>(['summary', 'code', 'commits', 'pulls', 'actions', 'insights', 'branches', 'settings'])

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
  const asked = route.params.get('show') ?? ''
  const view = VIEWS.find(v => v === asked) ?? OLD[asked] ?? 'summary'
  const tab = UNDER[view] ?? view
  const [busy, run] = useBusy()
  useNow(60_000)
  // On a narrow screen the views scroll: keep the open one in sight, also when a link leads to it.
  const views = useRef<HTMLDivElement>(null)
  const toOpen = () => {
    const box = views.current, on = box?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (box && on) box.scrollTo({ left: on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2 })
  }
  useEffect(toOpen, [view])
  // The row itself comes only once the skeleton has gone.
  const viewsRow = useCallback((el: HTMLDivElement | null) => { views.current = el; toOpen() }, [])
  if (!project.repo) {
    return <EmptyState art="repo" title="No repo connected" actions={<Button variant="primary" icon={<GitBranch size={14} />} onClick={() => connectRepo(project)}>Connect a repo</Button>}>
      With a repo, its issues, pull requests, commits and checks show up here, and tasks move along with their branches.</EmptyState>
  }
  if (!snap) return <Ghost><GitHubTab project={project} /></Ghost>
  const details = snap.details
  const newIssue = () => void openNewIssue(project, snap)
  const branch = route.params.get('ref') || snap.defaultBranch || 'main'
  const onDefault = branch === snap.defaultBranch
  const releaseSwitch = <Segmented size="s" label="Show" value={view === 'tags' ? 'tags' : 'releases'} onChange={v => setParam('show', v)} options={[{ value: 'releases', label: 'Releases' }, { value: 'tags', label: 'Tags' }]} />
  const issueActions = <><Button small variant="ghost" icon={<Tag size={14} />} onClick={() => setParam('show', 'labels')}>Labels</Button><Button small icon={<Plus size={14} />} onClick={newIssue}>New issue</Button></>
  const viewUrl = `${snap.url}${{ summary: '', code: '', pulls: '/pulls', issues: '/issues', actions: '/actions', labels: '/labels', insights: '/graphs/contributors', commits: '/commits', branches: '/branches', tags: '/tags', releases: '/releases', discussions: '/discussions', security: '/security', settings: '/settings' }[view]}`
  const WHY: Record<string, string> = {
    'pull requests': 'Push a branch and open one here or on GitHub. It shows up with its checks and review, and moves the task it names.',
    issues: 'Nothing is waiting on GitHub. A task can be published as an issue from its menu.',
    commits: 'Commits on the default branch show up here.', branches: 'Branches show up here as they are pushed.', releases: 'Publish one from a branch: GitHub can write its notes from what was merged.',
  }
  const create: Record<string, React.ReactNode> = {
    issues: <Button variant="primary" icon={<Plus size={14} />} onClick={newIssue}>New issue</Button>,
    'pull requests': snap.canPush && snap.branches.length > 1 && <Button variant="primary" icon={<Plus size={14} />} onClick={() => newPull(project, snap, { head: branch })}>New pull request</Button>,
    releases: snap.canPush && snap.commits.length > 0 && <Button variant="primary" icon={<Rocket size={14} />} onClick={() => newRelease(project, snap)}>New release</Button>,
  }
  const none = (what: string) => <EmptyState art="repo" title={`No ${what}`} actions={create[what]}>{WHY[what]}</EmptyState>

  return (
    <Ghost on={false}><div className="stack gh-tab">
      <PageCommands runs={{ ...Object.fromEntries(VIEWS.map(v => [`repo.${v}`, (v !== 'settings' || snap.canPush) && (() => setParam('show', v === 'summary' ? null : v))])), 'repo.open': () => void window.open(viewUrl, '_blank', 'noopener') }} />
      {(snap.error || problem) && <p className="notice amber"><TriangleAlert size={15} /><span>{snap.error ? 'GitHub couldn’t be read just now, so this may be out of date.' : details ? 'Some of this may be out of date.' : 'GitHub didn’t answer everything, so some of it is missing here.'} {snap.error || problem}</span></p>}
      <div className="toolbar gh-oneline">
        <span className={`gh-branch-pick${ON_BRANCH.has(view) ? '' : ' off'}`} title={ON_BRANCH.has(view) ? undefined : 'This view is the same on every branch'}>
          <BranchPicker snap={snap} value={branch} withTags={false} label="Branch" onChange={r => setParam('ref', r === snap.defaultBranch ? null : r)} />
          <IconButton small label={`All ${snap.branches.length} branches`} aria-pressed={view === 'branches'} onClick={() => setParam('show', view === 'branches' ? 'code' : 'branches')}><GitBranch size={14} /></IconButton>
        </span>
        <div ref={viewsRow} className="gh-views">
          <Segmented<View> size="s" label="Show" value={tab} onChange={v => setParam('show', v === 'summary' ? null : v)} options={[
            { value: 'summary', label: 'Overview' },
            { value: 'code', label: 'Code' },
            { value: 'commits', label: 'Commits' },
            { value: 'pulls', label: <>Pull requests{!!snap.openPulls && <span className="tab-count">{snap.openPulls}</span>}</> },
            { value: 'issues', label: <>Issues{!!snap.openIssues && <span className="tab-count">{snap.openIssues}</span>}</> },
            { value: 'actions', label: 'Actions' },
            { value: 'releases', label: 'Releases' },
            { value: 'discussions', label: 'Discussions' },
            { value: 'security', label: 'Security' },
            { value: 'insights', label: 'Insights' },
            ...(snap.canPush ? [{ value: 'settings' as const, label: 'Settings' }] : [])]} />
        </div>
        <span className="page-spacer" />
        <IconButton small label={`Open ${snap.repo} on GitHub · checked ${ago(snap.at)}`} shortcut={keysNow('repo.open')} onClick={() => window.open(viewUrl, '_blank', 'noopener')}><ExternalLink size={14} /></IconButton>
        <RepoMenu repo={snap.repo} />
      </div>
      {!['branches', 'discussions', 'security', 'settings'].includes(view) && <BranchBanner project={project} snap={snap} branch={branch} />}

      {view === 'summary' ? <Summary project={project} tasks={tasks} snap={snap} failed={!!problem} />
        : view === 'code' ? <Code project={project} snap={snap} />
          : view === 'commits' ? <CommitGraph snap={snap} branch={branch} details={details} />
            : view === 'pulls' ? (snap.pulls.length ? <Pulls items={snap.pulls} project={project} tasks={tasks} snap={snap} branch={branch} /> : none('pull requests'))
              : view === 'issues' ? (snap.issues.length ? <Issues items={snap.issues} project={project} tasks={tasks} snap={snap} actions={issueActions} /> : none('issues'))
                : view === 'labels' ? <Labels project={project} snap={snap} />
                  : view === 'actions' ? <Actions project={project} snap={snap} branch={onDefault ? undefined : branch} />
                    : view === 'insights' ? <Insights snap={snap} branch={branch} />
                      : view === 'discussions' ? <Discussions project={project} snap={snap} /> : view === 'security' ? <Security project={project} snap={snap} /> : view === 'settings' ? <RepoSettings key={branch} project={project} snap={snap} branch={branch} />
                      : view === 'branches' ? (snap.branches.length ? <Branches project={project} snap={snap} /> : none('branches'))
                        : view === 'tags' ? <Tags project={project} snap={snap} releases={details?.releases ?? []} lead={releaseSwitch} />
                          : !details && problem ? <EmptyState art="repo" title="Releases couldn’t be read" actions={<Button icon={<RefreshCw size={14} />} loading={busy} onClick={() => run(() => refreshRepo(project).catch(() => {}))}>Try again</Button>}>They are still on GitHub; DevFlow just didn’t get an answer.</EmptyState>
                            : <Ghost on={!details}>{details && !details.releases.length ? none('releases') : <Releases project={project} snap={snap} items={(details ?? SNAP.details!).releases} total={details?.totalReleases ?? 0} lead={releaseSwitch} />}</Ghost>}
    </div></Ghost>
  )
}
