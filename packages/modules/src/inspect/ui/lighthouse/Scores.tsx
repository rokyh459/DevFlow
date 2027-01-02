import React, { useState } from 'react'
import { metricsOf, toneOf } from '@devflow/core/inspect/lighthouse/results'
import { CATEGORIES, CATEGORY, type Category, type LighthouseResult, type Scores as Four } from '@devflow/core/inspect/lighthouse/schema'
import { time } from '@devflow/core/inspect/calls'
import { Fold } from '@devflow/ui'

/** Around the number, as much of the circle as the score. */
const Ring = ({ score }: { score: number | null }) => (
  <svg viewBox="0 0 48 48" aria-hidden="true">
    <circle cx="24" cy="24" r="21" pathLength="100" />
    {score !== null && score > 0 && <circle cx="24" cy="24" r="21" pathLength="100" strokeDasharray={`${score} 100`} />}
  </svg>
)
/** The four scores. Pressing one leaves only what is of it, pressing it again shows all. */
export function Scores({ scores, up, only, onPick }: {
  scores: Four; /** By how much each went up since the run before. */ up?: Record<Category, number>; only: Category | null
  /** Without it they are only shown. */ onPick?: (c: Category | null) => void
}) {
  return (
    <div className="lh-scores" role="group" aria-label="Scores">
      {CATEGORIES.map(c => (
        <button key={c} type="button" className="lh-score" data-tone={toneOf(scores[c])} aria-pressed={only === c}
          aria-label={`${CATEGORY[c]}: ${scores[c] ?? 'no score'}`} disabled={!onPick} onClick={() => onPick?.(only === c ? null : c)}>
          <span className="lh-ring"><Ring score={scores[c]} /><strong>{scores[c] ?? '—'}</strong></span><span>{CATEGORY[c]}</span>
          {!!up?.[c] && <span className="lh-up" data-tone={up[c] > 0 ? 'green' : 'red'}>{up[c] > 0 ? '▲' : '▼'} {Math.abs(up[c])}</span>}
        </button>
      ))}
    </div>
  )
}

/** The five numbers behind the speed score, each with what it means when it is pressed, and how the page came up. */
export function Metrics({ result }: { result: LighthouseResult }) {
  const [open, setOpen] = useState<string | null>(null), all = metricsOf(result), told = all.find(m => m.id === open)
  const [last, setLast] = useState(told)
  if (told && told !== last && told.id !== last?.id) setLast(told)
  return (
    <section aria-label="Speed" className="lh-speed">
      <div className="lh-metrics">
        {all.map(m => (
          <button key={m.id} type="button" data-tone={m.tone} aria-expanded={open === m.id} onClick={() => setOpen(open === m.id ? null : m.id)}>
            <span>{m.label}</span><strong>{m.value}</strong>
          </button>
        ))}
      </div>
      <Fold open={!!told}><p className="lh-about">{(told ?? last)?.about}</p></Fold>
      {result.film.length > 0 && <ol className="lh-film scroll-x" aria-label="How it loaded">
        {result.film.map(f => <li key={f.ms}><img src={f.data} alt="" /><span>{time(f.ms)}</span></li>)}
      </ol>}
    </section>
  )
}
