import React, { useState } from 'react'
import { Brain, Pause, Play, RotateCcw, Check, PartyPopper, X, BellRing } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../database/db'
import { markRead } from '../core/notifications'
import { nextTask } from '../background/focus'
import { useUi } from '../app/state'
import type { Task, TimeEntry } from '../core/model/schemas'
import { focusEndsAt, focusMinutes, FOCUS_MINUTES } from '../core/time'
import { act, useRecords } from '../app/hooks'
import { formatDuration, useNow, useRunningTimer, useTaskTimer } from '../app/format'
import { Button, IconButton } from '../ui'
import { Meter, isOpenTask } from './parts'
import { open } from './nav'

const MINUTES_KEY = 'devflow-focus-minutes'
const PRESETS = [15, 25, 45, 60]
const lastMinutes = () => Number(localStorage.getItem(MINUTES_KEY)) || FOCUS_MINUTES

export const startFocus = (taskId: string | null, minutes: number) => {
  localStorage.setItem(MINUTES_KEY, String(minutes))
  return act('timer.start', { taskId, kind: 'focus', minutes }, { quiet: true })
}

/** Time left in a focus session, never below zero. */
const focusLeft = (entry: TimeEntry, now: number) => Math.max(0, focusEndsAt(entry) - now)

/**
 * A task's clock. The counter adds up every session on the task: Pause and Start again keep counting, only
 * Reset goes back to zero. Focus runs a countdown of the minutes you pick and notifies you when it's over.
 */
export function TaskTimer({ task }: { task: Task }) {
  const { ms, running, now } = useTaskTimer(task.id, task.timerResetAt)
  const [picking, setPicking] = useState(false)
  const focus = running?.kind === 'focus' ? running : null
  const openTask = isOpenTask(task)
  if (!openTask && !ms) return null

  const reset = () => act('timer.reset', { taskId: task.id })
  const state = focus ? 'Focus' : running ? 'Running' : ms ? 'Paused' : 'Not started'

  return (
    <section className="p-clock" data-state={focus ? 'focus' : running ? 'running' : 'idle'} aria-label="Timer">
      <div className="p-clock-top">
        <div className="p-clock-read">
          <span className="p-clock-time" aria-live="off">{formatDuration(focus ? focusLeft(focus, now) : ms)}</span>
          <span className="p-clock-state">
            {running && <span className="p-pulse" />}
            {focus ? <>Left of {focusMinutes(focus)} min focus · <span className="mono">{formatDuration(ms)}</span> on this task</> : state}
          </span>
        </div>
        {ms > 0 && <IconButton small label="Reset the counter to 0:00 (tracked time is kept)" onClick={reset}><RotateCcw size={13} /></IconButton>}
      </div>
      {focus && <Meter value={focusMinutes(focus) * 60_000 - focusLeft(focus, now)} max={focusMinutes(focus) * 60_000} label="Focus progress" />}

      {openTask && (
        <div className="p-clock-actions">
          {running ? (
            <Button small variant="primary" icon={<Pause size={12} />} onClick={() => act('timer.stop', {}, { quiet: true })}>Pause</Button>
          ) : (
            <Button small variant="primary" icon={<Play size={12} />} onClick={() => act('timer.start', { taskId: task.id }, { quiet: true })}>
              {ms ? 'Resume' : 'Start timer'}
            </Button>
          )}
          {!focus && (
            <Button small icon={<Brain size={12} />} aria-expanded={picking} onClick={() => setPicking(p => !p)}>Focus…</Button>
          )}
          {running && (
            <Button small variant="ghost" icon={<Check size={12} />}
              onClick={async () => { await act('timer.stop', {}, { quiet: true }); act('task.update', { id: task.id, status: 'Done' }) }}>Done</Button>
          )}
        </div>
      )}
      {picking && !focus && <FocusPicker onStart={m => { setPicking(false); startFocus(task.id, m) }} />}
    </section>
  )
}

/** Choose how long to focus: a few presets, or any number of minutes. */
export function FocusPicker({ onStart }: { onStart: (minutes: number) => void }) {
  const [minutes, setMinutes] = useState(lastMinutes)
  const valid = Number.isInteger(minutes) && minutes >= 1 && minutes <= 480
  return (
    <form className="p-focus-pick" onSubmit={e => { e.preventDefault(); if (valid) onStart(minutes) }}>
      <div className="p-focus-presets" role="group" aria-label="Focus length">
        {PRESETS.map(m => (
          <button key={m} type="button" className="p-preset" aria-pressed={minutes === m} onClick={() => setMinutes(m)}>{m}m</button>
        ))}
        <label className="p-preset-custom">
          <input type="number" min={1} max={480} value={Number.isNaN(minutes) ? '' : minutes} aria-label="Focus minutes"
            onChange={e => setMinutes(e.target.valueAsNumber)} />
          <span>min</span>
        </label>
      </div>
      <Button small type="submit" variant="primary" icon={<Brain size={12} />} disabled={!valid}>Focus {valid ? `${minutes} min` : ''}</Button>
      <p className="p-focus-note">
        A reminder pops up when time’s up, on any website, even with DevFlow closed.{' '}
        <button type="button" className="link-btn" onClick={() => { const ws = useUi.getState().workspaceId; if (ws) testReminder(ws) }}><BellRing size={11} /> Test reminder</button>
      </p>
    </form>
  )
}

