import React, { useMemo, useState } from 'react'
import { Play, Square, Timer, Plus, Trash2, Brain, PenLine } from 'lucide-react'
import type { TimeEntry } from '../../core/model/schemas'
import { Page, formatDuration, useNow, useRunningTimer } from '../../app/Shell'
import { act, actMany, useRecords } from '../../app/hooks'
import { openForm } from '../../app/FormDialog'
import { Button, DataTable, IconButton, Pill, Select, Skeleton, StatCard, type TableColumn, type TableFilter } from '../../ui'
import { addDays, todayIso } from '../tasks/TaskRow'

export { FOCUS_MINUTES } from '../../core/actions/entities'
import { FOCUS_MINUTES } from '../../core/actions/entities'
import { focusMinutes } from '../../core/time'
const dur = (e: TimeEntry, now: number) => (e.endAt ? Date.parse(e.endAt) : now) - Date.parse(e.startAt)
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
const KIND = { timer: { label: 'Timer', icon: <Timer size={13} /> }, focus: { label: 'Focus', icon: <Brain size={13} /> }, manual: { label: 'Logged', icon: <PenLine size={13} /> } } as const
const dayLabel = (day: string) => (day === todayIso() ? 'Today' : day === addDays(-1) ? 'Yesterday'
  : new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }))

