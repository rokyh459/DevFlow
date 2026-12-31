import React, { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Coffee, Pause, Play, Plus, SkipForward, Square, Timer as TimerIcon } from 'lucide-react'
import { armTimer, finishTimer } from '../notify'
import { getRoutinePrefs } from '@devflow/core/routine/prefs'
import { clockText, endsAt, getTimer, leftOf, type Timer } from '@devflow/core/routine/timer'
import { openForm } from '@devflow/kit/forms/FormDialog'
import { useNow } from '@devflow/kit/data/format'
import { act } from '@devflow/kit/data/hooks'
import { useRoute } from '@devflow/kit/routing/router'
import { IconButton } from '@devflow/ui'
import { useFloat } from './float'
import { useRunAt } from './shared'
import { isOn } from '@devflow/core/modules/flags'
import './routine.css'
import './styles/focus-pill.css'

/** A button of the timer. The worker is told when it ends, for when no page is open by then. */
export async function timerAct(name: 'start' | 'pause' | 'resume' | 'add' | 'stop' | 'skip', input: object = {}, quiet = true) {
  const done = await act(`timer.${name}`, input, { quiet })
  await armTimer().catch(() => {})
  return done
}
/** Undefined until it is known. */
export const useTimer = (): Timer | null | undefined => { const timer = useLiveQuery(getTimer, []); return timer && !isOn('routine.timer') ? null : timer }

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

/** On every page while a timer is there: in the corner, or where it was dragged. It also ends it on the second. */
export function TimerPill() {
  const timer = useTimer(), run = useRunAt(), route = useRoute(), float = useFloat<HTMLElement>('devflow:timer-spot')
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
  const pill = (
    <section ref={float.el} className="focus-pill" aria-label="Focus timer" data-break={rest || undefined}
      data-placed={!!float.spot || undefined} data-held={float.held || undefined}
      style={float.spot ? { '--x': float.spot.x, '--y': float.spot.y } as React.CSSProperties : undefined} {...float.drag}>
      <button type="button" className="focus-grip" data-grip="" aria-label="Move the timer" aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Home"
        onKeyDown={float.onKeyDown}><Icon size={15} aria-hidden="true" /></button>
      <div className="focus-pill-text"><Clock timer={timer} /><span title={timer.title}>{rest ? 'Break' : timer.title}{!timer.since && (timer.spent ? ' · Paused' : ' · Ready')}</span></div>
      {timer.since ? <IconButton small label="Pause the timer" onClick={() => void timerAct('pause')}><Pause size={14} /></IconButton>
        : <IconButton small label={timer.spent ? 'Resume the timer' : 'Start the timer'} onClick={() => void timerAct('resume')}><Play size={14} /></IconButton>}
      <IconButton small label="5 minutes more" onClick={() => void timerAct('add', { minutes: 5 })}><Plus size={14} /></IconButton>
      {timer.cycle && <IconButton small label={rest ? 'Back to work now' : 'Take the break now'} onClick={() => void timerAct('skip')}><SkipForward size={14} /></IconButton>}
      <IconButton small label="Stop the timer" onClick={() => void timerAct('stop', {}, false)}><Square size={13} /></IconButton>
    </section>
  )
  // Out of the corner, so toasts don't push it and it doesn't push them.
  return float.spot ? createPortal(pill, document.body) : pill
}