/** The bar under the header while a timer runs: the task's counter (or focus countdown), pause, done. */
export function TimerStrip() {
  const running = useRunningTimer()
  const tasks = useRecords('task', t => t.id === running?.taskId, [running?.taskId])
  const task = running?.taskId ? tasks?.[0] : undefined
  const { ms } = useTaskTimer(task?.id, task?.timerResetAt)
  const now = useNow()
  if (!running) return null
  const focus = running.kind === 'focus'
  const shown = focus ? focusLeft(running, now) : task ? ms : now - Date.parse(running.startAt)
  return (
    <div className="p-timer" data-focus={focus || undefined}>
      <span className="p-pulse" />
      <span className="p-timer-time">{formatDuration(shown)}</span>
      {focus && <span className="p-token">{focusMinutes(running)}m focus</span>}
      {task ? (
        <button type="button" className="p-timer-task" onClick={() => open({ kind: 'task', id: task.id })}>{task.title}</button>
      ) : <span className="p-timer-task">{running.note || (focus ? 'Focus session' : 'Timer running')}</span>}
      {task && isOpenTask(task) && (
        <IconButton small label="Pause and mark done" onClick={async () => { await act('timer.stop', {}, { quiet: true }); act('task.update', { id: task.id, status: 'Done' }) }}><Check size={13} /></IconButton>
      )}
      <IconButton small label="Pause timer" onClick={() => act('timer.stop', {}, { quiet: true })}><Pause size={12} /></IconButton>
    </div>
  )
}

const isReminderWindow = () => new URLSearchParams(location.search).has('reminder')

/**
 * "Focus done": shown at the top of the popup after a session ends (and in the reminder window DevFlow opens when
 * Chrome can't show notifications). One click starts the next task or a few more minutes.
 */
export function FocusDoneBanner() {
  const ws = useUi(s => s.workspaceId)
  const done = useLiveQuery(async () => {
    if (!ws) return null
    const since = new Date(Date.now() - 45 * 60_000).toISOString()
    const list = await db.notifications.where('workspaceId').equals(ws).filter(n => n.kind === 'focus' && !n.readAt && n.at >= since).toArray()
    return list.sort((a, b) => b.at.localeCompare(a.at))[0] ?? null
  }, [ws])
  const next = useLiveQuery(async () => (ws && done ? nextTask(ws, done.targetType === 'task' ? done.targetId : null) : null), [ws, done?.id])
  if (!done || !ws) return null

  const finish = async (choice?: 'next' | 'more') => {
    const all = await db.notifications.where('workspaceId').equals(ws).filter(n => n.kind === 'focus' && !n.readAt).toArray()
    await markRead(ws, all.map(n => n.id))
    if (choice) {
      const minutes = Number(/^(\d+)/.exec(done.title)?.[1]) || undefined
      await chrome.runtime.sendMessage({ type: 'devflow:focus-continue', workspaceId: ws, choice, taskId: done.targetType === 'task' ? done.targetId : null, nextId: next?.id ?? null, minutes })
    }
    if (isReminderWindow()) window.close()
  }

  return (
    <section className="p-done" role="alert">
      <div className="p-done-head">
        <span className="p-done-icon"><PartyPopper size={16} /></span>
        <div className="p-done-text">
          <strong>{done.title}</strong>
          <span>{done.body}</span>
        </div>
        <IconButton small label="Dismiss" onClick={() => finish()}><X size={13} /></IconButton>
      </div>
      <div className="p-done-actions">
        {next && <Button small variant="primary" icon={<Brain size={12} />} onClick={() => finish('next')}>Focus on: {next.title.length > 26 ? `${next.title.slice(0, 24)}…` : next.title}</Button>}
        <Button small onClick={() => finish('more')}>+5 min</Button>
        <Button small variant="ghost" onClick={() => finish()}>Take a break</Button>
      </div>
    </section>
  )
}

/** Fire a sample reminder, so you can see that Chrome and your system let it through. */
export async function testReminder(workspaceId: string) {
  const res = await chrome.runtime.sendMessage({ type: 'devflow:focus-test', workspaceId }).catch(e => ({ ok: false, error: (e as Error).message }))
  const { toast } = useUi.getState()
  if (res?.ok && res.shown) toast({ text: 'Test reminder sent. Didn’t see it? Turn on Chrome in Windows Settings → System → Notifications, and turn off Do not disturb.' })
  else toast({ text: 'Chrome blocks DevFlow notifications. Reminders will open a small DevFlow window instead. Allow them in chrome://settings/content/notifications.', tone: 'error' })
}

/** The running timer as a compact chip in the header: time (or focus countdown), open its task, pause. */
export function TimerChip() {
  const running = useRunningTimer()
  const tasks = useRecords('task', t => t.id === running?.taskId, [running?.taskId])
  const task = running?.taskId ? tasks?.[0] : undefined
  const { ms } = useTaskTimer(task?.id, task?.timerResetAt)
  const now = useNow()
  if (!running) return null
  const focus = running.kind === 'focus'
  const shown = focus ? focusLeft(running, now) : task ? ms : now - Date.parse(running.startAt)
  const what = task?.title ?? running.note ?? (focus ? 'Focus session' : 'Timer')
  return (
    <div className="p-chip-timer" data-focus={focus || undefined}>
      <button type="button" className="p-chip-timer-main" disabled={!task}
        onClick={() => task && open({ kind: 'task', id: task.id })}
        title={focus ? `${focusMinutes(running)} min focus · ${what}` : what}
        aria-label={`${focus ? 'Focus' : 'Timer'} ${formatDuration(shown)}${focus ? ' left' : ''} on ${what}. Open task`}>
        <span className="p-pulse" />
        {focus && <Brain size={12} />}
        <span className="p-chip-timer-time">{formatDuration(shown)}</span>
      </button>
      <IconButton small label="Pause timer" onClick={() => act('timer.stop', {}, { quiet: true })}><Pause size={11} /></IconButton>
    </div>
  )
}