/** Time: the running timer (or start one), focus sessions, and this week's entries by day. */
export function Time() {
  const running = useRunningTimer()
  const now = useNow()
  const entries = useRecords('timeEntry')
  const tasks = useRecords('task', t => t.status !== 'Done')
  const projects = useRecords('project')
  const [taskId, setTaskId] = useState<string | null>(null)
  const allTasks = useRecords('task')
  const projectOf = (e: TimeEntry) => e.projectId ?? allTasks?.find(t => t.id === e.taskId)?.projectId ?? null
  const projectName = (id: string | null) => projects?.find(p => p.id === id)?.name ?? ''
  // In the table the project has its own column, so an entry without a task says so instead of repeating it.
  const whatOf = (e: TimeEntry) => tasks?.find(t => t.id === e.taskId)?.title ?? allTasks?.find(t => t.id === e.taskId)?.title ?? (e.taskId ? 'Completed task' : e.note || '')

  const columns = useMemo<TableColumn<TimeEntry>[]>(() => [
    {
      id: 'what', header: 'What', card: 'title', hideable: false, sortValue: e => whatOf(e) || null, searchValue: e => `${whatOf(e)} ${e.note}`, exportValue: e => whatOf(e),
      cell: e => (
        <span className="cell-stack">
          {whatOf(e) ? <span className="cell-strong">{whatOf(e)}</span> : <span className="faint">No task</span>}
          {e.note && e.note !== whatOf(e) && <span className="cell-sub">{e.note}</span>}
        </span>
      ),
    },
    { id: 'kind', header: 'Kind', width: '7rem', card: 'badge', cell: e => <Pill tone={e.kind === 'focus' ? 'violet' : undefined}><span className="cell-icon">{KIND[e.kind].icon}{KIND[e.kind].label}</span></Pill>, sortValue: e => e.kind, exportValue: e => e.kind },
    { id: 'project', header: 'Project', cell: e => projectName(projectOf(e)) || <span className="faint">—</span>, sortValue: e => projectName(projectOf(e)) || null, searchValue: e => projectName(projectOf(e)) },
    { id: 'date', header: 'Date', width: '8rem', hiddenByDefault: true, cell: e => dayLabel(e.startAt.slice(0, 10)), sortValue: e => e.startAt, exportValue: e => e.startAt.slice(0, 10) },
    { id: 'span', header: 'Time', width: '9rem', cell: e => <span className="mono muted">{clock(e.startAt)}{e.endAt ? `–${clock(e.endAt)}` : ' →'}</span>, sortValue: e => e.startAt, exportValue: e => `${clock(e.startAt)}–${e.endAt ? clock(e.endAt) : ''}` },
    {
      id: 'duration', header: 'Duration', width: '7rem', align: 'end', sortValue: e => dur(e, now), exportValue: e => Math.round(dur(e, now) / 60_000),
      cell: e => <span className={`mono${e.endAt ? '' : ' accent-text'}`}>{formatDuration(dur(e, now), !e.endAt)}</span>,
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [tasks, allTasks, projects, now])
  const filters = useMemo<TableFilter<TimeEntry>[]>(() => [
    { id: 'kind', label: 'Kind', options: (['timer', 'focus', 'manual'] as const).map(k => ({ value: k, label: KIND[k].label })), value: e => e.kind },
    { id: 'project', label: 'Project', options: (projects ?? []).map(p => ({ value: p.id, label: p.name })), value: e => projectOf(e) },
    { kind: 'date-range', id: 'date', label: 'Date', value: e => e.startAt },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [projects, allTasks])
  if (!entries) return <Page title="Time"><Skeleton /></Page>

  const weekStart = addDays(-6)
  const week = entries.filter(e => e.startAt.slice(0, 10) >= weekStart).sort((a, b) => b.startAt.localeCompare(a.startAt))
  const byDay = new Map<string, TimeEntry[]>()
  for (const e of week) byDay.set(e.startAt.slice(0, 10), [...(byDay.get(e.startAt.slice(0, 10)) ?? []), e])
  const weekTotal = week.reduce((s, e) => s + dur(e, now), 0)
  const todayTotal = (byDay.get(todayIso()) ?? []).reduce((s, e) => s + dur(e, now), 0)
  const labelOf = (e: TimeEntry) => tasks?.find(t => t.id === e.taskId)?.title ?? (e.taskId ? 'Completed task' : e.note || projects?.find(p => p.id === e.projectId)?.name || 'No task')

  const running_ms = running ? dur(running, now) : 0
  const focusLeft = running?.kind === 'focus' ? focusMinutes(running) * 60_000 - running_ms : null

  const addManual = () => openForm({
    title: 'Log time',
    fields: [
      { key: 'taskId', label: 'Task', type: 'select', options: (tasks ?? []).map(t => ({ value: t.id, label: t.title })) },
      { key: 'date', label: 'Date', type: 'date', required: true, initial: todayIso(), half: true },
      { key: 'minutes', label: 'Minutes', required: true, placeholder: '45', half: true, numeric: true },
      { key: 'note', label: 'Note', placeholder: 'What you worked on' },
    ],
    submitLabel: 'Log time',
    onSubmit: async v => {
      const minutes = Number(v.minutes)
      if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 24 * 60) return 'Minutes must be between 1 and 1440'
      const start = new Date(`${v.date}T09:00:00`)
      await act('timeEntry.create', { taskId: v.taskId || null, kind: 'manual', note: v.note, startAt: start.toISOString(), endAt: new Date(start.getTime() + minutes * 60_000).toISOString() })
    },
  })

  return (
    <Page title="Time" actions={<Button variant="primary" icon={<Plus size={14} />} onClick={addManual}>Log time</Button>}>
      <section className="card timer-card">
        {running ? (
          <>
            <div className="timer-big mono" aria-live="off">{focusLeft !== null ? (focusLeft > 0 ? formatDuration(focusLeft) : 'Focus done') : formatDuration(running_ms)}</div>
            <div className="timer-what">
              <span className="label">{running.kind === 'focus' ? `Focus · ${focusMinutes(running)} min` : 'Tracking'}</span>
              <strong>{labelOf(running)}</strong>
            </div>
            <Button variant="primary" icon={<Square size={14} />} onClick={() => act('timer.stop', {}, { quiet: true })}>Stop</Button>
          </>
        ) : (
          <>
            <div className="timer-big mono faint">0:00</div>
            <div className="timer-what">
              <Select label="Task to track" value={taskId} allowEmpty="No task, just track time" options={(tasks ?? []).map(t => ({ value: t.id, label: t.title }))} onChange={setTaskId} />
            </div>
            <Button icon={<Brain size={14} />} onClick={() => act('timer.start', { taskId, kind: 'focus' }, { quiet: true })} title={`${FOCUS_MINUTES}-minute focus session`}>Focus {FOCUS_MINUTES}m</Button>
            <Button variant="primary" icon={<Play size={14} />} onClick={() => act('timer.start', { taskId }, { quiet: true })}>Start timer</Button>
          </>
        )}
      </section>

      <div className="kpis">
        <Kpi label="Today" value={formatDuration(todayTotal, false)} />
        <Kpi label="Last 7 days" value={formatDuration(weekTotal, false)} context={`${week.length} entr${week.length === 1 ? 'y' : 'ies'}`} />
      </div>

      <section className="section">
        <div className="section-head"><h2>Entries</h2></div>
        <DataTable<TimeEntry>
          label="Time entries" noun={['entry', 'entries']} data={entries} getRowId={e => e.id}
          columns={columns} filters={filters} searchPlaceholder="Search entries…" cards={false}
          defaultState={{ sort: { id: 'span', direction: 'desc' }, pageSize: 25 }}
          groupBy={e => dayLabel(e.startAt.slice(0, 10))}
          persistKey="time-entries" exportName="time-entries"
          rowActions={e => <IconButton small label="Delete entry" onClick={() => act('timeEntry.delete', { id: e.id })}><Trash2 size={14} /></IconButton>}
          bulkActions={() => [{ id: 'delete', label: 'Delete', icon: <Trash2 size={15} />, danger: true,
            run: (list, clear) => { actMany('timeEntry.delete', list.filter(e => e.endAt).map(e => ({ id: e.id })), 'Deleted {n} entries'); clear() } }]}
          empty={{ icon: <Timer size={20} />, title: 'No time tracked yet', body: `Start a timer on any task (▶ in its detail pane), run a ${FOCUS_MINUTES}-minute focus session, or log time by hand.`,
            action: <Button size="s" icon={<Plus size={14} />} onClick={addManual}>Log time</Button> }}
        />
      </section>
    </Page>
  )
}

export function Kpi({ label, value, context, tone }: { label: string; value: React.ReactNode; context?: React.ReactNode; tone?: 'good' | 'bad' | 'same' }) {
  return (
    // One look for every number tile: the StatCard from the design system.
    <StatCard label={label} value={value} hint={context && <span className={`kpi-context ${tone ?? ''}`}>{context}</span>} />
  )
}
