import React, { useMemo, useState } from 'react'
import { Eye, GitCommitHorizontal, Minus, Plus, Users } from 'lucide-react'
import type { RepoSnapshot } from '../../core/github/repo'
import { branchAuthors, contributorStats, languages as readLanguages, readKey } from '../../core/github/reads'
import { traffic } from '../../core/github/safety'
import { change, insightOf, type Insight, type Person, type Week } from '../../core/github/insights'
import { countTicks } from '../../core/model/stats'
import { day } from '../../app/format'
import { Avatar, Card, CardHeader, EmptyState, Ghost, Segmented, StatCard, Tooltip } from '../../ui'
import { contributors } from './samples'
import { useRead } from './useRead'
import './insights.css'

/* Insights: how much happens in the repo, who does it, and in what languages. */

type Period = '30' | '90' | '365' | 'all'
const PERIODS: { value: Period; label: string; days: number | null }[] = [
  { value: '30', label: '30 days', days: 30 }, { value: '90', label: '3 months', days: 90 }, { value: '365', label: '1 year', days: 365 }, { value: 'all', label: 'All time', days: null },
]
const KEY = 'devflow-insights-period'
type Measure = 'additions' | 'commits'
const fmt = (n: number) => n.toLocaleString()
const short = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))
const share = (p: number) => (p >= 10 ? `${Math.round(p)}%` : p >= 0.1 ? `${p.toFixed(1)}%` : '<0.1%')
/** Four series colours, in a fixed order; everyone after them is one quiet grey. */
const SERIES = 4
const colorOf = (i: number) => (i < SERIES ? `var(--series-${i + 1})` : 'var(--series-rest)')

export function Insights({ snap, branch }: { snap: RepoSnapshot; branch: string }) {
  if (branch !== snap.defaultBranch) return <BranchInsights snap={snap} branch={branch} />
  return <RepoInsights snap={snap} />
}

function RepoInsights({ snap }: { snap: RepoSnapshot }) {
  const [period, setPeriod] = useState<Period>(() => (localStorage.getItem(KEY) as Period) || '90')
  const stats = useRead(readKey(snap.repo, 'contributors'), () => contributorStats(snap.repo))
  const langs = useRead(readKey(snap.repo, 'languages'), () => readLanguages(snap.repo))
  const days = PERIODS.find(p => p.value === period)!.days
  // The repo's snapshot already knows how many people and which languages there are, so the skeleton has that many rows.
  const people = Math.min(12, snap.details?.contributors.length || 1)
  const sample = useMemo(() => contributors(people), [people])
  const waiting = stats.data === undefined, list = stats.data === undefined ? sample : stats.data
  const languages = langs.data ?? (langs.error ? [] : snap.details?.languages.map(l => ({ name: l.name, bytes: l.percent })) ?? [])
  const insight = useMemo(() => (list ? insightOf(list, days) : null), [list, days])
  // Colour follows the person, never their place in a list: the order of all time, by lines written.
  const colors = useMemo(() => new Map([...(list ?? [])].sort((a, b) => b.additions - a.additions).map((c, i) => [c.login, colorOf(i)])), [list])
  const pick = (v: Period) => { setPeriod(v); localStorage.setItem(KEY, v) }

  if (stats.error) return <p className="notice amber">{stats.error}</p>
  if (list === null) return <EmptyState art="repo" title="GitHub is still counting">It works the numbers out the first time they’re asked for. <button type="button" className="link-btn" onClick={stats.reload}>Try again</button></EmptyState>
  if (!list.length || !insight) return <EmptyState art="repo" title="No contributors yet">Once there are commits, who wrote what shows up here.</EmptyState>
  const { now, before } = insight
  const vs = days ? `vs the ${PERIODS.find(p => p.value === period)!.label} before` : undefined
  return (
    <div className="insights">
      <div className="toolbar">
        <Segmented<Period> size="s" label="Time shown" value={period} onChange={pick} options={PERIODS.map(p => ({ value: p.value, label: p.label }))} />
        <span className="page-spacer" />
        <span className="faint">On {snap.defaultBranch}, as GitHub counts it</span>
      </div>
      <Ghost on={waiting}>
      <div className="insights-stats">
        <StatCard label="Commits" value={fmt(now.commits)} change={change(now.commits, before?.commits)} hint={vs} />
        <StatCard label="Contributors" value={fmt(now.people)} change={change(now.people, before?.people)} hint={days ? 'who committed' : 'ever'} />
        <StatCard label="Lines added" value={short(now.additions)} change={change(now.additions, before?.additions)} hint={vs} />
        <StatCard label="Lines removed" value={short(now.deletions)} change={change(now.deletions, before?.deletions)} good="down" hint={vs} />
      </div>
      <div className="insights-charts">
        <Card className="insights-card">
          <CardHeader title="Commits" description={`${fmt(now.commits)} in ${insight.weeks.length > 60 ? 'months' : 'weeks'} shown`} />
          <CommitBars weeks={insight.weeks} />
        </Card>
        <Card className="insights-card">
          <CardHeader title="Code changes" description={<span className="insights-legend"><span data-series="added">{short(now.additions)} added</span><span data-series="removed">{short(now.deletions)} removed</span></span>} />
          <ChangeBars weeks={insight.weeks} />
        </Card>
      </div>
      <Contributors insight={insight} colors={colors} />
      {!!languages.length && <Languages list={languages} />}
      </Ghost>
      {snap.canPush && <Visitors snap={snap} />}
    </div>
  )
}

