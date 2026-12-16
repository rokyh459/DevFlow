import React from 'react'
import { Activity, CircleCheck, CircleMinus, CircleX, ExternalLink, Eye, GitFork, Link2, LoaderCircle, Lock, Scale, Star, Tag, Users, BookMarked } from 'lucide-react'
import type { Check, RepoDetails, Week } from '../../core/github/details'
import type { RepoSnapshot } from '../../core/github/repo'
import type { Project, Task } from '../../core/model/schemas'
import { Section } from '../../app/Shell'
import { ago, plural } from '../../app/format'
import { projectHref } from '../../app/hooks'
import { href } from '../../app/router'
import { Avatar, ButtonLink, Card, Pill, Skeleton, StatCard, Tooltip } from '../../ui'
import { CommitRow, IssueRow, PullRow, ReleasePill } from './rows'

const SHOWN = 5

/** How the repo is doing: what waits, how much happens, whether the default branch is healthy. */
export function Summary({ project, tasks, snap, failed }: { project: Project; tasks: Task[]; snap: RepoSnapshot; failed: boolean }) {
  const d = snap.details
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
          {d ? d.weeks.length > 0 && <Commits weeks={d.weeks} branch={branch} last={snap.commits[0]?.date} /> : !failed && <Card className="gh-activity"><Skeleton rows={5} /></Card>}
          {pulls.length > 0 && <Section title={open.length ? 'Open pull requests' : 'Latest pull requests'} actions={all('pulls', 'All pull requests')}><div className="rows">{pulls.map(p => <PullRow key={p.number} pull={p} project={project} tasks={tasks} />)}</div></Section>}
          {issues.length > 0 && <Section title="Open issues" actions={all('issues', 'All issues')}><div className="rows">{issues.map(i => <IssueRow key={i.number} issue={i} project={project} tasks={tasks} />)}</div></Section>}
          {snap.commits.length > 0 && <Section title="Latest commits" actions={all('commits', 'All commits')}><div className="rows">{snap.commits.slice(0, SHOWN).map(c => <CommitRow key={c.sha} commit={c} details={d} />)}</div></Section>}
        </div>
        <aside className="stack" aria-label="About the repo">
          <About snap={snap} />
          {!d && !failed && <section className="card side-card"><Skeleton rows={4} /></section>}
          {d && d.checks.length > 0 && <Checks details={d} snap={snap} />}
          {d && <LatestRelease details={d} all={to('releases')} />}
          {d && d.contributors.length > 0 && <section className="card side-card">
            <header className="side-head"><Users size={15} aria-hidden="true" /><h2>Contributors</h2></header>
            <ul className="gh-list">{d.contributors.slice(0, SHOWN).map(c => <li key={c.login}><a href={c.url} target="_blank" rel="noreferrer">
              <Avatar login={c.login} url={c.avatarUrl} /><span className="gh-list-name">{c.login}</span><span className="gh-list-value">{plural(c.commits, 'commit')}</span></a></li>)}</ul>
          </section>}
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

/** The top of the scale: a round number whose half is whole too. */
function scaleTop(max: number) {
  for (let ten = 1; ; ten *= 10) for (const n of [4, 6, 8, 10, 12, 16, 20, 30]) if (n * ten >= max) return n * ten
}
const short = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

/** Commits a week. One series, so the title names it and there is no legend; screen readers get a table. */
function Commits({ weeks, branch, last }: { weeks: Week[]; branch: string; last?: string }) {
  const total = weeks.reduce((sum, w) => sum + w.commits, 0)
  const top = scaleTop(Math.max(...weeks.map(w => w.commits)))
  return (
    <Card className="gh-activity">
      <header><h2>{plural(total, 'commit')}</h2><p>on {branch} in the last {weeks.length} weeks{!total && last ? `. The last one was ${ago(last)}.` : ''}</p></header>
      {total > 0 && <>
        <div className="gh-chart" aria-hidden="true">
          {[top, top / 2, 0].map(n => <div key={n} className="gh-chart-line" style={{ bottom: `${(n / top) * 100}%` }}><span>{n.toLocaleString()}</span></div>)}
          <div className="gh-chart-bars">{weeks.map(w => (
            <Tooltip key={w.from} delay={80} content={<span className="gh-chart-tip"><strong>{plural(w.commits, 'commit')}</strong><span>{short(w.from)} – {short(w.to)}</span></span>}>
              <div><i style={{ height: `${(w.commits / top) * 100}%` }} /></div>
            </Tooltip>))}</div>
        </div>
        <div className="gh-chart-dates" aria-hidden="true">{weeks.map((w, i) => <span key={w.from}>{i % 3 === 0 && short(w.from)}</span>)}</div>
        <table className="visually-hidden"><caption>Commits each week</caption><thead><tr><th>Week</th><th>Commits</th></tr></thead>
          <tbody>{weeks.map(w => <tr key={w.from}><td>{short(w.from)} – {short(w.to)}</td><td>{w.commits}</td></tr>)}</tbody></table>
      </>}
    </Card>
  )
}
