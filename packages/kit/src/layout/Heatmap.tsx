import React, { useMemo, useRef, useState } from 'react'
import { CalendarCheck, Flame, Trophy, type LucideIcon } from 'lucide-react'
import { streak, type ContributionDay } from '@devflow/core/github/contributions'
import { day, plural } from '../data/format'
import { SideScroll, type SideView } from '@devflow/ui'

const noon = (date: string) => new Date(`${date}T12:00:00`)
/** The column with the names of the days, and the gap after it. */
const DAYS_WIDTH = 35
const monthOf = (date: string) => date.slice(0, 7)
/** January carries its year, so it's clear where one is after scrolling back. */
const nameOf = (date: string) => noon(date).toLocaleDateString(undefined, { month: 'short', ...(date.slice(5, 7) === '01' ? { year: 'numeric' } : {}) })
/** Weeks as GitHub draws them: Sunday on top. The first and last one may be short. */
function weeksOf(days: ContributionDay[]) {
  const weeks: { days: ContributionDay[]; first: number }[] = []
  days.forEach((d, i) => { if (!weeks.length || noon(d.date).getDay() === 0) weeks.push({ days: [], first: i }); weeks[weeks.length - 1].days.push(d) })
  return weeks
}

/**
 * A square a day, as GitHub shows it: the person's on Home, a repo's in its project. What a square counts is `noun`.
 * A year fills the width and the years before it are a scroll away; near the oldest one `onEarlier` asks for more.
 */
export function Heatmap({ days, noun, onEarlier }: { days: ContributionDay[]; noun: string; onEarlier?: () => void }) {
  const [tip, setTip] = useState<{ day: ContributionDay; x: number; y: number } | null>(null)
  const [view, setView] = useState<{ from: number; to: number } | null>(null)
  const plot = useRef<HTMLDivElement>(null)
  const name = `${noun.charAt(0).toUpperCase()}${noun.slice(1)}s`
  const months = useMemo(() => {
    const by = new Map<string, { name: string; count: number }>()
    for (const d of days) {
      const key = monthOf(d.date), m = by.get(key) ?? { name: noon(d.date).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), count: 0 }
      m.count += d.count; by.set(key, m)
    }
    return [...by.values()]
  }, [days])
  // Years of squares: drawn again only when the days change, not for every tooltip.
  const weeks = useMemo(() => weeksOf(days), [days])
  const grid = useMemo(() => {
    return weeks.map((w, i) => {
      const date = w.days[0].date, month = monthOf(date), before = i ? monthOf(weeks[i - 1].days[0].date) : null
      // A month that starts right at the edge would run into the next one's name.
      const named = i === 0 ? weeks.length > 3 && monthOf(weeks[2].days[0].date) === month : month !== before && i < weeks.length - 1
      return (
        <div key={w.days[w.days.length - 1].date} className="heat-week">
          <span className="heat-month">{named && nameOf(date)}</span>
          {i === 0 && Array.from({ length: noon(date).getDay() }, (_, n) => <span key={n} />)}
          {w.days.map((d, n) => <i key={d.date} data-day={w.first + n} data-level={d.level} />)}
        </div>
      )
    })
  }, [weeks])
  // The weeks in view, counted from today's side.
  const look = (v: SideView) => {
    const all = v.width + v.room, week = (all - DAYS_WIDTH) / weeks.length
    const to = Math.max(0, weeks.length - 1 - Math.round(v.back / week)), from = Math.max(0, to + 1 - Math.round((v.width - DAYS_WIDTH) / week))
    setView(was => (was?.from === from && was.to === to ? was : { from, to }))
    if (v.room - v.back < v.width / 2) onEarlier?.()
  }
  const seen = view && weeks[view.to] && weeks[view.from] ? days.slice(weeks[view.from].first, weeks[view.to].first + weeks[view.to].days.length) : []
  const sum = seen.reduce((n, d) => n + d.count, 0), active = seen.filter(d => d.count).length
  const long = (date: string) => noon(date).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
  // One tooltip for all of it, placed over the square the pointer is on. Followed on pointermove, once a frame: squares
  // sliding under a still pointer while the page scrolls send pointerover, which would draw the chart again each frame.
  const frame = useRef(0), over = useRef<HTMLElement | null>(null)
  const point = (e: React.PointerEvent) => {
    const target = e.target as HTMLElement
    if (frame.current) cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      const cell = target.closest<HTMLElement>('[data-day]')
      if (cell === over.current) return
      over.current = cell
      const box = plot.current?.getBoundingClientRect()
      if (!cell || !box) return setTip(null)
      const r = cell.getBoundingClientRect()
      setTip({ day: days[Number(cell.dataset.day)], x: r.left + r.width / 2 - box.left, y: r.top - box.top })
    })
  }
  const away = () => { if (frame.current) cancelAnimationFrame(frame.current); frame.current = 0; over.current = null; setTip(t => (t ? null : t)) }
  return (
    <>
      <div className="heat" ref={plot}>
        <SideScroll label={`${name} by day. Scroll left for earlier.`} onView={look}
          onPointerMove={point} onPointerLeave={away} onScroll={away}>
          <div className="heat-grid" aria-hidden="true">
            <div className="heat-week heat-days"><span /><span /><span>Mon</span><span /><span>Wed</span><span /><span>Fri</span><span /></div>
            {grid}
          </div>
        </SideScroll>
        {tip && <div className="heat-tip" aria-hidden="true" style={{ '--x': `${tip.x}px`, '--y': `${tip.y}px` } as React.CSSProperties}><div className="tooltip-body"><span className="flow-tip"><b>{tip.day.count ? plural(tip.day.count, noun) : `No ${noun}s`}</b><span>{noon(tip.day.date).toLocaleDateString(undefined, { weekday: 'long' })}, {day(tip.day.date)}</span></span></div></div>}
      </div>
      <div className="heat-under">
        <p>{seen.length > 0 && <><b>{long(seen[0].date)} – {long(seen[seen.length - 1].date)}</b> {sum ? `${plural(sum, noun)} on ${plural(active, 'day')}` : `No ${noun}s`}</>}</p>
        <HeatScale />
      </div>
      <div className="visually-hidden"><table><caption>{name} each month</caption><thead><tr><th>Month</th><th>{name}</th></tr></thead><tbody>{months.map(m => <tr key={m.name}><td>{m.name}</td><td>{m.count}</td></tr>)}</tbody></table></div>
    </>
  )
}

