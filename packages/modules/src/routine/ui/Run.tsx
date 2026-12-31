import React from 'react'
import { ArrowLeft, Check, ListChecks, Pause, Play, Plus, SkipForward } from 'lucide-react'
import { setKV } from '@devflow/core/database/db'
import { targetText } from '@devflow/core/routine/schedule'
import { spentOf } from '@devflow/core/routine/timer'
import { dayView, type Item } from '@devflow/core/routine/today'
import { Page } from '@devflow/kit/layout/Page'
import { href, useRoute } from '@devflow/kit/routing/router'
import { KeyHint, PageCommands } from '@devflow/kit/shortcuts/shortcuts'
import { onPhone } from '@devflow/kit/routing/surface'
import { act } from '@devflow/kit/data/hooks'
import { Card, Button, ButtonLink, EmptyState } from '@devflow/ui'
import { useRoutineData } from './data'
import { Clock, timerAct, useTimer } from './Focus'
import { isOn } from '@devflow/core/modules/flags'
import { clear, HabitMark, HabitValue } from './HabitRow'
import { RUN_KEY, useRunAt } from './shared'

const isOpen = (i: Item) => i.state === 'left' && !i.spare
/** How long a step is timed for: what is missing of its time, or what it was said to take. */
export const stepMinutes = (i: Item) => (i.rule.measure === 'timer' ? Math.max(0, Math.ceil((i.rule.target ?? 0) - (i.entry?.value ?? 0))) : i.at?.minutes || i.habit.minutes || 0)

