import { useMemo } from 'react'
import { standingOf, type Standing } from '@devflow/core/routine/streak'
import { useNow } from '@devflow/kit/data/format'
import { useRecords } from '@devflow/kit/data/hooks'
import { todayOf, useRoutinePrefs } from './shared'

/** Everything the routine's pages read. Undefined until it has been. `today` moves on by itself when the day ends. */
export function useRoutineData() {
  const routines = useRecords('routine'), habits = useRecords('habit'), list = useRecords('day')
  const prefs = useRoutinePrefs()
  useNow()
  const today = todayOf(prefs)
  const days = useMemo(() => new Map(list?.map(d => [d.date, d])), [list])
  const standings = useMemo(() => {
    const byId = new Map(routines?.map(r => [r.id, r]))
    return new Map<string, Standing>(habits?.map(h => [h.id, standingOf(h, byId.get(h.routineId ?? ''), days, today, prefs)]))
  }, [routines, habits, days, today, prefs])
  return useMemo(() => routines && habits && list && { routines, habits, days, prefs, today, standings }, [routines, habits, list, days, prefs, today, standings])
}
export type RoutineData = NonNullable<ReturnType<typeof useRoutineData>>