/** Weeks, or months once there are too many weeks to read. */
function buckets(weeks: Week[]): (Week & { label: string; mark: string })[] {
  if (weeks.length <= 60) return weeks.map(w => ({ ...w, label: `Week of ${day(new Date(w.at).toISOString().slice(0, 10))}`, mark: new Date(w.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) }))
  const months = new Map<string, Week & { label: string; mark: string }>()
  for (const w of weeks) {
    const d = new Date(w.at), key = `${d.getFullYear()}-${d.getMonth()}`
    const m = months.get(key) ?? { at: w.at, commits: 0, additions: 0, deletions: 0, label: d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), mark: d.toLocaleDateString(undefined, { month: 'short', ...(d.getMonth() === 0 ? { year: '2-digit' } : {}) }) }
    m.commits += w.commits; m.additions += w.additions; m.deletions += w.deletions
    months.set(key, m)
  }
  return [...months.values()]
}

/** Every few bars a date under the axis, so about six show. */
const marked = (i: number, n: number) => (n - 1 - i) % Math.max(1, Math.ceil(n / 6)) === 0

function CommitBars({ weeks }: { weeks: Week[] }) {
  const bars = buckets(weeks)
  const ticks = countTicks(Math.max(1, ...bars.map(b => b.commits)))
  const top = ticks[ticks.length - 1]
  return (
    <figure className="ichart">
      <div className="ichart-grid" aria-hidden="true">{ticks.map(t => <div key={t} className="ichart-line" style={{ bottom: `${(t / top) * 100}%` }}><span>{t}</span></div>)}</div>
      <div className="ichart-bars" aria-hidden="true">
        {bars.map((b, i) => (
          <Tooltip key={b.at} delay={0} labelOnly content={<span className="ichart-tip"><span>{b.label}</span><b>{fmt(b.commits)} commits</b></span>}>
            <div className="ichart-slot">
              <span className="ichart-bar" style={{ height: `${(b.commits / top) * 100}%` }} />
              {marked(i, bars.length) && <time>{b.mark}</time>}
            </div>
          </Tooltip>
        ))}
      </div>
      <Table caption="Commits" rows={bars.map(b => [b.label, fmt(b.commits)])} head={['When', 'Commits']} />
    </figure>
  )
}

