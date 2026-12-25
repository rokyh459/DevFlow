import React, { useMemo, useState } from 'react'
import { ChartColumn, Download } from 'lucide-react'
import type { Habit } from '../../core/model/schemas'
import { plusDays } from '../../core/routine/day'
import { askedIn, bucketsOf, byWeekday, focusBy, fullDays, inBucket, kept, moodAndDone, moodsOf, valuesOf, type Bucket, type Range } from '../../core/routine/insights'
import { ruleOn, WEEKDAYS } from '../../core/routine/schedule'
import { resultOn } from '../../core/routine/streak'
import { download, plural } from '../../app/format'
import { useProjects, useRecords, useTasks } from '../../app/hooks'
import { href } from '../../app/router'
import { useCommands } from '../../app/shortcuts'
import { Page } from '../../app/Shell'
import { Button, ButtonLink, Card, CardHeader, EmptyState, Ghost, Segmented, StatCard, Tooltip } from '../../ui'
import { csvCell } from '../../ui/table-model'
import { useRoutineData, type RoutineData } from './data'
import { openHistory } from './forms'
import { HabitMark } from './HabitRow'
import { dayText, lengthText } from './shared'

const RANGES: { value: Range; label: string }[] = [{ value: '4w', label: '4 weeks' }, { value: '3m', label: '3 months' }, { value: '1y', label: '1 year' }]
const KEY = 'devflow-routine-range', MOOD = ['Bad', 'Low', 'OK', 'Good', 'Great']
const percent = (n: number | null) => (n === null ? '–' : `${Math.round(n * 100)}%`)
const num = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 })
const monthOf = (d: string, how: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, how)
const nameOf = (b: Bucket, r: Range) => (r === '4w' ? dayText(b.from) : r === '3m' ? `${dayText(b.from)} – ${dayText(b.to)}` : monthOf(b.from, { month: 'long', year: 'numeric' }))
const markOf = (b: Bucket, r: Range) => (r === '1y' ? monthOf(b.from, { month: 'short' }) : monthOf(b.from, { month: 'short', day: 'numeric' }))

/** Every habit on every day it was asked for, or has something written down, for a spreadsheet. */
function exportCsv({ habits, routines, days, today }: RoutineData) {
  const byId = new Map(routines.map(r => [r.id, r])), rows: unknown[][] = [['Date', 'Routine', 'Habit', 'Result', 'Value', 'Target', 'Unit', 'Reason', 'Note']]
  for (const h of habits) {
    const routine = byId.get(h.routineId ?? '') ?? null
    for (let d = h.startDate ?? h.createdAt.slice(0, 10); d <= today; d = plusDays(d, 1)) {
      const e = days.get(d)?.log[h.id], result = resultOn(h, routine, d, e, today)
      if (result === 'off' && !e) continue
      const rule = ruleOn(h, routine, d)
      rows.push([d, routine?.title ?? '', h.title, result === 'off' ? 'not due' : result, e?.value ?? '', rule.target ?? '', rule.measure === 'timer' ? 'min' : h.unit, e?.reason ?? '', e?.note ?? ''])
    }
  }
  // The mark at the start tells Excel that it is UTF-8.
  download(`habits-${today}.csv`, `\uFEFF${rows.map(r => r.map(csvCell).join(',')).join('\r\n')}`, 'text/csv')
}

export default function InsightsPage() {
  const data = useRoutineData(), ready = !!useTasks() && !!useProjects() && !!useRecords('journal')
  const [range, setRange] = useState<Range>(() => RANGES.find(r => r.value === localStorage.getItem(KEY))?.value ?? '4w')
  const pick = (r: Range) => { setRange(r); try { localStorage.setItem(KEY, r) } catch { /* full */ } }
  useCommands({ ...Object.fromEntries(RANGES.map(r => [`insights.${r.value}`, () => pick(r.value)])), 'insights.export': !!data?.habits.length && (() => exportCsv(data)) })
  const none = !!data && !data.habits.length && ![...data.days.values()].some(d => Object.keys(d.focus).length)
  return (
    <Page title="Insights" icon={ChartColumn} views={!none && <Segmented size="s" label="Time shown" value={range} onChange={pick} options={RANGES} />}
      actions={!none && <Button icon={<Download size={14} />} disabled={!data?.habits.length} onClick={() => data && exportCsv(data)}>Export CSV</Button>}>
      {none ? <EmptyState art="timeline" title="Nothing to show yet" actions={<ButtonLink variant="primary" href={href('routine/routines')}>Add a habit</ButtonLink>}>Once you check habits off or use the focus timer, this is where you see how it goes.</EmptyState>
        : <Ghost on={!data || !ready}><Charts range={range} /></Ghost>}
    </Page>
  )
}

