import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CircleCheck, CircleDot, Eye, GitCommitHorizontal, GitMerge, GitPullRequest, GitPullRequestClosed, type LucideIcon } from 'lucide-react'
import { allTime, cachedContributions, refreshContributions } from '@devflow/core/github/contributions'
import { githubEvents, type GitHubEvent } from '@devflow/core/github/feed'
import type { RepoSnapshot } from '@devflow/core/github/repo'
import type { Project } from '@devflow/core/model/schemas'
import { ago, useAuth } from '@devflow/kit/data/format'
import { projectHref } from '@devflow/kit/data/hooks'
import { href } from '@devflow/kit/routing/router'
import { Button, ButtonLink, Card, CardHeader, Ghost, Pill, useGhosted } from '@devflow/ui'
import { Heatmap, HeatStats } from '@devflow/kit/layout/Heatmap'
import { PullIcon } from './rows'
import { FEED, FeedCard, ListCard, ListItem } from '@devflow/kit/layout/lists'

/** A year of nothing, for the card's shape while the first year is read. */
const emptyYear = () => Array.from({ length: 366 }, (_, i) => ({ date: new Date(Date.now() - (365 - i) * 864e5).toISOString().slice(0, 10), count: 0, level: 0 as const }))
const PARTS = [[GitCommitHorizontal, 'Commits', 'commits'], [GitPullRequest, 'Pull requests', 'pulls'], [Eye, 'Reviews', 'reviews'], [CircleDot, 'Issues', 'issues']] as const

/** Everything the person did on GitHub, a square a day. */
export function HeatmapCard({ login }: { login: string }) {
  const data = useLiveQuery(() => cachedContributions(login), [login])
  const [error, setError] = useState<string | null>(null)
  const read = (maxAge?: number) => { setError(null); refreshContributions(login, maxAge).catch(e => setError((e as Error).message)) }
  const ghosted = useGhosted()
  useEffect(() => { if (!ghosted) read() }, [login])
  const all = useMemo(() => data && allTime(data), [data])
  return (
    <Card className="home-heat">
      <CardHeader title="Your GitHub contributions" description={data && all ? [all.complete && `${all.total.toLocaleString()} since ${all.days[0]?.date.slice(0, 4)}`, `${data.total.toLocaleString()} in the last year`, `read ${ago(data.at)}`].filter(Boolean).join(' · ') : error ? 'It couldn’t be read' : 'Reading GitHub…'}
        actions={<ButtonLink size="s" variant="quiet" href={`https://github.com/${login}`} target="_blank" rel="noreferrer">Open profile</ButtonLink>} />
      {(!data || !all) && error ? <p className="notice amber"><span style={{ flex: 1 }}>{error}</span><Button small onClick={() => read(0)}>Try again</Button></p> : <Ghost on={!data || !all}>{!data || !all ? <><Heatmap days={emptyYear()} noun="contribution" /><HeatStats days={emptyYear()} whole={false} more={PARTS.map(([icon, label]) => ({ icon, label, value: '000', hint: 'In the last year' }))} /></> : <>
        <Heatmap days={all.days} noun="contribution" />
        <HeatStats days={all.days} whole more={PARTS
          .filter(([, , key]) => all[key]).map(([icon, label, key]) => ({ icon, label, value: all[key].toLocaleString(), hint: all.complete ? `${data[key].toLocaleString()} in the last year` : 'In the last year' }))} />
        {error && <p className="notice amber">{all.complete ? `${error} This is what was read ${ago(data.at)}.` : `Earlier years couldn’t be read. ${error}`}</p>}
      </>}</Ghost>}
    </Card>
  )
}

const KIND: Record<GitHubEvent['kind'], { icon: LucideIcon; tone: string; text: string }> = {
  commit: { icon: GitCommitHorizontal, tone: '', text: 'Commit' },
  'pull-opened': { icon: GitPullRequest, tone: 'open', text: 'Pull request opened' }, 'pull-merged': { icon: GitMerge, tone: 'merged', text: 'Pull request merged' }, 'pull-closed': { icon: GitPullRequestClosed, tone: 'closed', text: 'Pull request closed' },
  'issue-opened': { icon: CircleDot, tone: 'open', text: 'Issue opened' }, 'issue-closed': { icon: CircleCheck, tone: 'merged', text: 'Issue closed' },
}

/** What happened in the active projects' repos. */
export function GitHubCard({ projects, repos }: { projects: Project[]; repos: RepoSnapshot[] }) {
  const byRepo = new Map(projects.filter(p => p.repo).map(p => [p.repo!.toLowerCase(), p]))
  const events = githubEvents(repos.filter(r => byRepo.has(r.repo.toLowerCase())), FEED)
  if (!events.length) return null
  return (
    <FeedCard title="GitHub activity">
      {events.map(e => {
        const { icon: Icon, tone, text } = KIND[e.kind], project = byRepo.get(e.repo.toLowerCase())!
        const tab = projectHref(project, 'github')
        return <ListItem key={e.id} sign={<Icon size={16} className={`gh ${tone}`} />} title={e.title}
          sub={[e.count > 1 ? `${e.count} commits` : e.number ? `${text} #${e.number}` : text, project.name, e.by && `by ${e.by}`].filter(Boolean).join(' · ')}
          end={<time dateTime={e.at} title={new Date(e.at).toLocaleString()}>{ago(e.at)}</time>} label={`Open ${e.title}`}
          to={href(tab, e.kind === 'commit' ? { show: 'commits' } : { [e.kind.startsWith('pull') ? 'pr' : 'issue']: String(e.number) })} />
      })}
    </FeedCard>
  )
}

/** The heatmap on Home. */
export function YourHeatmap() {
  const auth = useAuth(), ghosted = useGhosted(), login = auth?.login ?? (ghosted ? 'someone' : null)
  return login && <HeatmapCard login={login} />
}

/** Open pull requests that wait for the person: a review, or something to see to in their own. */
export function PullsCard({ projects, repos }: { projects: Project[]; repos: RepoSnapshot[] }) {
  const auth = useAuth()
  if (!auth) return null
  const pulls = projects.flatMap(project => (repos.find(r => r.repo.toLowerCase() === project.repo?.toLowerCase())?.pulls ?? []).filter(p => p.state === 'open').flatMap(p => {
    const me = auth.login.toLowerCase()
    const own = p.author?.toLowerCase() === me
    const why = p.reviewers.some(r => r.toLowerCase() === me) ? { text: 'Review asked of you', tone: 'accent' as const }
      : own && p.checks === 'failing' ? { text: 'Checks fail', tone: 'red' as const }
        : own && p.mergeable === false ? { text: 'Has conflicts', tone: 'red' as const }
          : own && p.review === 'changes' ? { text: 'Changes asked', tone: 'amber' as const }
            : own && p.review === 'approved' && p.checks !== 'running' ? { text: 'Ready to merge', tone: 'green' as const } : null
    return why ? [{ project, p, why }] : []
  }))
  return pulls.length > 0 && <ListCard title="Pull requests" count={pulls.length}>{pulls.map(({ project, p, why }) => (
    <ListItem key={`${project.id}${p.number}`} sign={<PullIcon pull={p} />} title={p.title} sub={`${project.name} #${p.number} · ${ago(p.updatedAt)}`} end={<Pill tone={why.tone}>{why.text}</Pill>}
      label={`Open pull request ${p.number}: ${p.title}`} to={href(projectHref(project, 'github'), { pr: String(p.number) })} />))}</ListCard>
}
