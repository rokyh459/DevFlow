import React, { useMemo, useState } from 'react'
import { FileDown } from 'lucide-react'
import { Page, formatDuration, useAuth, useNow } from '../../app/Shell'
import { useKey, useRecords, useWorkspace } from '../../app/hooks'
import { useUi } from '../../app/state'
import { Button, Segmented, Select, Skeleton } from '../../ui'
import { buildReport, periodFor, type ReportKind } from './reportData'
import { hours, printHtml, renderReportHtml } from './reportPdf'
import { Kpi } from '../time/Time'
import { addDays } from '../tasks/TaskRow'

const WEEKS = 8

/** Reports: is the work moving? KPIs with last-week comparison, completions per week, where time went. */
export function Reports() {
  const tasks = useRecords('task')
  const bugs = useRecords('bug')
  const entries = useRecords('timeEntry')
  const projects = useRecords('project')
  const now = useNow(60_000)
  if (!tasks || !bugs || !entries) return <Page title="Reports"><Skeleton /></Page>

  const d7 = addDays(-6)
  const d14 = addDays(-13)
  const inRange = (iso: string | null, from: string, to?: string) => !!iso && iso.slice(0, 10) >= from && (!to || iso.slice(0, 10) < to)
  const doneThis = tasks.filter(t => inRange(t.completedAt, d7)).length
  const doneLast = tasks.filter(t => inRange(t.completedAt, d14, d7)).length
  const open = tasks.filter(t => !['Done', 'Cancelled'].includes(t.status)).length
  const overdue = tasks.filter(t => !['Done', 'Cancelled'].includes(t.status) && t.dueDate && t.dueDate < addDays(0)).length
  const bugsOpened = bugs.filter(b => inRange(b.createdAt, d7)).length
  const openBugs = bugs.filter(b => !['Fixed', 'Verified', "Won't Fix"].includes(b.status)).length
  const ms = (e: typeof entries[number]) => (e.endAt ? Date.parse(e.endAt) : now) - Date.parse(e.startAt)
  const timeThis = entries.filter(e => inRange(e.startAt, d7)).reduce((s, e) => s + ms(e), 0)
  const timeLast = entries.filter(e => inRange(e.startAt, d14, d7)).reduce((s, e) => s + ms(e), 0)

  // Completed tasks per week, oldest first.
  const weeks = Array.from({ length: WEEKS }, (_, i) => {
    const from = addDays(-7 * (WEEKS - i) + 1)
    const to = addDays(-7 * (WEEKS - i - 1) + 1)
    return { from, label: new Date(`${from}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), value: tasks.filter(t => inRange(t.completedAt, from, to)).length }
  })

  // Time per project in the last 7 days.
  const perProject = new Map<string, number>()
  for (const e of entries.filter(x => inRange(x.startAt, d7))) {
    const pid = e.projectId ?? tasks.find(t => t.id === e.taskId)?.projectId ?? 'none'
    perProject.set(pid, (perProject.get(pid) ?? 0) + ms(e))
  }
  const timeRows = [...perProject].map(([id, v]) => ({ label: projects?.find(p => p.id === id)?.name ?? 'No project', value: v })).sort((a, b) => b.value - a.value)

  const change = (a: number, b: number, fmt: (n: number) => string = String) =>
    b === 0 ? (a ? 'none the week before' : 'same as the week before') : `${a >= b ? '▲' : '▼'} ${fmt(Math.abs(a - b))} vs the week before`

  return (
    <Page title="Reports" subtitle="The last 7 days compared with the 7 before.">
      <div className="kpis">
        <Kpi label="Tasks done" value={doneThis} context={change(doneThis, doneLast)} tone={doneThis === doneLast ? 'same' : doneThis > doneLast ? 'good' : 'bad'} />
        <Kpi label="Open tasks" value={open} context={overdue ? `${overdue} overdue` : 'none overdue'} tone={overdue ? 'bad' : 'good'} />
        <Kpi label="Open bugs" value={openBugs} context={`${bugsOpened} reported this week`} />
        <Kpi label="Time tracked" value={formatDuration(timeThis, false)} context={change(timeThis, timeLast, n => formatDuration(n, false))} tone={timeThis === timeLast ? 'same' : timeThis > timeLast ? 'good' : 'bad'} />
      </div>
      <ExportReport />
      <WeeklyChart weeks={weeks} />
      <section className="card chart-card">
        <header className="chart-head"><h2>Time by project, last 7 days</h2></header>
        {timeRows.length ? (
          <div className="hbars" role="table" aria-label="Time by project">
            {timeRows.map(r => (
              <div key={r.label} className="hbar" role="row">
                <span role="rowheader" className="hbar-label">{r.label}</span>
                <span role="cell" className="hbar-track"><span className="hbar-fill" style={{ width: `${(r.value / timeRows[0].value) * 100}%` }} /></span>
                <span role="cell" className="hbar-value mono">{formatDuration(r.value, false)}</span>
              </div>
            ))}
          </div>
        ) : <p className="muted">No time tracked in the last 7 days. Start a timer from a task or the Time page.</p>}
      </section>
    </Page>
  )
}

function WeeklyChart({ weeks }: { weeks: { from: string; label: string; value: number }[] }) {
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(4, ...weeks.map(w => w.value))
  const step = Math.ceil(max / 4)
  const top = step * 4
  const ticks = [0, step * 2, top]
  const total = weeks.reduce((s, w) => s + w.value, 0)

  return (
    <section className="card chart-card">
      <header className="chart-head">
        <div>
          <h2>Tasks completed per week</h2>
          <p className="muted">{total} in the last {weeks.length} weeks · {Math.round((total / weeks.length) * 10) / 10} a week on average</p>
        </div>
        <Segmented label="View as" value={view} onChange={setView} options={[{ value: 'chart', label: 'Chart' }, { value: 'table', label: 'Table' }]} />
      </header>
      {view === 'table' ? (
        <table className="data-table">
          <thead><tr><th>Week of</th><th className="num">Completed</th></tr></thead>
          <tbody>{weeks.map(w => <tr key={w.from}><td>{w.label}</td><td className="num">{w.value}</td></tr>)}</tbody>
        </table>
      ) : (
        <div className="vchart" onMouseLeave={() => setHover(null)}>
          <div className="vchart-axis" aria-hidden>
            {ticks.slice().reverse().map(t => <span key={t} style={{ bottom: `${(t / top) * 100}%` }}>{t}</span>)}
          </div>
          <div className="vchart-plot">
            {ticks.map(t => <span key={t} className="vchart-grid" style={{ bottom: `${(t / top) * 100}%` }} />)}
            {weeks.map((w, i) => (
              <div key={w.from} className="vchart-col" onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0}
                aria-label={`Week of ${w.label}: ${w.value} tasks completed`}>
                <span className="vchart-bar" style={{ height: `${(w.value / top) * 100}%` }} data-active={hover === i} />
                {hover === i && (
                  <span className="chart-tip" role="tooltip" style={{ bottom: `calc(${(w.value / top) * 100}% + 8px)` }}>
                    <span className="muted">Week of {w.label}</span><strong>{w.value} completed</strong>
                  </span>
                )}
                <span className="vchart-label">{w.label}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

/** Pick a week or month and save a formatted work report as PDF. */
function ExportReport() {
  const tasks = useRecords('task')
  const bugs = useRecords('bug')
  const entries = useRecords('timeEntry')
  const projects = useRecords('project')
  const milestones = useRecords('milestone')
  const workspace = useWorkspace()
  const auth = useAuth()
  const key = useKey()
  const [kind, setKind] = useState<ReportKind>('week')
  const [offset, setOffset] = useState('0')
  const [busy, setBusy] = useState(false)

  const choices = useMemo(() => Array.from({ length: 12 }, (_, i) => {
    const p = periodFor(kind, i)
    return { value: String(i), label: i === 0 ? `This ${kind} · ${p.label}` : i === 1 ? `Last ${kind} · ${p.label}` : p.label }
  }), [kind])
  const report = useMemo(() => tasks && bugs && entries && projects && milestones
    ? buildReport(periodFor(kind, Number(offset)), { tasks, bugs, entries, projects, milestones })
    : null, [kind, offset, tasks, bugs, entries, projects, milestones])

  const exportPdf = async () => {
    if (!report) return
    setBusy(true)
    try {
      await printHtml(renderReportHtml(report, { workspace: workspace?.name ?? 'DevFlow', author: auth?.name ?? auth?.login ?? null, key }))
    } catch (error) {
      useUi.getState().toast({ text: (error as Error).message, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const t = report?.totals
  return (
    <section className="card chart-card">
      <header className="chart-head">
        <div>
          <h2>Work report</h2>
          <p className="muted">
            {t ? `${t.completed} tasks completed · ${hours(t.ms)} tracked · ${t.projects} project${t.projects === 1 ? '' : 's'} · ${t.bugsFixed} bugs resolved` : 'Loading…'}
          </p>
        </div>
        <Segmented label="Report period" value={kind} onChange={k => { setKind(k); setOffset('0') }}
          options={[{ value: 'week', label: 'Weekly' }, { value: 'month', label: 'Monthly' }]} />
      </header>
      <div className="report-export-row">
        <Select label={kind === 'week' ? 'Week' : 'Month'} value={offset} onChange={v => setOffset(v ?? '0')} options={choices} searchable={false} />
        <Button variant="primary" icon={<FileDown size={16} />} loading={busy} disabled={!report} onClick={exportPdf}>Export PDF</Button>
      </div>
      <p className="muted report-export-hint">Opens the print dialog. Choose <strong>Save as PDF</strong> as the destination.</p>
    </section>
  )
}