const HeatScale = () => <p className="heat-scale" aria-hidden="true">Less{[0, 1, 2, 3, 4].map(n => <i key={n} data-level={n} />)}More</p>

interface HeatStat { icon: LucideIcon; tone?: string; label: string; value: string; hint: string }
/**
 * What the squares add up to, under them. Records are named only when `days` is the whole history,
 * and the longest streak only when it isn't the one still running.
 */
export function HeatStats({ days, whole, more }: { days: ContributionDay[]; whole: boolean; more: HeatStat[] }) {
  const run = streak(days), best = days.reduce((a, b) => (b.count > a.count ? b : a)), ended = days[days.length - 1].count ? 0 : 1
  const stats: HeatStat[] = [
    { icon: Flame, tone: run.now ? 'amber' : undefined, label: 'Streak', value: plural(run.now, 'day'), hint: !run.now ? 'Nothing today or yesterday' : whole && run.now === run.longest ? 'The longest so far' : `Since ${day(days[days.length - ended - run.now].date)}` },
    ...(whole && run.longest > run.now ? [{ icon: Trophy, label: 'Longest streak', value: plural(run.longest, 'day'), hint: `Until ${day(run.longestEnd!)}` }] : []),
    ...(whole && best.count ? [{ icon: CalendarCheck, label: 'Busiest day', value: best.count.toLocaleString(), hint: day(best.date) }] : []),
    ...more,
  ]
  return (
    <dl className="heat-stats">
      {stats.map(({ icon: Icon, tone, label, value, hint }) => (
        <div key={label}><span className="key-icon home-sign" data-tone={tone}><Icon size={16} aria-hidden="true" /></span><dt>{label}</dt><dd><b>{value}</b><span>{hint}</span></dd></div>
      ))}
    </dl>
  )
}
