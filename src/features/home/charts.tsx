import React, { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Task } from '../../core/model/schemas'
import { countTicks, openByStatus, taskFlow, unitsSince, wholeRange, type FlowBucket, type FlowUnit } from '../../core/model/stats'
import { day, plural } from '../../app/format'
import { lengthText, MEANT, startsIn, timeBySize } from '../../core/model/cycle'
import { db } from '../../database/db'
import { Card, CardHeader, Pill, Segmented, SideScroll, Tooltip } from '../../ui'
import { StatusIcon } from '../statuses/status'
import { onPhone } from '../../app/surface'

const RANGES: Record<string, { label: string; count: number; unit: FlowUnit } | { label: string }> = {
  '2w': { label: '2 weeks', count: 14, unit: 'day' }, '3m': { label: '3 months', count: 13, unit: 'week' }, '1y': { label: '1 year', count: 12, unit: 'month' }, all: { label: 'All' },
}
const KEY = 'devflow-home-range'
const inWords = (date: string, how: Intl.DateTimeFormatOptions) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, how)
const nameOf = (b: FlowBucket, unit: FlowUnit) => (unit === 'day' ? day(b.from) : unit === 'week' ? `${day(b.from)} – ${day(b.to)}` : unit === 'month' ? inWords(b.from, { month: 'long', year: 'numeric' }) : b.from.slice(0, 4))
const markOf = (b: FlowBucket, unit: FlowUnit, last: boolean) => (unit === 'day' && last ? 'Today' : unit === 'year' ? b.from.slice(0, 4) : unit === 'month' ? inWords(b.from, { month: 'short', ...(b.from.slice(5, 7) === '01' ? { year: 'numeric' } : {}) }) : inWords(b.to, { month: 'short', day: 'numeric' }))

/** Finished against added, so it shows whether the work is getting less. The range is how much fits at once; scrolling goes back to the first task. */
export function FlowChart({ tasks }: { tasks: Task[] }) {
  const [range, setRange] = useState(() => { const kept = localStorage.getItem(KEY); return kept && kept in RANGES ? kept : '2w' })
  const [back, setBack] = useState(0)
  const { unit, flow, fits } = useMemo(() => {
    const r = RANGES[range], { count, unit } = 'unit' in r ? r : wholeRange(tasks)
    return { unit, fits: count, flow: taskFlow(tasks, Math.max(count, unitsSince(tasks, unit)), unit) }
  }, [tasks, range])
  // What is in view decides the scale and the totals; a screenful on either side is drawn too, ready to scroll in.
  const end = Math.max(fits, flow.length - back), start = end - fits
  const shown = flow.slice(start, end), drawn = { from: Math.max(0, start - fits), to: Math.min(flow.length, end + fits) }
  const every = Math.ceil(fits / 6)
  const ticks = countTicks(Math.max(...shown.flatMap(b => [b.finished, b.added])))
  const top = ticks[ticks.length - 1]
  const total = (key: 'finished' | 'added') => shown.reduce((n, b) => n + b[key], 0)
  const height = (n: number) => `${(n / top) * 100}%`
  const pick = (v: string) => { setRange(v); setBack(0); localStorage.setItem(KEY, v) }
  return (
    <Card className="home-chart">
      <CardHeader title="Finished and added" actions={<Segmented size="s" label="Time shown" value={range} onChange={pick} options={Object.entries(RANGES).map(([value, r]) => ({ value, label: r.label }))} />}
        description={<span className="chart-legend"><span data-series="finished">{total('finished')} finished</span><span data-series="added">{total('added')} added</span>{back > 0 && <time>{day(shown[0].from)} – {day(shown[fits - 1].to)}</time>}</span>} />
      <div className="flow">
        <div aria-hidden="true">{ticks.map(t => <div key={t} className="flow-line" style={{ bottom: height(t) }}><span>{t}</span></div>)}</div>
        <SideScroll key={range} label="Tasks finished and added. Scroll left for earlier." onView={v => setBack(Math.min(flow.length - fits, Math.round(v.back / (v.width / fits))))}>
          <div className="flow-bands" aria-hidden="true" style={{ width: `${(flow.length / fits) * 100}%` }}>
            {flow.slice(drawn.from, drawn.to).map((b, n) => {
              const i = drawn.from + n, last = i === flow.length - 1
              return (
                <Tooltip key={b.to} delay={0} labelOnly content={<span className="flow-tip"><span>{nameOf(b, unit)}</span><b>{b.finished} finished</b><b>{b.added} added</b></span>}>
                  <div className="flow-band" style={{ left: `${(i / flow.length) * 100}%`, width: `${100 / flow.length}%` }}>
                    <span data-series="finished" style={{ height: height(b.finished) }} />
                    <span data-series="added" style={{ height: height(b.added) }} />
                    {(flow.length - 1 - i) % every === 0 && <time data-end={(last && fits > 12) || undefined}>{markOf(b, unit, last)}</time>}
                  </div>
                </Tooltip>
              )
            })}
          </div>
        </SideScroll>
      </div>
      <div className="visually-hidden">
        <table>
          <caption>Tasks finished and added since the first one</caption>
          <thead><tr><th>When</th><th>Finished</th><th>Added</th></tr></thead>
          <tbody>{flow.filter(b => b.finished || b.added).map(b => <tr key={b.to}><th>{nameOf(b, unit)}</th><td>{b.finished}</td><td>{b.added}</td></tr>)}</tbody>
        </table>
      </div>
    </Card>
  )
}

