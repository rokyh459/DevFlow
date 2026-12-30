import React, { useMemo } from 'react'
import type { Commit, RepoSnapshot } from '@devflow/core/github/repo'
import type { RepoDetails } from '@devflow/core/github/details'
import { layoutGraph, type Edge } from '@devflow/core/github/graph'
import { commits as readCommits, readKey } from '@devflow/core/github/reads'
import { ago } from '@devflow/kit/data/format'
import { COMMITS } from '@devflow/kit/data/samples'
import { setParam } from '@devflow/kit/routing/router'
import { Button, Ghost, useTicks } from '@devflow/ui'
import { Author } from './rows'
import { ChecksMark, DiffCount } from '@devflow/kit/code/marks'
import { usePages } from './useRead'

const LANE = 14, ROW = 48, MID = ROW / 2, PAD = 10
const COLORS = ['var(--accent)', 'var(--green)', 'var(--violet)', 'var(--amber)', 'var(--blue)', 'var(--red)']
const x = (lane: number) => PAD + lane * LANE
const color = (lane: number) => COLORS[lane % COLORS.length]
const curve = (x1: number, y1: number, x2: number, y2: number) => x1 === x2 ? `M${x1} ${y1}V${y2}` : `M${x1} ${y1}C${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}`

/** The commits of the branch picked for the tab, newest first, with the graph of how they join. */
export function CommitGraph({ snap, branch, details }: { snap: RepoSnapshot; branch: string; details?: RepoDetails | null }) {
  const pages = usePages(readKey(snap.repo, 'commits', branch, snap.at), page => readCommits(snap.repo, branch, page), COMMITS)
  const { rows, lanes } = useMemo(() => layoutGraph(pages.items), [pages.items])
  const width = PAD * 2 + (lanes - 1) * LANE
  const ticks = useTicks<Commit>({ items: pages.loaded ? pages.items : [], idOf: c => c.sha, noun: ['commit', 'commits'], name: `Commits on ${branch}`, table: { Commit: c => c.sha, Message: c => c.message, Author: c => c.author ?? '', Date: c => new Date(c.date) } })
  if (pages.error && !pages.items.length) return <p className="notice amber">{pages.error} <button type="button" className="link-btn" onClick={pages.retry}>Try again</button></p>
  if (!pages.loaded) return <Ghost><CommitGraph snap={snap} branch={branch} details={details} /></Ghost>
  if (!pages.items.length) return <p className="faint">No commits on {branch}.</p>
  return (
    <Ghost on={false}><div className="stack">
      <ol className="graph" aria-label={`Commits on ${branch}`}>
        {pages.items.map((c, i) => <GraphRowItem key={c.sha} box={ticks.box(c)} commit={c} row={rows[i]} width={width} details={details} />)}
      </ol>
      {(pages.more || pages.error) && <Button small loading={pages.busy} onClick={pages.error ? pages.retry : pages.loadMore}>{pages.error ? 'Try again' : 'Older commits'}</Button>}
      {ticks.dock}
    </div></Ghost>
  )
}

function GraphRowItem({ commit: c, row, width, details, box }: { box: React.ReactNode; commit: Commit; row: ReturnType<typeof layoutGraph>['rows'][number]; width: number; details?: RepoDetails | null }) {
  const more = details?.commits[c.sha]
  const [subject] = c.message.split('\n')
  const line = (e: Edge, half: 'top' | 'bottom') => {
    const d = half === 'top' ? curve(x(e.from), 0, x(e.to), MID) : curve(x(e.from), MID, x(e.to), ROW)
    return <path key={`${half}${e.from}-${e.to}`} d={d} stroke={color(half === 'top' ? e.from : e.to)} />
  }
  return (
    <li className="graph-row">
      <button type="button" className="row-open" aria-label={`Open commit ${c.sha.slice(0, 7)}: ${subject}`} onClick={() => setParam('commit', c.sha)} />
      {box}
      <svg className="graph-lines" width={width} height={ROW} aria-hidden="true">
        {row.top.map(e => line(e, 'top'))}
        {row.bottom.map(e => line(e, 'bottom'))}
        <circle cx={x(row.lane)} cy={MID} r={row.merge ? 3 : 4} fill={row.merge ? 'var(--bg)' : color(row.lane)} stroke={color(row.lane)} strokeWidth={row.merge ? 2 : 0} />
      </svg>
      <Author commit={c} />
      <span className="graph-main"><span className="row-title">{subject}</span><span className="faint">{c.author ?? 'Someone'} · {ago(c.date)}</span></span>
      <span className="row-meta">{more && <DiffCount additions={more.additions} deletions={more.deletions} />}{more && <ChecksMark compact checks={more.checks} />}<span className="key">{c.sha.slice(0, 7)}</span></span>
    </li>
  )
}