function Charts({ range }: { range: Range }) {
  const data = useRoutineData(), tasks = useTasks(), projects = useProjects(), journals = useRecords('journal')
  if (!data || !tasks || !projects || !journals) return null
  return <Drawn data={data} tasks={tasks} projects={projects} journals={journals} range={range} />
}

function Drawn({ data, tasks, projects, journals, range }: { data: RoutineData; tasks: NonNullable<ReturnType<typeof useTasks>>; projects: NonNullable<ReturnType<typeof useProjects>>; journals: NonNullable<ReturnType<typeof useRecords<'journal'>>>; range: Range }) {
  const { today, prefs, habits, days, standings } = data
  const v = useMemo(() => {
    const buckets = bucketsOf(range, today, prefs.weekStart), from = buckets[0].from, length = Math.round((Date.parse(today) - Date.parse(from)) / 86_400_000) + 1
    const asked = askedIn(data, from, today, today, prefs), focus = focusBy(days, tasks.byId, from, today), before = plusDays(from, -length), end = plusDays(from, -1)
    const moods = moodsOf(journals).filter(m => m.date >= from)
    return { buckets, from, asked, focus, moods, all: kept(asked), was: kept(askedIn(data, before, end, today, prefs)), full: fullDays(asked), week: byWeekday(asked, prefs.weekStart), mood: moodAndDone(moods, asked), focusBefore: focusBy(days, tasks.byId, before, end).reduce((n, f) => n + f.seconds, 0) }
  }, [data, tasks, journals, range, today, prefs, days])
  const longest = habits.filter(h => !h.archivedOn).map(h => ({ h, s: standings.get(h.id) })).filter(x => x.s?.streak).sort((a, b) => b.s!.streak - a.s!.streak)[0]
  // A routine for one day only says nothing about a habit.
  const single = new Set(data.routines.filter(r => r.schedule.kind === 'once').map(r => r.id))
  const rows = habits.filter(h => !h.routineId || !single.has(h.routineId)).map(h => { const asked = v.asked.filter(a => a.habit.id === h.id); return { h, asked, ...kept(asked) } }).filter(r => r.of).sort((a, b) => b.rate! - a.rate! || b.done - a.done)
  const focused = v.focus.reduce((n, f) => n + f.seconds, 0), nameFor = (key: string) => (key === 'habit' ? 'Habits' : key === 'other' ? 'Without a project' : projects.find(p => p.id === key)?.name ?? 'A project that was deleted')
  const numbers = habits.filter(h => h.measure === 'number').map(h => ({ h, values: valuesOf(h, days, v.from, today) })).filter(n => n.values.length > 1)
  const points = v.all.rate !== null && v.was.rate !== null ? Math.round((v.all.rate - v.was.rate) * 100) : null
  // Of days alone only what is owed on a day; a week or a month has the rest too.
  const rateIn = (b: Bucket) => kept(inBucket(range === '4w' ? v.asked.filter(a => a.daily) : v.asked, b))
  const columns = v.buckets.map(b => { const k = rateIn(b), m = inBucket(v.moods, b); return { key: b.from, name: nameOf(b, range), mark: markOf(b, range), ...k, mood: m.length ? m.reduce((n, x) => n + x.mood, 0) / m.length : null } })
  return (
    <div className="insights">
      <div className="home-stats-box"><div className="home-stats">
        <StatCard label="Kept up" value={percent(v.all.rate)} hint={points === null ? `${v.all.done} of ${v.all.of} done` : points === 0 ? 'As much as the time before' : `${plural(Math.abs(points), 'point')} ${points > 0 ? 'more' : 'less'} than the time before`} />
        <StatCard label="Full days" value={v.full.full} hint={v.full.of ? `Everything done, of ${plural(v.full.of, 'day')}` : 'No day is over yet'} />
        <StatCard label="Focused" value={lengthText(Math.round(focused / 60))} hint={v.focusBefore ? `${lengthText(Math.round(v.focusBefore / 60))} the time before` : 'With the focus timer'} />
        <StatCard label="Longest running streak" value={longest ? plural(longest.s!.streak, longest.s!.counted) : '–'} hint={longest?.h.title ?? 'None is running'} />
      </div></div>
      <div className="insight-pair" data-lead>
        <Card>
          <CardHeader title="How much you kept up" description={range === '4w' ? 'Of the habits due each day' : `Of the habits due each ${range === '3m' ? 'week' : 'month'}`} />
          <Columns label="Kept up" items={columns.map(c => ({ ...c, at: c.rate, tip: c.of ? `${percent(c.rate)}, ${c.done} of ${c.of}` : 'Nothing was due, or it isn’t over' }))} ticks={PERCENT} />
        </Card>
        <Card>
          <CardHeader title="By weekday" description="Which days are harder" />
          <Columns label="Kept up" items={v.week.map(d => ({ key: String(d.weekday), name: WEEKDAYS[d.weekday], mark: WEEKDAYS[d.weekday].slice(0, 2), at: d.rate, tip: d.of ? `${percent(d.rate)}, ${d.done} of ${d.of}` : 'Nothing was due' }))} ticks={PERCENT} every />
        </Card>
      </div>
      <Card>
        <CardHeader title={<>By habit{rows.length > 0 && <span className="home-count">{rows.length}</span>}</>} description={`A square for each ${range === '4w' ? 'day' : range === '3m' ? 'week' : 'month'}. Click a habit for its history.`}
          actions={<span className="heat-scale" aria-hidden="true">Less{[0, 1, 2, 3, 4].map(l => <i key={l} className="habit-cell" data-level={l} />)}More</span>} />
        {rows.length ? <div className="rows habit-grid">{rows.map(r => (
          <div key={r.h.id} className="row habit-line">
            <button type="button" className="row-open" aria-label={`History of ${r.h.title}`} onClick={() => openHistory(r.h.id)} />
            <HabitMark habit={r.h} small />
            <div className="routine-text"><span className="routine-habit-title">{r.h.title}</span><span className="routine-meta">{r.done} of {r.of} · Strength {percent(standings.get(r.h.id)?.strength ?? 0)}</span></div>
            <span className="habit-cells" aria-hidden="true">{v.buckets.map(b => { const k = kept(inBucket(r.asked, b)); return <i key={b.from} className="habit-cell" title={`${nameOf(b, range)}: ${k.of ? `${k.done} of ${k.of}` : 'nothing due'}`} data-level={k.rate === null ? undefined : Math.ceil(k.rate * 4)} /> })}</span>
            <b>{percent(r.rate)}</b>
          </div>))}</div> : <p className="muted">No habit was due in this time yet.</p>}
      </Card>
      <div className="insight-pair" data-solo={v.moods.length > 1 ? undefined : true}>
      {v.moods.length > 1 && <Card>
        <CardHeader title="Mood and what you did" description={v.mood ? `On good days you did ${percent(v.mood.good)} of it, on the others ${percent(v.mood.rest)}. That doesn’t say which leads to which.` : 'With a few more entries in the journal you can compare your good days with the others.'} />
        <h3 className="insight-panel">Mood</h3>
        <Columns short dots label="Mood" items={columns.map(c => ({ ...c, at: c.mood === null ? null : (c.mood - 1) / 4, tip: c.mood === null ? 'No mood written down' : MOOD[Math.round(c.mood) - 1] }))} ticks={[{ at: 0, label: 'Bad' }, { at: 0.5, label: 'OK' }, { at: 1, label: 'Great' }]} bare />
        <h3 className="insight-panel">Kept up</h3>
        <Columns short label="Kept up" items={columns.map(c => ({ ...c, at: c.rate, tip: c.of ? percent(c.rate) : 'Nothing was due' }))} ticks={PERCENT} />
      </Card>}
        <div className="insight-side"><Card>
          <CardHeader title="Focus time" description="By project" />
          {v.focus.length ? <ul className="insight-bars" data-tone="focus">{v.focus.map(f => <li key={f.key}><div><span>{nameFor(f.key)}</span><b>{lengthText(Math.max(1, Math.round(f.seconds / 60)))}</b><i aria-hidden="true"><i style={{ width: `${(f.seconds / v.focus[0].seconds) * 100}%` }} /></i></div></li>)}</ul>
            : <p className="muted">Nothing yet. Start the focus timer from Today or a task.</p>}
        </Card>
        {numbers.map(n => <NumberTrend key={n.h.id} habit={n.h} values={n.values} />)}</div>
      </div>
    </div>
  )
}

