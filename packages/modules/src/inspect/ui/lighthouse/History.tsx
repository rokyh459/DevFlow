import React, { useState } from 'react'
import { since, type Run } from '@devflow/core/inspect/lighthouse/history'
import { toneOf } from '@devflow/core/inspect/lighthouse/results'
import { CATEGORIES, CATEGORY, type Category, type LighthouseResult } from '@devflow/core/inspect/lighthouse/schema'
import { plural } from '@devflow/kit/data/format'
import { Fold } from '@devflow/ui'
import { Line } from '../parts'

const W = 100, H = 28, EDGE = 3
/** One score over the runs, the oldest at the left. Its height is always 0 to 100, so the four compare. */
function Trend({ runs, category }: { runs: Run[]; category: Category }) {
  const known = [...runs].reverse().map(r => r.scores[category]).filter(s => s !== null)
  const at = known.map((s, i) => [known.length > 1 ? EDGE + (i * (W - 2 * EDGE)) / (known.length - 1) : W / 2, H - EDGE - (s * (H - 2 * EDGE)) / 100])
  const said = known.length ? `${CATEGORY[category]}: from ${known[0]} to ${known.at(-1)}` : `${CATEGORY[category]}: no scores`
  return (
    <figure data-tone={toneOf(known.at(-1) ?? null)}>
      <figcaption>{CATEGORY[category]}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={said}><polyline points={at.map(p => p.join(',')).join(' ')} vectorEffect="non-scaling-stroke" /></svg>
    </figure>
  )
}
const when = (at: string) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** The runs of this page, each with its scores, and how they went. */
export function History({ runs, shown, to }: { runs: Run[]; shown: string | null; to: (id: string) => string }) {
  const [open, setOpen] = useState(false)
  if (runs.length < 2) return null
  return (
    <section className="ins-list" aria-label="History">
      <div className="ins-line"><Line open={open} onOpen={() => setOpen(!open)} title="History" /><span className="ins-side"><strong>{runs.length}</strong></span></div>
      <Fold open={open}>
        <div className="lh-trends">{CATEGORIES.map(c => <Trend key={c} runs={runs} category={c} />)}</div>
        <ul className="lh-runs">
          {runs.map(r => (
            <li key={r.id}>
              <a href={to(r.id)} aria-current={r.id === shown || undefined}>
                <span>{when(r.at)}</span>
                {CATEGORIES.map(c => <strong key={c} data-tone={toneOf(r.scores[c])} aria-label={`${CATEGORY[c]} ${r.scores[c] ?? 'no score'}`}>{r.scores[c] ?? '—'}</strong>)}
              </a>
            </li>
          ))}
        </ul>
      </Fold>
    </section>
  )
}

/** What was fixed and what is new since the run before, by the names this result has for them. */
export function Changed({ run, before, result }: { run: Run; before: Run; result: LighthouseResult }) {
  const [open, setOpen] = useState(false), { fixed, fresh } = since(run, before), names = new Map(result.checks.map(c => [c.id, c.title.replace(/`/g, '')]))
  if (!fixed.length && !fresh.length) return null
  const list = (label: string, ids: string[]) => ids.length > 0 && <><h3>{label}</h3><ul>{ids.map(id => <li key={id}>{names.get(id) ?? id}</li>)}</ul></>
  return (
    <div className="ins-list">
      <div className="ins-line"><Line open={open} onOpen={() => setOpen(!open)}
        title={[fixed.length && `${plural(fixed.length, 'problem')} fixed`, fresh.length && `${fresh.length} new`].filter(Boolean).join(' · ')} /></div>
      <Fold open={open}><div className="lh-changed">{list('Fixed', fixed)}{list('New', fresh)}</div></Fold>
    </div>
  )
}
