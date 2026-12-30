import { ArrowLeftRight, CircleDot, GitBranch, Github, GitCommitHorizontal, GitPullRequest, MessagesSquare, Tag, Workflow } from 'lucide-react'
import type { Project, Task } from '@devflow/core/model/schemas'
import type { UiPart } from '@devflow/kit/registry/parts'

const forms = () => import('./account/forms'), details = () => import('./details'), repos = () => import('./inRepo'), connect = () => import('./connect')
const same = (a: string, b: string | null | undefined) => a.toLowerCase() === b?.toLowerCase()
const linked = (task: Task, kind: string, project: Project | null) => task.links.some(l => l.kind === kind && (kind !== 'issue' || same(l.repo, project?.repo)))

export const githubUi: UiPart = {
  pages: {
    github: () => import('./account/AccountPage').then(m => m.AccountPage),
    add: () => import('./Add').then(m => m.AddPage),
  },
  commands: {
    'new.issue': () => repos().then(r => r.inRepo('New issue', (p, snap) => import('./forms').then(m => m.newIssue(p, snap)))),
    'new.pull': () => repos().then(r => r.inRepo('New pull request', (p, snap) => import('./NewPull').then(m => m.newPull(p, snap)), true)),
    'new.branch': () => repos().then(r => r.inRepo('New branch', (p, snap) => details().then(m => m.newBranch(p, snap)), true)),
    'new.tag': () => repos().then(r => r.inRepo('New tag', (p, snap) => details().then(m => m.newTag(p, { from: snap.defaultBranch ?? 'main' })), true)),
    'new.release': () => repos().then(r => r.inRepo('New release', (p, snap) => details().then(m => m.newRelease(p, snap)), true)),
    'new.repo': () => forms().then(m => m.newRepo()),
    'new.gist': () => forms().then(m => m.openGist()),
    'new.board': () => import('./account/board').then(m => m.newBoard()),
  },
  details: [
    { module: 'github.repos', project: true, param: 'pr', label: 'Pull request details', icon: GitPullRequest, load: () => import('./GitHubDetail').then(m => ({ id, projectId }) => <m.GitHubDetail projectId={projectId} kind="pr" number={Number(id)} />) },
    { module: 'github.repos', project: true, param: 'issue', label: 'Issue details', icon: CircleDot, load: () => import('./GitHubDetail').then(m => ({ id, projectId }) => <m.GitHubDetail projectId={projectId} kind="issue" number={Number(id)} />) },
    { module: 'github.repos', project: true, param: 'commit', label: 'Commit', icon: GitCommitHorizontal, load: () => details().then(m => ({ id, projectId }) => <m.CommitDetail projectId={projectId} sha={id} />) },
    { module: 'github.repos', project: true, param: 'compare', label: 'Compare', icon: ArrowLeftRight, load: () => details().then(m => ({ id, projectId }) => <m.CompareDetail projectId={projectId} spec={id} />) },
    { module: 'github.repos', project: true, param: 'run', label: 'Workflow run', icon: Workflow, load: () => import('./Actions').then(m => ({ id, projectId }) => <m.RunDetail projectId={projectId} id={Number(id)} />) },
    { module: 'github.repos', project: true, param: 'discussion', label: 'Discussion', icon: MessagesSquare, load: () => import('./Discussions').then(m => ({ id, projectId }) => <m.DiscussionDetail projectId={projectId} number={Number(id)} />) },
    { module: 'github.repos', project: true, param: 'release', label: 'Release', icon: Tag, load: () => details().then(m => ({ id, projectId }) => <m.ReleaseDetail projectId={projectId} tag={id} />) },
  ],
  homeSide: [{ module: 'github.repos', load: () => import('./Home').then(m => m.PullsCard) }],
  homeMore: [{ module: 'github.repos', load: () => import('./Home').then(m => m.GitHubCard) }],
  homeWide: [{ module: 'github.account', load: () => import('./Home').then(m => m.YourHeatmap) }],
  projectTabs: [{ module: 'github.repos', path: 'github', load: () => import('./GitHubTab').then(m => m.GitHubTab) }],
  projectHead: [{ module: 'github.repos', load: () => import('./RepoCard').then(m => m.ReadNow) }],
  projectAside: [{ module: 'github.repos', shown: p => !!p.repo, load: () => import('./RepoCard').then(m => m.RepoCard) }],
  projectActions: [{
    module: 'github.repos', value: 'repo', label: p => (p.repo ? 'Connect a different repo' : 'Connect a repo'), icon: p => (p.repo ? ArrowLeftRight : Github), offer: p => !p.repo,
    run: p => connect().then(m => m.connectRepo(p)),
  }],
  projectCode: [{ module: 'github.repos', load: () => connect().then(m => m.WhereTheCodeIs), made: (project, code, slug) => connect().then(m => m.projectMade(project, code, slug)) }],
  taskMenu: [{
    module: 'github.repos',
    items: (task, project) => (!project?.repo ? [] : [
      { value: 'branch', label: 'Create the branch on GitHub', icon: GitBranch, disabled: linked(task, 'branch', project) },
      { value: 'publish', label: linked(task, 'issue', project) ? 'Has an issue' : 'Open an issue from this…', icon: CircleDot, disabled: linked(task, 'issue', project) },
    ]),
    run: (value, task, project) => import('./TaskGitHub').then(m => (value === 'branch' ? m.makeBranch(task, project!) : m.publish(task))),
  }],
  taskFacts: [{ module: 'github.repos', load: () => import('./TaskGitHub').then(m => m.TaskGitHub) }],
  search: [{ module: 'github.repos', load: () => import('./search').then(m => m.repoEntries) }],
  online: [{ module: 'github.account', load: () => import('./search').then(m => m.githubSources()) }],
  searchMore: [{ module: 'github.account', id: 'all-github', label: term => `Search all of GitHub for “${term}”`, icon: Github, open: term => import('@devflow/kit/routing/router').then(m => m.navigate('github/search', { q: term })) }],
}