const PERCENT = [{ at: 0, label: '0%' }, { at: 0.5, label: '50%' }, { at: 1, label: '100%' }]
interface Column { key: string; name: string; mark: string; /** 0 to 1; null for none. */ at: number | null; tip: string }
/** One value for each piece of time: columns from the bottom, or dots for what has no zero. */
function Columns({ label, items, ticks, short, dots, bare, every }: { label: string; items: Column[]; ticks: { at: number; label: string }[]; short?: boolean; dots?: boolean; /** The panel under it has the dates. */ bare?: boolean; every?: boolean }) {
  const step = every ? 1 : Math.ceil(items.length / 6)
  return <>
    <div className="cols" data-short={short || undefined} data-bare={bare || undefined} aria-hidden="true">
      {ticks.map(t => <div key={t.label} className="flow-line" style={{ bottom: `${t.at * 100}%` }}><span>{t.label}</span></div>)}
      {items.map((c, i) => (
        <Tooltip key={c.key} delay={0} labelOnly content={<span className="flow-tip"><span>{c.name}</span><b>{c.tip}</b></span>}>
          <div className="cols-band">
            {c.at !== null && (dots ? <i style={{ bottom: `${c.at * 100}%` }} /> : <span style={{ height: `max(2px, ${c.at * 100}%)` }} />)}
            {!bare && (items.length - 1 - i) % step === 0 && <time>{c.mark}</time>}
          </div>
        </Tooltip>))}
    </div>
    <div className="visually-hidden"><table><caption>{label}</caption><thead><tr><th>When</th><th>{label}</th></tr></thead><tbody>{items.filter(c => c.at !== null).map(c => <tr key={c.key}><th>{c.name}</th><td>{c.tip}</td></tr>)}</tbody></table></div>
  </>
}