const R = 42, AROUND = 2 * Math.PI * R, GAP = 2.5

/** Where the open work is, as a ring with its numbers beside it. */
export function StatusChart({ tasks }: { tasks: Task[] }) {
  const parts = openByStatus(tasks)
  const total = parts.reduce((n, p) => n + p.count, 0)
  const gap = parts.filter(p => p.count).length > 1 ? GAP : 0
  let start = 0
  // A ring beside its list needs more width than a phone has: there the parts are one bar, over rows as wide as the card.
  if (onPhone()) return (
    <Card className="home-chart">
      <CardHeader title={<>Open tasks<span className="home-count">{total}</span></>} />
      <div className="status-bar" aria-hidden="true">{parts.filter(p => p.count).map(p => <span key={p.status} data-part={p.status} style={{ flexGrow: p.count }} />)}</div>
      <ul className="status-rows" aria-label={`${plural(total, 'open task')} by status`}>
        {parts.map(p => <li key={p.status} data-none={!p.count || undefined}><StatusIcon base={p.status} /><span>{p.status}</span><b>{p.count}</b></li>)}
      </ul>
    </Card>
  )
  return (
    <Card className="home-chart">
      <CardHeader title="Open tasks" description="By status" />
      <div className="status-ring">
        <div className="status-ring-plot" aria-hidden="true">
          <svg viewBox="0 0 100 100">
            <circle cx="50" cy="50" r={R} className="status-ring-track" />
            {parts.map(p => {
              const length = total ? (p.count / total) * AROUND : 0
              const offset = -start
              start += length
              return p.count > 0 && <circle key={p.status} cx="50" cy="50" r={R} data-part={p.status} strokeDasharray={`${Math.max(0.5, length - gap)} ${AROUND}`} strokeDashoffset={offset} />
            })}
          </svg>
          <p><strong>{total}</strong><span>open</span></p>
        </div>
        <ul aria-label={`${plural(total, 'open task')} by status`}>
          {parts.map(p => <li key={p.status} data-none={!p.count || undefined}><StatusIcon base={p.status} /><span>{p.status}</span><b>{p.count}</b></li>)}
        </ul>
      </div>
    </Card>
  )
}

/** When tasks began, for those from before DevFlow kept it: from Activity. */
export const useStarts = () => useLiveQuery(async () => startsIn(await db.activity.toArray(), await db.statuses.toArray()), [])

/** How long finished tasks took, beside what their size stands for. */
export function TimeCard({ tasks, action }: { tasks: Task[]; action?: React.ReactNode }) {
  const starts = useStarts(), sizes = useMemo(() => timeBySize(tasks, starts), [tasks, starts])
  return (
    <Card className="home-chart time-card">
      <CardHeader title="Time taken" description="From start to finish, nights and weekends too" actions={action} />
      {sizes.length ? <div className="time-scroll"><table>
        <thead><tr><th scope="col">Size</th><th scope="col">Usually</th><th scope="col">Meant to be</th><th scope="col">Range</th><th scope="col">Tasks</th></tr></thead>
        <tbody>{sizes.map(s => <tr key={s.size}>
          <th scope="row">{s.size}</th><td><span className="time-usual">{lengthText(s.middle)}{s.over && <Pill tone="amber">Longer</Pill>}</span></td><td>{MEANT[s.size].text}</td>
          <td>{s.count > 1 ? `${lengthText(s.shortest)} to ${lengthText(s.longest)}` : '–'}</td><td>{s.count}</td>
        </tr>)}</tbody>
      </table></div> : <p className="muted">Shows here once a task with a size has gone from In Progress to Done.</p>}
    </Card>
  )
}
