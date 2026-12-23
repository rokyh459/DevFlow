import React from 'react'
import { CalendarCheck2 } from 'lucide-react'
import { db } from '../../database/db'
import { startsIn } from '../../core/model/cycle'
import { weekReview, weekText } from '../../core/model/review'
import { isLive } from '../../core/model/plan'
import type { Doc, Project } from '../../core/model/schemas'
import { localDay } from '../../core/model/stats'
import { periodStart, plusDays } from '../../core/routine/day'
import { getRoutinePrefs } from '../../core/routine/prefs'
import { openForm } from '../../app/FormDialog'
import { act, placeHref } from '../../app/hooks'
import { projectOptions } from '../../app/options'
import { navigate } from '../../app/router'

const WEEKS = 26, ALL = 'all'
/** A week's review, written from what DevFlow knows into a doc of the person's own to go on with. */
export async function openWeekReview(projects: Project[], at?: string) {
  const today = localDay(new Date()), first = periodStart(today, 'week', (await getRoutinePrefs()).weekStart)
  const weeks = Array.from({ length: WEEKS }, (_, i) => { const from = plusDays(first, -7 * i); return { value: from, label: `${i === 0 ? 'This week' : i === 1 ? 'Last week' : 'Week'}, ${weekText(from, plusDays(from, 6))}` } })
  openForm({
    title: 'Weekly review', description: 'A doc with what shipped, what is stuck and which pull requests wait.', icon: <CalendarCheck2 size={16} />, submitLabel: 'Write it',
    fields: [
      { key: 'week', label: 'Week', type: 'select', required: true, initial: first, options: weeks },
      { key: 'project', label: 'Projects', type: 'select', required: true, initial: at ?? ALL, options: [{ value: ALL, label: 'All projects' }, ...projectOptions(projects)] },
    ],
    onSubmit: async ({ week, project }) => {
      const one = project === ALL ? null : projects.find(p => p.id === project), to = plusDays(week, 6)
      const [all, tasks, milestones, repos, activity, statuses] = await Promise.all([db.projects.toArray(), db.tasks.toArray(), db.milestones.toArray(), db.repoCache.toArray(), db.activity.toArray(), db.statuses.toArray()])
      const about = one ? [one] : all.filter(isLive)
      const body = weekReview({
        from: week, to, today, projects: about, tasks, milestones, starts: startsIn(activity, statuses),
        // Two projects of one repo: its pull requests are told once.
        pulls: repos.flatMap(r => { const p = about.find(x => x.repo?.toLowerCase() === r.repo.toLowerCase()); return p ? [{ project: p, pulls: r.pulls }] : [] }),
      })
      const doc = await act<Doc>('doc.create', { title: `Week in review: ${weekText(week, to)}, ${to.slice(0, 4)}`, projectId: one?.id ?? null, template: 'blank', format: 'md', body })
      if (!doc) return 'The review couldn’t be saved.'
      navigate(placeHref(doc.projectId, 'docs', doc.id))
    },
  })
}
