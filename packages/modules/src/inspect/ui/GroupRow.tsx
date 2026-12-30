import React, { memo, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { failed, groupCalls, time, type Call, type CallGroup, type Group } from '@devflow/core/inspect/calls'
import { markOf } from '@devflow/core/inspect/patterns'
import { fileSize } from '@devflow/kit/data/format'
import { Checkbox, Fold, Pill } from '@devflow/ui'
import { showCall } from './CallWindow'

const INSIDE = 50
const facts = (g: Pick<CallGroup, 'ms' | 'size'>) => [time(g.ms), g.size === null ? null : fileSize(g.size)].filter(Boolean).join(' · ')
function Marks({ of: g }: { of: CallGroup }) {
  const mark = markOf(g.calls) ?? (g.repeated > 0 ? `${g.repeated} repeated` : null)
  return <span className="ins-marks">{g.failed > 0 && <Pill tone="red">{g.failed} failed</Pill>}{mark && <Pill tone="amber">{mark}</Pill>}</span>
}
const Sum = ({ strong, bad, of: g }: { strong: ReactNode; bad?: boolean; of: Pick<CallGroup, 'ms' | 'size'> }) => (
  <span className="ins-sum"><strong data-tone={bad ? 'red' : undefined}>{strong}</strong><span>{facts(g)}</span></span>
)

/** What opens: a group into what is in it, one request into its window. */
export function Line({ open, onOpen, children }: { open?: boolean; onOpen: () => void; children: ReactNode }) {
  return (
    <button type="button" className="ins-open" aria-expanded={open} onClick={onOpen}>
      {open !== undefined && <ChevronRight size={14} className="ins-turn" aria-hidden="true" />}<span className="ins-what">{children}</span>
    </button>
  )
}

/** A domain opens into its endpoints, those and anything else into their requests. */
export const GroupRow = memo(function GroupRow({ group: g, by, ticked, onTick }: {
  group: CallGroup; by: Group; ticked: boolean; onTick?: (key: string, on: boolean) => void
}) {
  const [open, setOpen] = useState(false), [one] = g.calls, single = by === 'none'
  return (
    <li className="ins-row" data-ticked={ticked || undefined}>
      <div className="ins-line">
        {onTick && <Checkbox checked={ticked} aria-label={`Select ${g.label}`} onChange={on => onTick(g.key, on)} />}
        <Line open={single ? undefined : open} onOpen={() => (single ? showCall(one) : setOpen(!open))}>
          <span className="ins-name">{g.label}</span>{g.note && <span className="ins-note">{g.note}</span>}{!single && <Marks of={g} />}
        </Line>
        {single ? <Sum strong={one.status ?? '—'} bad={failed(one)} of={g} /> : <Sum strong={g.count.toLocaleString()} of={g} />}
      </div>
      {!single && <Fold open={open}>{by === 'domain' ? <Endpoints calls={g.calls} /> : <Calls calls={g.calls} />}</Fold>}
    </li>
  )
})

const More = ({ n }: { n: number }) => (n > 0 ? <li className="ins-more">and {n.toLocaleString()} more</li> : null)

function Endpoints({ calls }: { calls: Call[] }) {
  const rows = groupCalls(calls, 'endpoint', 'count')
  return <ul className="ins-inside">{rows.slice(0, INSIDE).map(g => <Endpoint key={g.key} group={g} />)}<More n={rows.length - INSIDE} /></ul>
}
function Endpoint({ group: g }: { group: CallGroup }) {
  const [open, setOpen] = useState(false)
  return (
    <li>
      <div className="ins-inner">
        <Line open={open} onOpen={() => setOpen(!open)}><span className="ins-name">{g.label}</span><Marks of={g} /></Line>
        <Sum strong={g.count.toLocaleString()} of={g} />
      </div>
      <Fold open={open}><Calls calls={g.calls} /></Fold>
    </li>
  )
}
function Calls({ calls }: { calls: Call[] }) {
  const rows = groupCalls(calls, 'none', 'newest')
  return (
    <ul className="ins-inside">
      {rows.slice(0, INSIDE).map(({ key, label, calls: [c] }) => (
        <li key={key} className="ins-inner"><Line onOpen={() => showCall(c)}><span className="ins-name">{label}</span></Line><Sum strong={c.status ?? '—'} bad={failed(c)} of={c} /></li>
      ))}
      <More n={rows.length - INSIDE} />
    </ul>
  )
}
