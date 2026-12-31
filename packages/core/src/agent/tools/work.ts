import type { ActionResults } from '../../actions/results'
import type { TaskLink } from '../../model/schemas'
import type { Builder } from './builder'
import { z } from 'zod'
import { READ, toSchema } from './shape'
import { getProject, ready, allTasks, taskContext } from './context'
import { brief } from './tell'
import { getAction } from '../../actions/registry'
import { resolveIds, taskId, projectId } from './ids'

/** Picking up a task, saying how it goes, and ending it. */
export function addWork({ add, tools, action, done, write }: Builder) {
  action('task.capture', 'inbox_add')
  add('task_next', 'What to do next', 'The best task to pick up: nothing blocks it and nobody is on it. Urgent first, then due soonest, then roadmap order.',
    z.object({ projectId: z.string(), count: z.number().int().min(1).max(20).default(3) }).strict(), READ,
    async i => {
      const p = await getProject(i.projectId)
      const list = await ready(p)
      const { byId } = await allTasks()
      return list.length ? { tasks: list.slice(0, i.count).map(t => ({ ...brief(t, p, byId), ...(t.description ? { description: t.description } : {}) })) }
        : { tasks: [], note: 'Nothing is ready: everything is finished, blocked or being worked on. roadmap_get shows why.' }
    })
  const start = getAction('task.start')!
  tools.push({
    name: 'task_start', title: start.title, description: `${start.description} Returns everything you need: the task, its notes and last handoff, docs, and the branch name to use.`,
    inputSchema: toSchema(start.input), annotations: { idempotentHint: true, openWorldHint: false }, covers: ['task.start'],
    async run(raw, agent) {
      const r = await write('task.start', await resolveIds(raw, true), agent)
      return { ok: true, summary: r.summary, runId: r.runId, ...(await taskContext((r.result as ActionResults['task.start']).task)) }
    },
  })
  action('task.log', 'task_log', undefined, { quiet: true })
  action('task.handoff', 'task_handoff', `${getAction('task.handoff')!.description} Read guide({ topic: "handoff" }) for what helps.`, { quiet: true })
  action('handoff.done', 'handoff_done', undefined, { quiet: true })
  action('task.finish', 'task_finish', undefined, { quiet: true })
  const link = getAction('task.link')!
  add('task_link', link.title, 'Link a task to an issue, pull request, branch or commit; remove: true takes the link away. Those that mention the task’s key link themselves.',
    (link.input as z.ZodObject).extend({ remove: z.boolean().optional() }).strict() as unknown as z.ZodType<{ id: string; link: TaskLink; remove?: boolean }>, { openWorldHint: false },
    async ({ id, link, remove }, agent) => done(remove ? 'task.unlink' : 'task.link', { id: await taskId(id), link }, agent), ['task.link', 'task.unlink'])
  add('google_link', 'Link to Google', 'Tie a task, note or project to a Gmail conversation (id: threadId), Calendar event (eventId, with calendarId) or Drive file (fileId); remove: true unties it. title: its subject or name, kept with the link. Nothing in Google changes.',
    z.object({ type: z.enum(['task', 'note', 'project']), id: z.string(), ref: z.object({ kind: z.enum(['mail', 'event', 'file']), id: z.string(), title: z.string().optional(), calendarId: z.string().optional() }).strict(), remove: z.boolean().optional() }).strict(), { openWorldHint: false },
    async ({ type, id, ref: to, remove }, agent) => done(`${type}.google.${remove ? 'unlink' : 'link'}`, { id: type === 'task' ? await taskId(id) : type === 'project' ? await projectId(id) : id, ref: remove ? { kind: to.kind, id: to.id } : to }, agent),
    ['task', 'note', 'project'].flatMap(t => [`${t}.google.link`, `${t}.google.unlink`]))
  // The older names, each for one side of the two above. Agents that know them can go on.
  for (const name of ['task.unlink', ...['task', 'note', 'project'].flatMap(t => [`${t}.google.link`, `${t}.google.unlink`])]) action(name, name.replaceAll('.', '_'), undefined, { quiet: true, hidden: true, prepare: async input => ({ input: name.startsWith('project.') && typeof input.id === 'string' ? { ...input, id: await projectId(input.id) } : input, drawn: [] }) })
}
