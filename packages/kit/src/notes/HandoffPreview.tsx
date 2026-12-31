import React, { useMemo } from 'react'
import { ArrowRight, Check, GitBranch, TriangleAlert } from 'lucide-react'
import type { HandoffParts } from '@devflow/core/model/handoff'
import { copyText } from './HandoffBrief'
import { linesOf, type Line } from './lines'
import './handoffs.css'

const STEPS = 3

/** The first lines of a part. `lead`: the first one stands out and may wrap, those after it get one line each. */
function Lines({ lines, lead }: { lines: Line[]; lead?: boolean }) {
  return <>{lines.map((l, i) => (
    <p key={i} className={lead && i === 0 ? 'handoff-lead' : 'handoff-line'}>
      {lead && l.mark && <span className="handoff-mark">{l.mark}</span>}<span className="handoff-words">{l.text}</span>
    </p>))}</>
}

function Part({ kind, icon, label, source, show }: { kind: string; icon: React.ReactNode; label: string; source: string; show: number }) {
  const lines = useMemo(() => linesOf(source), [source])
  const more = lines.length - show
  return (
    <div className={`handoff-${kind}`}>
      <dt>{icon}{label}{more > 0 && <span className="handoff-more">+{more} more</span>}</dt>
      <dd><Lines lines={lines.slice(0, show)} lead={kind === 'next'} /></dd>
    </div>
  )
}

/**
 * A handoff on its card: the start of each part as plain words, and how much more there is. As Markdown its lines differ
 * in height, so a card that ends after a few of them would cut one in half. HandoffBrief shows all of it.
 */
export function HandoffPreview({ parts: { next, done, watchOut, branch }, body }: { parts: Partial<HandoffParts>; body: string }) {
  const free = useMemo(() => (next ? [] : linesOf(body).slice(0, STEPS)), [next, body])
  if (!next) return <div className="handoff-preview"><div className="handoff-next"><Lines lines={free} lead /></div></div>
  return (
    <dl className="handoff-brief handoff-preview">
      <Part kind="next" icon={<ArrowRight size={14} aria-hidden="true" />} label="Next" source={next} show={STEPS} />
      {watchOut && <Part kind="watch" icon={<TriangleAlert size={14} aria-hidden="true" />} label="Watch out" source={watchOut} show={1} />}
      {done && <Part kind="done" icon={<Check size={14} aria-hidden="true" />} label="Already done" source={done} show={1} />}
      {branch && <div className="handoff-on"><dt><GitBranch size={14} aria-hidden="true" />Branch</dt>
        <dd><button type="button" className="handoff-branch" title="Copy branch name" onClick={() => copyText(branch, `Copied ${branch}`)}>{branch}</button></dd></div>}
    </dl>
  )
}
