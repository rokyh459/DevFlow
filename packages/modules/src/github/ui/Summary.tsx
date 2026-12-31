import React, { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeftRight, GitBranch, GitPullRequest, X, Activity, CircleCheck, CircleMinus, CircleX, ExternalLink, Eye, GitFork, GitCommitHorizontal, GitMerge, Link2, LoaderCircle, Lock, Scale, Star, Tag, Users, BookMarked } from 'lucide-react'
import type { ContributionDay } from '@devflow/core/github/contributions'
import type { Check, RepoDetails } from '@devflow/core/github/details'
import { cachedOlder, olderDays, readOlder } from '@devflow/core/github/history'
import type { RepoSnapshot } from '@devflow/core/github/repo'
import type { Project, Task } from '@devflow/core/model/schemas'
import { Section } from '@devflow/kit/layout/Section'
import { ago, day, plural } from '@devflow/kit/data/format'
import { projectHref } from '@devflow/kit/data/hooks'
import { SNAP } from '@devflow/kit/data/samples'
import { href, setParam } from '@devflow/kit/routing/router'
import { newPull } from './NewPull'
import { Avatar, Button, ButtonLink, Ghost, IconButton, Card, CardHeader, Pill, StatCard, useGhosted } from '@devflow/ui'
import { Heatmap, HeatStats } from '@devflow/kit/layout/Heatmap'
import { CommitRow, IssueRow, PullRow, ReleasePill } from './rows'
import { ChecksMark } from '@devflow/kit/code/marks'

const SHOWN = 5

/** How the repo is doing: what waits, how much happens, whether the default branch is healthy. */
export function Summary({ project, tasks, snap, failed }: { project: Project; tasks: Task[]; snap: RepoSnapshot; failed: boolean }) {
  const d = snap.details
  // Until GitHub has answered, what it will say is drawn as a skeleton in the same places.
  const counts = d?.days !== undefined, seen = d ?? SNAP.details!
  const branch = snap.defaultBranch ?? 'the default branch'
  const to = (show: string) => href(projectHref(project, 'github'), { show })
  const all = (show: string, label: string) => <ButtonLink size="s" variant="quiet" href={to(show)}>{label}</ButtonLink>
  const open = snap.pulls.filter(p => p.state === 'open')
  const pulls = (open.length ? open : snap.pulls).slice(0, SHOWN)
  const issues = snap.issues.filter(i => i.state === 'open').slice(0, SHOWN)
  const failing = open.filter(p => p.checks === 'failing').length
  const unreviewed = open.filter(p => !p.draft && p.review === 'required').length
  const waiting = failed ? 'GitHub couldn’t be read' : 'Reading GitHub…'
  const [before, last] = d ? d.weeks.slice(-2) : []
  const counted = d?.checks.filter(c => c.state !== 'skipped') ?? []
  const checksHint = !d ? waiting : !d.checksState ? `Nothing runs on ${branch}`
    : d.totalChecks > d.checks.length || !counted.length ? `${plural(d.totalChecks, 'check')} on ${branch}` : `${counted.filter(c => c.state === 'passing').length} of ${counted.length} pass on ${branch}`

  return (
    <div className="gh-summary">
      <div className="gh-stats">
        <StatCard label="Open pull requests" value={snap.openPulls.toLocaleString()} href={to('pulls')}
          hint={failing ? `${failing} with failing checks` : unreviewed ? `${unreviewed} waiting for review` : d ? `${d.mergedPulls.toLocaleString()} merged so far` : waiting} />
        <StatCard label="Open issues" value={snap.openIssues.toLocaleString()} href={to('issues')} hint={d ? `${d.closedIssues.toLocaleString()} closed so far` : waiting} />
        <StatCard label="Commits, last 7 days" value={last ? last.commits.toLocaleString() : d ? '0' : '–'} href={to('commits')} hint={before ? `${before.commits.toLocaleString()} the week before` : d ? 'No commits yet' : waiting} />
        <StatCard label="Checks" hint={checksHint} value={!d ? '–' : d.checksState === 'passing' ? <><CircleCheck size={22} className="gh open" aria-hidden="true" />Passing</>
          : d.checksState === 'failing' ? <><CircleX size={22} className="gh closed" aria-hidden="true" />Failing</> : d.checksState === 'running' ? 'Running' : 'None'} />
      </div>

      <div className="gh-columns">
        <div className="stack">
          {(counts ? d!.days : !failed) && <Ghost on={!counts}>{counts ? <Commits key={snap.repo} snap={snap} details={d!} days={d!.days!} /> : <Commits snap={SNAP} details={seen} days={seen.days!} />}</Ghost>}
          {pulls.length > 0 && <Section title={open.length ? 'Open pull requests' : 'Latest pull requests'} actions={all('pulls', 'All pull requests')}><div className="rows">{pulls.map(p => <PullRow key={p.number} pull={p} project={project} tasks={tasks} />)}</div></Section>}
          {issues.length > 0 && <Section title="Open issues" actions={all('issues', 'All issues')}><div className="rows">{issues.map(i => <IssueRow key={i.number} issue={i} project={project} tasks={tasks} />)}</div></Section>}
          {snap.commits.length > 0 && <Section title="Latest commits" actions={all('commits', 'All commits')}><div className="rows">{snap.commits.slice(0, SHOWN).map(c => <CommitRow key={c.sha} commit={c} details={d} />)}</div></Section>}
        </div>
        <aside className="stack" aria-label="About the repo">
          <Ghost on={!d && !failed}><About snap={d || failed ? snap : { ...snap, details: seen }} /></Ghost>
          {(d || !failed) && <Ghost on={!d}>
          {seen.checks.length > 0 && <Checks details={seen} snap={snap} />}
          <LatestRelease details={seen} all={to('releases')} />
          {seen.contributors.length > 0 && <section className="card side-card">
            <header className="side-head"><Users size={15} aria-hidden="true" /><h2>Contributors</h2></header>
            <ul className="gh-list">{seen.contributors.slice(0, SHOWN).map(c => <li key={c.login}><a href={c.url} target="_blank" rel="noreferrer">
              <Avatar login={c.login} url={c.avatarUrl} /><span className="gh-list-name">{c.login}</span><span className="gh-list-value">{plural(c.commits, 'commit')}</span></a></li>)}</ul>
          </section>}
          </Ghost>}
        </aside>
      </div>
    </div>
  )
}