/** Lines added above the axis and removed below it, on one scale. */
function ChangeBars({ weeks }: { weeks: Week[] }) {
  const bars = buckets(weeks)
  const up = Math.max(1, ...bars.map(b => b.additions)), down = Math.max(1, ...bars.map(b => b.deletions))
  const step = countTicks(Math.max(up, down))[1]
  const top = Math.ceil(up / step) * step, bottom = Math.ceil(down / step) * step, span = top + bottom
  const zero = (bottom / span) * 100
  const ticks = [...Array.from({ length: bottom / step }, (_, i) => -(bottom - i * step)), ...Array.from({ length: top / step + 1 }, (_, i) => i * step)]
  return (
    <figure className="ichart">
      <div className="ichart-grid" aria-hidden="true">{ticks.map(t => <div key={t} className={`ichart-line${t === 0 ? ' zero' : ''}`} style={{ bottom: `${((t + bottom) / span) * 100}%` }}><span>{t < 0 ? `−${short(-t)}` : short(t)}</span></div>)}</div>
      <div className="ichart-bars" aria-hidden="true">
        {bars.map((b, i) => (
          <Tooltip key={b.at} delay={0} labelOnly content={<span className="ichart-tip"><span>{b.label}</span><b data-series="added">+{fmt(b.additions)}</b><b data-series="removed">−{fmt(b.deletions)}</b></span>}>
            <div className="ichart-slot">
              <span className="ichart-bar added" style={{ bottom: `calc(${zero}% + 1px)`, height: `${(b.additions / span) * 100}%` }} />
              <span className="ichart-bar removed" style={{ top: `calc(${100 - zero}% + 1px)`, height: `${(b.deletions / span) * 100}%` }} />
              {marked(i, bars.length) && <time>{b.mark}</time>}
            </div>
          </Tooltip>
        ))}
      </div>
      <Table caption="Lines added and removed" rows={bars.map(b => [b.label, fmt(b.additions), fmt(b.deletions)])} head={['When', 'Added', 'Removed']} />
    </figure>
  )
}

const Table = ({ caption, head, rows }: { caption: string; head: string[]; rows: string[][] }) => (
  <table className="visually-hidden">
    <caption>{caption}</caption>
    <thead><tr>{head.map(h => <th key={h}>{h}</th>)}</tr></thead>
    <tbody>{rows.map(r => <tr key={r[0]}>{r.map((c, i) => (i ? <td key={i}>{c}</td> : <th key={i}>{c}</th>))}</tr>)}</tbody>
  </table>
)

/** Who wrote it: everyone's share of the lines added or of the commits, with their weeks as a small trend. */
function Contributors({ insight, colors }: { insight: Insight; colors: Map<string, string> }) {
  const [measure, setMeasure] = useState<Measure>('additions')
  const [all, setAll] = useState(false)
  const people = [...insight.people].sort((a, b) => b[measure] - a[measure] || b.commits - a.commits)
  const total = people.reduce((n, p) => n + p[measure], 0)
  const shown = all ? people : people.slice(0, 10)
  return (
    <Card className="insights-card">
      <CardHeader title="Who wrote it" icon={<Users size={15} />} description={`${people.length} ${people.length === 1 ? 'person' : 'people'} in this time`}
        actions={<Segmented<Measure> size="s" label="Count" value={measure} onChange={setMeasure} options={[{ value: 'additions', label: 'Lines added' }, { value: 'commits', label: 'Commits' }]} />} />
      {total > 0 && <div className="insights-stack" role="img" aria-label={people.slice(0, 6).map(p => `${p.login} ${share((p[measure] / total) * 100)}`).join(', ')}>
        {people.filter(p => p[measure] > 0).map(p => <span key={p.login} style={{ flexGrow: p[measure], background: colors.get(p.login) }} />)}
      </div>}
      <ol className="insights-people">{shown.map(p => <PersonRow key={p.login} person={p} color={colors.get(p.login)!} value={p[measure]} total={total} />)}</ol>
      {people.length > 10 && <button type="button" className="link-btn insights-more" onClick={() => setAll(a => !a)}>{all ? 'Show the top ten' : `Show all ${people.length}`}</button>}
    </Card>
  )
}

function PersonRow({ person: p, color, value, total }: { person: Person; color: string; value: number; total: number }) {
  const pct = total ? (value / total) * 100 : 0
  const top = Math.max(1, ...p.weeks)
  return (
    <li>
      <Avatar login={p.login} />
      <span className="insights-who">
        <strong>{p.login}</strong>
        <span className="faint"><GitCommitHorizontal size={12} aria-hidden="true" />{fmt(p.commits)} <Plus size={11} aria-hidden="true" />{short(p.additions)} <Minus size={11} aria-hidden="true" />{short(p.deletions)}</span>
      </span>
      <span className="insights-spark" aria-label={`${fmt(p.commits)} commits, week by week`} role="img">
        {p.weeks.slice(-26).map((n, i) => <i key={i} style={{ height: `${Math.max(n ? 12 : 0, (n / top) * 100)}%` }} />)}
      </span>
      <span className="insights-bar" aria-hidden="true"><i style={{ width: `${Math.max(pct, 0.5)}%`, background: color }} /></span>
      <span className="insights-pct">{share(pct)}</span>
    </li>
  )
}

