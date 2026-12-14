import React, { useState } from 'react'
import { Play, Square, Timer, Plus, Trash2, Brain } from 'lucide-react'
import type { TimeEntry } from '../../core/model/schemas'
import { Page, formatDuration, useNow, useRunningTimer } from '../../app/Shell'
import { act, useRecords } from '../../app/hooks'
import { openForm } from '../../app/FormDialog'
import { Button, EmptyState, IconButton, Select, Skeleton, StatCard } from '../../ui'
import { addDays, todayIso } from '../tasks/TaskRow'

export { FOCUS_MINUTES } from '../../core/actions/entities'
import { FOCUS_MINUTES } from '../../core/actions/entities'
import { focusMinutes } from '../../core/time'
const dur = (e: TimeEntry, now: number) => (e.endAt ? Date.parse(e.endAt) : now) - Date.parse(e.startAt)

/** Time: the running timer (or start one), focus sessions, and this week's entries by day. */
export function Time() {
  const running = useRunningTimer()
  const now = useNow()
  const entries = useRecords('timeEntry')
  const tasks = useRecords('task', t => t.status !== 'Done')
  const projects = useRecords('project')
  const [taskId, setTaskId] = useState<string | null>(null)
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

      {[...byDay].map(([day, list]) => (
        <section key={day} className="section">
          <div className="section-head">
            <h2>{day === todayIso() ? 'Today' : new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</h2>
            <span className="mono muted">{formatDuration(list.reduce((s, e) => s + dur(e, now), 0), false)}</span>
          </div>
          <div className="rows">
            {list.map(e => (
              <div key={e.id} className="row">
                {e.kind === 'focus' ? <Brain size={14} className="faint" /> : <Timer size={14} className="faint" />}
                <div className="row-main"><span className="row-title">{labelOf(e)}</span></div>
                <div className="row-meta">
                  <span className="mono hide-narrow">{new Date(e.startAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}{e.endAt ? `–${new Date(e.endAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` : ' →'}</span>
                  <span className="mono" style={{ color: 'var(--text)', minWidth: '4rem', textAlign: 'right' }}>{formatDuration(dur(e, now), !e.endAt)}</span>
                  <IconButton small label="Delete entry" className="row-actions" onClick={() => act('timeEntry.delete', { id: e.id })}><Trash2 size={13} /></IconButton>
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
      {!week.length && <EmptyState icon={<Timer size={18} />} title="No time tracked this week">Start a timer on any task (▶ in its detail pane), run a {FOCUS_MINUTES}-minute focus session, or log time by hand.</EmptyState>}
    </Page>
  )
}

export function Kpi({ label, value, context, tone }: { label: string; value: React.ReactNode; context?: React.ReactNode; tone?: 'good' | 'bad' | 'same' }) {
  return (
    // One look for every number tile: the StatCard from the design system.
    <StatCard label={label} value={value} hint={context && <span className={`kpi-context ${tone ?? ''}`}>{context}</span>} />
  )
}
