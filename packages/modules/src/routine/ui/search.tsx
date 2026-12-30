import { NotebookPen, Repeat } from 'lucide-react'
import { isLive } from '@devflow/core/model/plan'
import { isWritten } from '@devflow/core/routine/insights'
import { db } from '@devflow/core/database/db'
import { navigate } from '@devflow/kit/routing/router'
import type { Entry } from '@devflow/kit/registry/search'
import { isOn } from '@devflow/core/modules/flags'
import { dayText } from './shared'

const forms = () => import('./forms')
/** Agents search the same records as people, but not these: a person's day is their own. */
export async function routineEntries(): Promise<Entry[]> {
  const [routines, habits, journals] = await Promise.all([db.routines.toArray(), db.habits.toArray(), isOn('routine.journal') ? db.journals.toArray() : []]), names = new Map(routines.map(r => [r.id, r.title]))
  return [
    ...routines.filter(isLive).map(r => ({ id: r.id, label: r.title, keys: ['routine'], icon: <Repeat size={15} />, group: 'Routines', open: () => void forms().then(m => m.openRoutine(r)) })),
    ...habits.filter(isLive).map(h => ({ id: h.id, label: h.title, keys: ['habit'], hint: h.routineId ? names.get(h.routineId) : undefined, icon: <Repeat size={15} />, group: 'Habits', open: () => void forms().then(m => m.openHistory(h.id)) })),
    ...journals.filter(j => isLive(j) && isWritten(j)).map(j => ({ id: j.id, label: `Journal, ${j.kind === 'week' ? 'week of ' : ''}${dayText(j.date)}`, body: [j.body, ...j.answers.map(a => a.answer)].join(' '), keys: ['journal'], icon: <NotebookPen size={15} />, group: 'Journal', open: () => navigate(`routine/journal?day=${j.date}${j.kind === 'week' ? '&kind=week' : ''}`) })),
  ]
}