/** A routine done one habit at a time. Where it is is kept, so it goes on from there in any page or the popup. */
export function RunPage({ id }: { id: string }) {
  const data = useRoutineData(), at = useRunAt(), timer = useTimer(), asked = useRoute().params.get('day')
  const routine = data?.routines.find(r => r.id === id)
  const back = onPhone() ? undefined : <ButtonLink href={href('routine')} icon={<ListChecks size={14} />}>Today</ButtonLink>
  if (!data || at === undefined || timer === undefined) return <Page title={routine?.title ?? 'Routine'} icon={ListChecks} actions={back}>{null}</Page>

  const date = asked && data.days.has(asked) && asked < data.today ? asked : data.today
  // Something to avoid is no step: there is nothing to do.
  const steps = !routine ? [] : dayView(data.routines, data.habits, data.days, date, data.prefs).parts.flatMap(p => p.groups).find(g => g.routine?.id === id)?.items.filter(i => i.rule.measure !== 'avoid' && !i.spare) ?? []
  if (!routine || !steps.length) return (
    <Page title={routine?.title ?? 'Routine'} icon={ListChecks} actions={back}>
      <EmptyState art="clear" title={routine ? 'Nothing to do in it today' : 'This routine isn’t here any more'}>{routine ? 'No habits today, or it is paused.' : 'It may be in Trash.'}</EmptyState>
    </Page>
  )

  const mine = at?.routineId === id && at.date === date, open = steps.filter(isOpen)
  const kept = mine ? steps.findIndex(s => s.habit.id === at.habitId) : -1
  const index = kept >= 0 ? kept : mine && at.habitId === null ? -1 : steps.findIndex(isOpen)
  const item = steps[index] as Item | undefined, own = item && timer?.habitId === item.habit.id ? timer : null

  /** To another step, or the end. The time of this one is written down first; the next one's starts if the person wants. */
  const go = async (to: Item | undefined, onward = false) => {
    if (own && !await timerAct('stop')) return
    await setKV(RUN_KEY, { routineId: id, date, habitId: to?.habit.id ?? null })
    // A timer on something else is left alone.
    if (onward && to && date === data.today && data.prefs.focus.autoStep && isOn('routine.timer') && stepMinutes(to) && (own || !timer)) await time(to)
  }
  const time = (i: Item) => timerAct('start', { habitId: i.habit.id, title: i.habit.title, minutes: stepMinutes(i), cycle: false })
  const next = () => go(steps.slice(index + 1).find(isOpen), true)
  const done = async (i: Item) => {
    const { measure, target } = i.rule
    // Stopping adds the minutes; what is asked for is the least that is written down.
    const worked = own && measure === 'timer' ? Math.round(spentOf(own, Date.now()) / 60) : 0
    const value = measure === 'check' ? 1 : Math.max(target ?? 1, (i.entry?.value ?? 0) + worked)
    if (own && !await timerAct('stop')) return
    if (await act('day.log', { habitId: i.habit.id, date, value }, { quiet: true })) await next()
  }
  // Its timer first: minutes written down after the skip would take it back.
  const skip = async (i: Item) => { if ((!own || await timerAct('stop')) && await act('day.log', { habitId: i.habit.id, date, skipped: true }, { quiet: true })) await next() }

  const minutes = item ? stepMinutes(item) : 0, timedBefore = !!item && Object.values(data.days.get(date)?.focus ?? {}).some(f => f.habitId === item.habit.id)
  const checks = !!item && isOpen(item) && item.rule.measure !== 'number', timed = !!item && isOpen(item) && minutes > 0 && date === data.today && isOn('routine.timer')
  return (
    <Page title={routine.title} icon={ListChecks} actions={back}>
      <PageCommands runs={{
        'run.done': checks && (() => done(item)), 'run.next': !!item && next, 'run.back': !!item && index > 0 && (() => go(steps[index - 1])), 'run.skip': !!item && isOpen(item) && (() => skip(item)),
        'run.timer': own ? () => timerAct(own.since ? 'pause' : 'resume') : timed && (() => time(item)),
      }} />
      <Card padding="l" className="guided">
        <ol className="guided-steps" aria-label="Steps">
          {steps.map((s, i) => <li key={s.habit.id}><button type="button" data-state={s.state} aria-current={i === index ? 'step' : undefined} aria-label={`${s.habit.title}${isOpen(s) ? '' : `, ${s.state}`}`} title={s.habit.title} onClick={() => void go(s)} /></li>)}
        </ol>
        {item ? <>
          <div className="guided-step" aria-live="polite">
            <p className="guided-count">Step {index + 1} of {steps.length}</p>
            <HabitMark habit={item.habit} color={routine.color} />
            <h2>{item.habit.title}</h2>
            <p className="routine-meta">{[item.rule.measure === 'check' ? '' : targetText({ ...item.habit, ...item.rule }), item.state === 'done' ? 'Done' : item.state === 'skipped' ? 'Skipped' : ''].filter(Boolean).join(' · ')}</p>
          </div>
          {own ? <div className="guided-timer">
            <Clock timer={own} />
            <span>
              {own.since ? <Button small icon={<Pause size={14} />} onClick={() => void timerAct('pause')}>Pause</Button> : <Button small icon={<Play size={14} />} onClick={() => void timerAct('resume')}>Resume</Button>}
              <Button small variant="ghost" icon={<Plus size={14} />} onClick={() => void timerAct('add', { minutes: 5 })}>5 min</Button>
            </span>
          </div> : timed && <Button icon={<Play size={14} />} onClick={() => void time(item)}>{timedBefore ? `Another ${minutes} min` : `Start ${minutes} min`}</Button>}
          {(item.rule.measure === 'amount' || item.rule.measure === 'number') && item.state !== 'skipped' && <HabitValue key={item.habit.id} item={item} />}
          <div className="guided-actions">
            <Button variant="ghost" icon={<ArrowLeft size={14} />} disabled={!index} onClick={() => void go(steps[index - 1])}>Back</Button>
            {isOpen(item) && <Button variant="ghost" icon={<SkipForward size={14} />} title="Not today. It counts as skipped." onClick={() => void skip(item)}>Skip</Button>}
            {checks ? <>
              <Button variant="ghost" title="Leave it open and go on" onClick={() => void next()}>Not now</Button>
              <KeyHint id="run.done"><Button variant="primary" icon={<Check size={14} />} onClick={() => void done(item)}>Done</Button></KeyHint>
            </> : <>
              {!isOpen(item) && item.rule.measure !== 'number' && <Button variant="ghost" onClick={() => void (item.state === 'skipped' ? act('day.log', { habitId: item.habit.id, date, skipped: false }, { quiet: true }) : clear(item))}>{item.state === 'skipped' ? 'Don’t skip' : 'Not done'}</Button>}
              <Button variant="primary" onClick={() => void next()}>Next</Button>
            </>}
          </div>
        </> : <EmptyState art="clear" title={open.length ? `${steps.length - open.length} of ${steps.length} done` : `${routine.title} is done`}
          actions={open.length ? <Button variant="primary" onClick={() => void go(open[0], true)}>Do what is left</Button> : <ButtonLink variant="primary" href={href('routine')}>Back to today</ButtonLink>}>
          {open.length ? `Still open: ${open.map(i => i.habit.title).join(', ')}.` : 'Nothing is left in it.'}
        </EmptyState>}
      </Card>
    </Page>
  )
}
