import type { Builder } from './builder'
import type { ActionResults } from '../../actions/results'
import { z } from 'zod'
import { READ, toSchema } from './shape'
import { getProject, allTasks } from './context'
import type { Task } from '../../model/schemas'
import { isClosed, progressOf, buildPlan } from '../../model/plan'
import { own, brief, keyOr } from './tell'
import { today, projectId, taskId, TASK_KEY } from './ids'
import { getAction } from '../../actions/registry'
import { findTask } from '../../query'
import { db } from '../../database/db'

/** A plan as an agent sent it; the action checks it. */
interface SentPlan { projectId?: string; phases?: { milestones?: { tasks?: { id?: string; blockedBy?: string[] }[] }[] }[] }

/** The roadmap and the lists of tasks. */
export function addPlan({ add, tools, action, write }: Builder) {
  add('roadmap_get', 'Read a roadmap', 'A project’s phases, milestones and tasks in order, with progress and what waits for what.',
    z.object({ projectId: z.string(), closed: z.boolean().default(false).describe('Include finished tasks') }).strict(), READ,
    async i => {
      const p = await getProject(i.projectId)
      const { list, byId } = await allTasks()
      const mine = list.filter(t => t.projectId === p.id)
      const show = (t: Task) => i.closed || !isClosed(t)
      return {
        project: { key: p.key, name: p.name, goal: p.goal }, progress: progressOf(mine).percent,
        phases: buildPlan(await own('phases', p.id), await own('milestones', p.id), mine, today()).map(x => ({
          id: x.phase?.id ?? null, title: x.phase?.title ?? 'Milestones without a phase', goal: x.phase?.goal, progress: x.progress.percent,
          milestones: x.milestones.map(m => ({
            id: m.milestone.id, title: m.milestone.title, finishLine: m.milestone.finishLine, targetDate: m.milestone.targetDate, state: m.state, progress: `${m.progress.done}/${m.progress.total}`,
            tasks: m.tasks.filter(t => !t.parentId && show(t)).map(t => brief(t, p, byId)),
          })),
        })),
        withoutMilestone: mine.filter(t => !t.milestoneId && !t.parentId && show(t)).map(t => brief(t, p, byId)),
      }
    })
  tools.push({
    ...(() => { const def = getAction('roadmap.apply')!; return { name: 'roadmap_apply', title: def.title, description: `${def.description} Read guide({ topic: "roadmap" }) first.`, inputSchema: toSchema(def.input) } })(),
    annotations: { destructiveHint: false, openWorldHint: false }, covers: ['roadmap.apply'],
    async run(raw, agent) {
      const input = structuredClone(raw ?? {}) as SentPlan
      if (typeof input.projectId === 'string') input.projectId = await projectId(input.projectId)
      // Keys of existing tasks are fine too; refs of this call are left for the action.
      for (const t of (input.phases ?? []).flatMap(p => p?.milestones ?? []).flatMap(m => m?.tasks ?? [])) {
        if (typeof t?.id === 'string') t.id = await taskId(t.id)
        if (Array.isArray(t?.blockedBy)) t.blockedBy = await Promise.all(t.blockedBy.map(async b => (TASK_KEY.test(b) ? (await findTask(b))?.id ?? b : b)))
      }
      const { result, ...r } = await write('roadmap.apply', input, agent), project = await db.projects.get(input.projectId!)
      const refs = Object.fromEntries(await Promise.all(Object.entries((result as ActionResults['roadmap.apply']).refs).map(async ([name, id]) => [name, keyOr((await db.tasks.get(id))!, project)])))
      return { ...r, refs }
    },
  })
  action('milestone.complete', 'milestone_complete', undefined, { quiet: true })
}