function About({ snap }: { snap: RepoSnapshot }) {
  const d = snap.details
  return (
    <section className="card side-card">
      <header className="side-head"><BookMarked size={15} aria-hidden="true" /><h2>About</h2>{snap.archived && <Pill tone="amber">Archived</Pill>}</header>
      <a className="repo-chip" href={snap.url} target="_blank" rel="noreferrer">
        <Avatar login={snap.repo.split('/')[0]} /><span><span className="faint">{snap.repo.split('/')[0]} /</span> {snap.repo.split('/')[1]}</span><ExternalLink size={13} className="faint" aria-hidden="true" />
      </a>
      {snap.description && <p className="gh-description">{snap.description}</p>}
      {d?.homepage && <a className="gh-home" href={d.homepage} target="_blank" rel="noreferrer"><Link2 size={13} aria-hidden="true" /><span>{d.homepage.replace(/^https?:\/\//, '').replace(/\/$/, '')}</span></a>}
      {!!d?.topics.length && <p className="labels">{d.topics.map(t => <span key={t} className="gh-label">{t}</span>)}</p>}
      <ul className="gh-facts">
        <li><Star size={13} aria-hidden="true" />{plural(snap.stars, 'star')}</li>
        {d && <li><GitFork size={13} aria-hidden="true" />{plural(d.forks, 'fork')}</li>}
        {d && <li><Eye size={13} aria-hidden="true" />{d.watchers.toLocaleString()} watching</li>}
        {snap.private && <li><Lock size={13} aria-hidden="true" />Private</li>}
        {snap.license && snap.license !== 'NOASSERTION' && <li><Scale size={13} aria-hidden="true" />{snap.license}</li>}
        {snap.pushedAt && <li><Activity size={13} aria-hidden="true" />Pushed {ago(snap.pushedAt)}</li>}
      </ul>
      {!!d?.languages.length && <Languages list={d.languages} />}
    </section>
  )
}

const percent = (n: number) => (n < 0.1 ? '<0.1%' : `${n.toFixed(1)}%`)

/** The bar github.com shows, in GitHub's own colour for each language. Each one is named below it. */
function Languages({ list }: { list: RepoDetails['languages'] }) {
  const rest = 100 - list.reduce((sum, l) => sum + l.percent, 0)
  const shown = rest > 0.05 ? [...list, { name: 'Other', color: null, percent: rest }] : list
  return (
    <div className="gh-languages">
      <span className="side-label">Languages</span>
      <div className="gh-language-bar" aria-hidden="true">{shown.map(l => <i key={l.name} style={{ flexGrow: l.percent, background: l.color ?? 'var(--text-faint)' }} />)}</div>
      <ul>{shown.map(l => <li key={l.name}><i style={{ background: l.color ?? 'var(--text-faint)' }} />{l.name}<span>{percent(l.percent)}</span></li>)}</ul>
    </div>
  )
}

const CHECK: Record<Check['state'], { icon: React.ReactNode; text: string }> = {
  passing: { icon: <CircleCheck size={14} className="gh open" aria-hidden="true" />, text: 'Passed' },
  failing: { icon: <CircleX size={14} className="gh closed" aria-hidden="true" />, text: 'Failed' },
  running: { icon: <LoaderCircle size={14} className="gh" aria-hidden="true" />, text: 'Running' },
  skipped: { icon: <CircleMinus size={14} className="gh" aria-hidden="true" />, text: 'Skipped' },
}
const took = (s: number) => (s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`)

function Checks({ details: d, snap }: { details: RepoDetails; snap: RepoSnapshot }) {
  const shown = d.checks.slice(0, 6)
  return (
    <section className="card side-card">
      <header className="side-head"><CircleCheck size={15} aria-hidden="true" /><h2>Checks on {snap.defaultBranch}</h2></header>
      <ul className="gh-list">{shown.map((c, i) => {
        const inside = <>{CHECK[c.state].icon}<span className="gh-list-name">{c.workflow && c.workflow !== c.name ? <><span className="faint">{c.workflow} / </span>{c.name}</> : c.name}</span>
          <span className="gh-list-value">{c.state === 'passing' && c.seconds ? <><span className="visually-hidden">Passed in </span>{took(c.seconds)}</> : CHECK[c.state].text}</span></>
        return <li key={i}>{c.url ? <a href={c.url} target="_blank" rel="noreferrer" title={c.name}>{inside}</a> : <span title={c.name}>{inside}</span>}</li>
      })}</ul>
      {d.totalChecks > shown.length && <a className="gh-more" href={`${snap.url}/commits/${snap.defaultBranch}`} target="_blank" rel="noreferrer">{d.totalChecks - shown.length} more on GitHub</a>}
    </section>
  )
}

function LatestRelease({ details: d, all }: { details: RepoDetails; all: string }) {
  const r = d.releases.find(x => x.latest) ?? d.releases.find(x => !x.draft)
  if (!r) return null
  return (
    <section className="card side-card">
      <header className="side-head"><Tag size={15} aria-hidden="true" /><h2>Latest release</h2><ReleasePill release={r} /></header>
      <a className="gh-release" href={r.url} target="_blank" rel="noreferrer"><strong>{r.name}</strong><span>{r.tag !== r.name && `${r.tag} · `}{ago(r.at)}</span></a>
      {d.totalReleases > 1 && <a className="gh-more" href={all}>All {d.totalReleases.toLocaleString()} releases</a>}
    </section>
  )
}

/** Up to this many commits, all of the history is read right away; a longer one is read as someone scrolls back. */
const READ_ALL = 2000

/** The repo's own commits, a square a day, laid out like the person's on Home. */
function Commits({ snap, details, days }: { snap: RepoSnapshot; details: RepoDetails; days: ContributionDay[] }) {
  const older = useLiveQuery(() => cachedOlder(snap.repo), [snap.repo])
  const [problem, setProblem] = useState<string | null>(null)
  const past = useMemo(() => olderDays(older?.branch === snap.defaultBranch ? older : null, days[0].date), [older, days, snap.defaultBranch])
  const all = useMemo(() => [...past.days, ...days], [past, days])
  const total = details.totalCommits, inYear = days.reduce((sum, d) => sum + d.count, 0)
  const whole = past.done || total <= inYear, first = all.find(d => d.count)
  const earlier = () => { if (older !== undefined && !whole && !problem) readOlder(snap.repo, snap.defaultBranch).catch(e => setProblem((e as Error).message)) }
  const ghosted = useGhosted()
  useEffect(() => { if (total <= READ_ALL && !ghosted) earlier() }, [older, whole, problem, total])
  const year = `${inYear.toLocaleString()} in the last year`
  return (
    <Card className="gh-activity">
      <CardHeader title={`Commits on ${snap.defaultBranch ?? 'the default branch'}`}
        description={[`${total.toLocaleString()} ${whole && first ? `since ${day(first.date)}` : 'in all'}`, inYear < total && year, `read ${ago(details.at)}`].filter(Boolean).join(' · ')}
        actions={<ButtonLink size="s" variant="quiet" href={`${snap.url}/graphs/commit-activity`} target="_blank" rel="noreferrer">Open on GitHub</ButtonLink>} />
      <Heatmap days={all} noun="commit" onEarlier={earlier} />
      <HeatStats days={all} whole={whole} more={[
        { icon: GitCommitHorizontal, label: 'Commits', value: total.toLocaleString(), hint: total && inYear >= total ? 'All in the last year' : year },
        ...(details.mergedPulls ? [{ icon: GitMerge, label: 'Merged', value: details.mergedPulls.toLocaleString(), hint: `${plural(snap.openPulls, 'pull request')} open` }] : []),
        ...(details.closedIssues ? [{ icon: CircleCheck, label: 'Issues closed', value: details.closedIssues.toLocaleString(), hint: `${snap.openIssues.toLocaleString()} open` }] : []),
      ]} />
      {problem && <p className="notice amber"><span style={{ flex: 1 }}>Earlier commits couldn’t be read. {problem}</span><Button small onClick={() => setProblem(null)}>Try again</Button></p>}
    </Card>
  )
}

/**
 * The branch the tab shows: its latest commit and checks, and for a branch other than the default how far it is
 * from it, its pull request (or a way to open one) and a way back.
 */
export function BranchBanner({ project, snap, branch }: { project: Project; snap: RepoSnapshot; branch: string }) {
  const info = snap.details?.branches[branch]
  const b = snap.branches.find(x => x.name === branch)
  const base = snap.defaultBranch ?? 'main'
  const isDefault = branch === base
  const pull = isDefault ? undefined : snap.pulls.find(p => p.head === branch && p.state === 'open') ?? snap.pulls.find(p => p.head === branch)
  const ahead = info?.ahead ?? null, behind = info?.behind ?? null
  return (
    <div className="gh-branch-banner">
      <span className="gh-branch-id">
        <GitBranch size={15} aria-hidden="true" />
        <span className="gh-branch-name mono">{branch}</span>
        {isDefault && <Pill>default</Pill>}
      </span>
      {b && <button type="button" className="gh-branch-last" onClick={() => setParam('commit', b.sha)}>
        <span className="gh-branch-msg">{b.message.split('\n')[0]}</span><span className="faint">{ago(b.date)}</span>
      </button>}
      {info?.checks && <ChecksMark compact checks={info.checks} />}
      <span className="page-spacer" />
      {!isDefault && ahead !== null && behind !== null && (
        <span className="gh-branch-diverge" title={`${ahead} ahead of ${base}, ${behind} behind`}>
          <span className="gh-diverge-bar"><i className="behind" style={{ width: `${Math.min(100, behind * 8)}%` }} /></span>
          <span className="num">{behind}</span><span className="faint">|</span><span className="num">{ahead}</span>
          <span className="gh-diverge-bar"><i className="ahead" style={{ width: `${Math.min(100, ahead * 8)}%` }} /></span>
          <span className="faint">vs {base}</span>
        </span>
      )}
      {!isDefault && (pull
        ? <Button small variant="ghost" icon={<GitPullRequest size={13} />} onClick={() => setParam('pr', String(pull.number))}>#{pull.number}{pull.state === 'open' ? '' : ` · ${pull.state}`}</Button>
        : b && snap.canPush && !!ahead && <Button small icon={<GitPullRequest size={13} />} onClick={() => void newPull(project, snap, { head: branch })}>Open pull request</Button>)}
      {!isDefault && b && <IconButton small label={`Compare with ${base}`} onClick={() => setParam('compare', `${base}...${branch}`)}><ArrowLeftRight size={14} /></IconButton>}
      {!isDefault && <IconButton small label={`Back to ${base}`} onClick={() => setParam('ref', null)}><X size={14} /></IconButton>}
    </div>
  )
}
