import React, { useEffect } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Coffee, Pause, Play, Plus, SkipForward, Square, Timer as TimerIcon } from 'lucide-react'
import { armTimer, finishTimer } from '../../core/notify/sources/routine'
import { getRoutinePrefs } from '../../core/routine/prefs'
import { clockText, endsAt, getTimer, leftOf, type Timer } from '../../core/routine/timer'
import { openForm } from '../../app/FormDialog'
import { useNow } from '../../app/format'
import { act } from '../../app/hooks'
import { useRoute } from '../../app/router'
import { IconButton } from '../../ui'
import { useRunAt } from './shared'
import './routine.css'

/** A button of the timer. The worker is told when it ends, for when no page is open by then. */
export async function timerAct(name: 'start' | 'pause' | 'resume' | 'add' | 'stop' | 'skip', input: object = {}, quiet = true) {
  const done = await act(`timer.${name}`, input, { quiet })
  await armTimer().catch(() => {})
  return done
}
/** Undefined until it is known. */
export const useTimer = (): Timer | null | undefined => useLiveQuery(getTimer, [])

/** Asks how long, then starts: for a task, or for whatever is typed. */
export async function openFocus(on: { taskId?: string; title?: string } = {}) {
  const { focus } = await getRoutinePrefs()
  openForm({
    title: on.title ? `Focus on ${on.title}` : 'Focus timer', icon: <TimerIcon size={16} />, submitLabel: 'Start',
    fields: [
      ...(on.taskId ? [] : [{ key: 'title', label: 'What on', placeholder: 'Anything' }]),
      { key: 'minutes', label: 'Minutes', required: true, numeric: true, initial: String(focus.work) },
      { key: 'cycle', label: 'Take breaks', type: 'checkbox', initial: 'true', hint: `${focus.short} minutes after each round, ${focus.long} after ${focus.rounds}.` },
    ],
    onSubmit: async v => {
      const minutes = Number(v.minutes)
      if (!(minutes >= 1 && minutes <= 600)) return 'Choose between 1 and 600 minutes.'
      if (!await timerAct('start', { title: on.title ?? v.title ?? '', taskId: on.taskId ?? null, minutes, cycle: !!v.cycle })) return 'It wasn’t started.'
    },
  })
}

/** What is left, moving with the seconds. */
export function Clock({ timer }: { timer: Timer }) {
  const now = useNow(timer.since ? 1000 : 60_000)
  // The hook's time can be older than a timer that was just started.
  return <time className="focus-clock" role="timer">{clockText(leftOf(timer, Math.max(now, timer.since ? Date.parse(timer.since) : 0)))}</time>
}

/** In the corner of every page while a timer is there. It also ends it on the second. */
export function TimerPill() {
  const timer = useTimer(), run = useRunAt(), route = useRoute()
  const end = timer ? endsAt(timer) : null
  useEffect(() => {
    if (end === null) return
    const t = setTimeout(() => void finishTimer().catch(() => {}), Math.max(0, end - Date.now()) + 50)
    return () => clearTimeout(t)
  }, [timer?.id, end])
  if (!timer) return null
  // The guided run shows its own step's timer, large.
  if (route.path[0] === 'routine' && route.path[1] === 'run' && timer.habitId && timer.habitId === run?.habitId) return null
  const rest = timer.phase === 'break', Icon = rest ? Coffee : TimerIcon
  return (
    <section className="focus-pill" aria-label="Focus timer" data-break={rest || undefined}>
      <Icon size={15} aria-hidden="true" />
      <div className="focus-pill-text"><Clock timer={timer} /><span title={timer.title}>{rest ? 'Break' : timer.title}{!timer.since && (timer.spent ? ' · Paused' : ' · Ready')}</span></div>
      {timer.since ? <IconButton small label="Pause the timer" onClick={() => void timerAct('pause')}><Pause size={14} /></IconButton>
        : <IconButton small label={timer.spent ? 'Resume the timer' : 'Start the timer'} onClick={() => void timerAct('resume')}><Play size={14} /></IconButton>}
      <IconButton small label="5 minutes more" onClick={() => void timerAct('add', { minutes: 5 })}><Plus size={14} /></IconButton>
      {timer.cycle && <IconButton small label={rest ? 'Back to work now' : 'Take the break now'} onClick={() => void timerAct('skip')}><SkipForward size={14} /></IconButton>}
      <IconButton small label="Stop the timer" onClick={() => void timerAct('stop', {}, false)}><Square size={13} /></IconButton>
    </section>
  )
}
