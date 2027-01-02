import React, { memo, useState, type ReactNode } from 'react'
import { failed, groupCalls, time, type Call, type CallGroup, type Group } from '@devflow/core/inspect/calls'
import { markOf } from '@devflow/core/inspect/patterns'
import { fileSize } from '@devflow/kit/data/format'
import { Fold, Pill } from '@devflow/ui'
import { showCall } from './CallWindow'
import { Line, Row } from './parts'

const INSIDE = 50
const facts = (g: Pick<CallGroup, 'ms' | 'size'>, note?: string) => [note, time(g.ms), g.size === null ? null : fileSize(g.size)].filter(Boolean).join(' · ')
export const Status = ({ of: c }: { of: Call }) => <Pill tone={failed(c) ? 'red' : c.status === null ? undefined : 'green'}>{c.error ? 'No answer' : c.status ?? 'Not known'}</Pill>

/** What is wrong with them, and how many there are. */
function Side({ of: g }: { of: CallGroup }) {
  const mark = markOf(g.calls) ?? (g.repeated > 0 ? `${g.repeated} repeated` : null)
  return <>{g.failed > 0 && <Pill tone="red">{g.failed} failed</Pill>}{mark && <Pill tone="amber">{mark}</Pill>}<strong>{g.count.toLocaleString()}</strong></>
}

/** A domain opens into its endpoints, those and anything else into their requests. */
export const GroupRow = memo(function GroupRow({ group: g, by, ticked, onTick }: {
  group: CallGroup; by: Group; ticked: boolean; onTick?: (key: string, on: boolean) => void
}) {
  const [open, setOpen] = useState(false), [one] = g.calls, same = { id: g.key, name: g.label, note: facts(g, g.note), ticked, onTick }
  if (by === 'none') return <Row {...same} side={<Status of={one} />} onOpen={() => showCall(one)} />
  return <Row {...same} side={<Side of={g} />} open={open} onOpen={() => setOpen(!open)}>{by === 'domain' ? <Endpoints calls={g.calls} /> : <Calls calls={g.calls} />}</Row>
})

const More = ({ n }: { n: number }) => (n > 0 ? <li className="ins-more">and {n.toLocaleString()} more</li> : null)
const Inner = ({ line, side }: { line: ReactNode; side: ReactNode }) => <div className="ins-inner">{line}<span className="ins-side">{side}</span></div>

function Endpoints({ calls }: { calls: Call[] }) {
  const rows = groupCalls(calls, 'endpoint', 'count')
  return <ul className="ins-inside">{rows.slice(0, INSIDE).map(g => <Endpoint key={g.key} group={g} />)}<More n={rows.length - INSIDE} /></ul>
}
function Endpoint({ group: g }: { group: CallGroup }) {
  const [open, setOpen] = useState(false)
  return (
    <li>
      <Inner line={<Line open={open} onOpen={() => setOpen(!open)} title={g.label} note={facts(g)} />} side={<Side of={g} />} />
      <Fold open={open}><Calls calls={g.calls} /></Fold>
    </li>
  )
}
function Calls({ calls }: { calls: Call[] }) {
  const rows = groupCalls(calls, 'none', 'newest')
  return (
    <ul className="ins-inside">
      {rows.slice(0, INSIDE).map(({ key, label, calls: [c] }) => (
        <li key={key}><Inner line={<Line onOpen={() => showCall(c)} title={label} note={facts(c)} />} side={<Status of={c} />} /></li>
      ))}
      <More n={rows.length - INSIDE} />
    </ul>
  )
}