/** A number that is written down, over time: its own scale, because it has nothing to do with the others. */
function NumberTrend({ habit: h, values }: { habit: Habit; values: { date: string; value: number }[] }) {
  const all = values.map(v => v.value), min = Math.min(...all), max = Math.max(...all), span = max - min || 1
  const t0 = Date.parse(values[0].date), time = Date.parse(values.at(-1)!.date) - t0
  const points = values.map(v => ({ ...v, x: ((Date.parse(v.date) - t0) / time) * 100, y: max === min ? 50 : ((v.value - min) / span) * 100 }))
  const last = values.at(-1)!, change = last.value - values[0].value, unit = h.unit && ` ${h.unit}`
  return (
    <Card>
      <CardHeader title={h.title} description={`${num(last.value)}${unit} on ${dayText(last.date)}, ${change === 0 ? 'the same as' : `${num(Math.abs(change))}${unit} ${change > 0 ? 'more' : 'less'} than`} on ${dayText(values[0].date)}`} />
      <div className="trend" aria-hidden="true">
        {(max === min ? [{ at: 50, v: max }] : [{ at: 100, v: max }, { at: 0, v: min }]).map(l => <div key={l.at} className="flow-line" style={{ bottom: `${l.at}%` }}><span>{num(l.v)}</span></div>)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points={points.map(p => `${p.x},${100 - p.y}`).join(' ')} /></svg>
        {points.map((p, i) => {
          const left = i ? (points[i - 1].x + p.x) / 2 : 0, right = i < points.length - 1 ? (p.x + points[i + 1].x) / 2 : 100
          return <Tooltip key={p.date} delay={0} labelOnly content={<span className="flow-tip"><span>{dayText(p.date)}</span><b>{num(p.value)}{unit}</b></span>}>
            <div className="trend-band" style={{ left: `${left}%`, width: `${right - left}%` }}><i data-last={i === points.length - 1 || undefined} style={{ left: `${((p.x - left) / (right - left)) * 100}%`, bottom: `${p.y}%` }} /></div></Tooltip>
        })}
      </div>
      <div className="visually-hidden"><table><caption>{h.title}</caption><tbody>{values.map(v => <tr key={v.date}><th>{dayText(v.date)}</th><td>{num(v.value)}{unit}</td></tr>)}</tbody></table></div>
    </Card>
  )
}
