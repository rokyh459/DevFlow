import { execute } from '@devflow/core/actions/registry'
import { ruleOn } from '@devflow/core/routine/schedule'
import { db } from '@devflow/core/database/db'
import type { WorkerPart } from '@devflow/core/modules/worker'
import { fillHabits } from './actions/autoHabits'
import { syncRoutines } from './calendar'
import { armTimer, finishTimer, isTimerAlarm, remindLater, routineAhead, routineSource } from './notify'

export const routineWorker: WorkerPart = {
  tick: [
    { module: 'routine.timer', name: 'focus timer', run: finishTimer },
    // Before the reminders, so none comes for what is done.
    { module: 'routine.auto', name: 'habits that check themselves', run: ({ read }) => fillHabits({ read }) },
  ],
  follow: [{ module: 'routine.auto', tables: ['tasks', 'days', 'habits', 'routines'], key: 'habits', delay: 300, run: () => fillHabits() }],
  alarm: [{ module: 'routine.timer', is: isTimerAlarm, run: finishTimer }],
  acted: [{ module: 'routine.timer', is: a => a.startsWith('timer.'), run: armTimer }],
  notices: [{ module: 'routine', name: 'routine', now: () => routineSource(), ahead: routineAhead }],
  buttons: [{ module: 'routine', kinds: ['app.routine', 'app.habit'], press }],
  calendar: [{ module: 'routine.calendar', name: 'routines in the calendar', tables: ['routines', 'habits'], sync: syncRoutines }],
}

/** Start, Done or Later. Which buttons there are: notify.ts. */
async function press(row: { route: string | null }, button: number, open: () => Promise<unknown>) {
  const [path, query] = (row.route ?? '').split('?'), params = new URLSearchParams(query), date = params.get('day')!
  const run = path.startsWith('routine/run/') ? path.slice('routine/run/'.length) : null, habitId = params.get('habit')
  if (run && button === 0) return open()
  const habit = habitId ? await db.habits.get(habitId) : undefined
  if (!habit) return remindLater('routine', run ?? params.get('free')!, date)
  const { measure, target } = ruleOn(habit, null, date)
  if (button === 1 || measure === 'number') return remindLater('habit', habit.id, date)
  await execute('day.log', { habitId: habit.id, date, value: measure === 'check' ? 1 : target ?? 1 })
}
