import type { Pull } from '../github/repo'
import { lengthText, timeTaken } from './cycle'
import { isClosed } from './plan'
import type { Milestone, Project, Task } from './schemas'
import { localDay } from './stats'

/** A week in review, as Markdown for a doc: what shipped, what is stuck, and which pull requests wait. */
export interface ReviewInput {
  /** The first and last day of the week, YYYY-MM-DD. */
  from: string; to: string; today: string
  projects: Project[]; tasks: Task[]; milestones: Milestone[]
  /** Pull requests of each project's repo, as last read from GitHub. */
  pulls: { project: Project; pulls: Pull[] }[]
  starts?: Map<string, string>
}
const DAY = 86_400_000, QUIET_DAYS = 7
/** Titles are text here, whatever is in them. */
const plain = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/([\\`*_[\]<>#|~$])/g, '\\$1')
const dayText = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
export const weekText = (from: string, to: string) => `${dayText(from)} – ${dayText(to)}`

export function weekReview({ from, to, today, projects, tasks, milestones, pulls, starts }: ReviewInput): string {
  const project = new Map(projects.map(p => [p.id, p])), byId = new Map(tasks.map(t => [t.id, t]))
  const inWeek = (at: string | null | undefined) => !!at && localDay(at) >= from && localDay(at) <= to
  const mine = tasks.filter(t => !t.deletedAt && t.projectId && project.has(t.projectId)), open = mine.filter(t => !isClosed(t))
  const name = (t: Task) => `${t.number ? `**${project.get(t.projectId!)!.key}-${t.number}** ` : ''}${plain(t.title)}`
  const since = (at: string) => Math.max(0, Math.round((Date.parse(`${today}T12:00:00`) - Date.parse(`${localDay(at)}T12:00:00`)) / DAY))
  /** Lists by project, in the order the projects have; one project needs no heading. */
  const grouped = (lines: { id: string; text: string }[]) => projects.flatMap(p => { const of = lines.filter(l => l.id === p.id); return of.length ? [`${projects.length > 1 ? `### ${plain(p.name)}\n\n` : ''}${of.map(l => `- ${l.text}`).join('\n')}`] : [] }).join('\n\n')

  const done = mine.filter(t => t.status === 'Done' && inWeek(t.completedAt)).sort((a, b) => a.completedAt!.localeCompare(b.completedAt!))
  const reached = milestones.filter(m => !m.deletedAt && project.has(m.projectId) && inWeek(m.completedAt))
  const merged = pulls.flatMap(x => x.pulls.filter(p => inWeek(p.mergedAt)).map(p => ({ id: x.project.id, p })))
  const shipped = [
    ...reached.map(m => ({ id: m.projectId, text: `Milestone reached: **${plain(m.title)}**` })),
    ...done.map(t => { const took = timeTaken(t, starts); return { id: t.projectId!, text: `${name(t)}${took === null ? '' : ` (${[t.size, lengthText(took)].filter(Boolean).join(', ')})`}` } }),
    ...merged.map(({ id, p }) => ({ id, text: `Merged [#${p.number}](${p.url}) ${plain(p.title)}` })),
  ]

  const stuck = open.flatMap(t => {
    const waits = t.blockedBy.map(id => byId.get(id)).filter((b): b is Task => !!b && !b.deletedAt && !isClosed(b)), doing = t.status === 'In Progress' || t.status === 'In Review'
    const why = [doing && since(t.updatedAt) >= QUIET_DAYS && `${t.status.toLowerCase()}, nothing changed for ${count(since(t.updatedAt), 'day')}`,
      doing && waits.length > 0 && `waits for ${waits.map(name).join(', ')}`, t.dueDate && t.dueDate < today && `was due ${dayText(t.dueDate)}`].filter(Boolean)
    return why.length ? [{ id: t.projectId!, text: `${name(t)}: ${why.join('; ')}` }] : []
  })
  const waiting = pulls.flatMap(x => x.pulls.filter(p => p.state === 'open').sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(p => {
    const why = p.draft ? 'draft' : p.checks === 'failing' ? 'checks fail' : p.mergeable === false ? 'has conflicts' : p.review === 'changes' ? 'changes asked' : p.review === 'approved' ? 'ready to merge' : 'waits for a review'
    return { id: x.project.id, text: `[#${p.number}](${p.url}) ${plain(p.title)}: ${why}, open for ${count(since(p.createdAt), 'day')}` }
  }))

  // Only what shipped can be told for a week that is over; the rest is how it stands now.
  const now = to < today ? ` as of ${dayText(today)}` : ''
  return [
    `${count(done.length, 'task')} finished${merged.length ? `, ${count(merged.length, 'pull request')} merged` : ''}${reached.length ? `, ${count(reached.length, 'milestone')} reached` : ''}. ${count(mine.filter(t => inWeek(t.createdAt)).length, 'task')} added.`,
    `## Shipped\n\n${grouped(shipped) || 'Nothing was finished this week.'}`,
    `## Stuck${now}\n\n${grouped(stuck) || 'Nothing is stuck.'}`,
    `## Pull requests waiting${now}\n\n${grouped(waiting) || 'None are open.'}`,
    '## Next week\n\n- ',
  ].join('\n\n')
}