/** The languages of the code, by size, in one bar with its key. */
function Languages({ list }: { list: { name: string; bytes: number }[] }) {
  const total = list.reduce((n, l) => n + l.bytes, 0)
  const top = list.slice(0, SERIES), rest = list.slice(SERIES).reduce((n, l) => n + l.bytes, 0)
  const parts = [...top.map((l, i) => ({ name: l.name, bytes: l.bytes, color: colorOf(i) })), ...(rest ? [{ name: 'Other', bytes: rest, color: 'var(--series-rest)' }] : [])]
  return (
    <Card className="insights-card">
      <CardHeader title="Languages" />
      <div className="insights-stack" role="img" aria-label={parts.map(p => `${p.name} ${share((p.bytes / total) * 100)}`).join(', ')}>
        {parts.map(p => <span key={p.name} style={{ flexGrow: p.bytes, background: p.color }} />)}
      </div>
      <ul className="insights-key">{parts.map(p => <li key={p.name}><i style={{ background: p.color }} />{p.name}<span className="faint">{share((p.bytes / total) * 100)}</span></li>)}</ul>
    </Card>
  )
}

/** On another branch GitHub has no line counts: who made its latest commits. */
function BranchInsights({ snap, branch }: { snap: RepoSnapshot; branch: string }) {
  const authors = useRead(readKey(snap.repo, 'branch-authors', branch, snap.at), () => branchAuthors(snap.repo, branch), [{ login: 'someone', commits: 240 }, { login: 'another', commits: 60 }])
  if (authors.error) return <p className="notice amber">{authors.error}</p>
  if (!authors.data) return <Ghost><BranchInsights snap={snap} branch={branch} /></Ghost>
  const total = authors.data.reduce((n, a) => n + a.commits, 0)
  return (
    <Ghost on={false}><div className="insights">
      <p className="muted">Who made the {fmt(total)} latest commits on <span className="mono">{branch}</span>. Lines, trends and languages are counted for {snap.defaultBranch}.</p>
      <Card className="insights-card">
        <CardHeader title="Who wrote it" icon={<Users size={15} />} />
        <div className="insights-stack" role="img" aria-label={authors.data.slice(0, 6).map(a => `${a.login} ${share((a.commits / total) * 100)}`).join(', ')}>
          {authors.data.map((a, i) => <span key={a.login} style={{ flexGrow: a.commits, background: colorOf(i) }} />)}
        </div>
        <ol className="insights-people">{authors.data.map((a, i) => (
          <li key={a.login} className="no-spark">
            <Avatar login={a.login} />
            <span className="insights-who"><strong>{a.login}</strong><span className="faint">{fmt(a.commits)} commits</span></span>
            <span className="insights-bar" aria-hidden="true"><i style={{ width: `${Math.max((a.commits / total) * 100, 0.5)}%`, background: colorOf(i) }} /></span>
            <span className="insights-pct">{share((a.commits / total) * 100)}</span>
          </li>))}</ol>
      </Card>
    </div></Ghost>
  )
}

/** Who came by in the last two weeks. GitHub keeps no more, and shows it only to people who can push. */
function Visitors({ snap }: { snap: RepoSnapshot }) {
  const r = useRead(readKey(snap.repo, 'traffic'), () => traffic(snap.repo), { views: 240, visitors: 60, clones: 24, cloners: 12, days: [], from: [{ name: 'github.com', views: 60 }], pages: [] })
  if (r.error) return null
  if (!r.data) return <Ghost><Visitors snap={snap} /></Ghost>
  const t = r.data
  return (
    <Ghost on={false}><Card className="insights-card">
      <CardHeader title="Visitors" description="The last 14 days." icon={<Eye size={15} />} />
      <dl className="facts">
        <dt>Page views</dt><dd>{fmt(t.views)} by {fmt(t.visitors)} {t.visitors === 1 ? 'person' : 'people'}</dd><dt>Clones</dt><dd>{fmt(t.clones)} by {fmt(t.cloners)}</dd>
        <dt>Came from</dt><dd>{t.from.slice(0, 5).map(f => `${f.name} (${fmt(f.views)})`).join(', ') || 'Nothing GitHub knows of'}</dd>
      </dl>
    </Card></Ghost>
  )
}
