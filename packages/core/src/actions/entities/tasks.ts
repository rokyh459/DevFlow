import { z } from 'zod'
import { isClosed, isLive } from '../../model/plan'
import { DAY_BLOCK, PRIORITY, SIZE, linkSchema } from '../../model/schemas'
import { defineAction } from '../registry'
import { captureParts } from '../../model/capture'
import { quoted } from './shared'
import { dependants } from './checks'
import { sameLink, linkLabel } from './links'
import { beforeCreate } from './before'

defineAction({
  name: 'task.capture',
  title: 'Capture to Unsorted',
  description: 'Quickly keep a thought or a web page in Unsorted, to sort into a project later.',
  input: z.object({ title: z.string().trim().min(1), sourceUrl: z.string().nullable().optional(), description: z.string().optional() }).strict(),
  async run(ctx, input) {
    // Too long for a title: the whole text is kept as the description.
    const { title, description } = input.title.length > 300 || input.title.includes('\n') ? captureParts(input.title) : { title: input.title, description: undefined }
    const record = await ctx.create('task', { ...input, title, description: [description, input.description].filter(Boolean).join('\n\n') })
    return { result: record, summary: `Added${quoted(record.title)} to Unsorted` }
  },
})

defineAction({
  name: 'task.reopen',
  title: 'Reopen a task',
  description: 'Put a finished task back to the status it had before it was finished.',
  input: z.object({ id: z.string() }).strict(),
  internal: true, // agents set the status they mean
  async run(ctx, { id }) {
    const task = await ctx.need('task', id)
    if (!isClosed(task)) return { result: task, summary: 'Already open' }
    const was = task.doneFrom
    const status = was && !isClosed(was) ? was.status : 'Todo'
    const own = was?.customStatus ? await ctx.get('status', was.customStatus) : undefined
    const customStatus = own && isLive(own) && own.base === status ? own.id : null
    // The one that came after it goes again, as long as nobody has touched it; the rule comes back with it.
    const next = was?.next ? await ctx.get('task', was.next) : undefined
    const untouched = !!next && isLive(next) && next.updatedAt === next.createdAt && !(await dependants('task', next.id)).length
    if (untouched) await ctx.trash('task', next.id, ctx.now)
    const record = await ctx.update('task', id, { status, customStatus, completedAt: null, ...(untouched && was?.repeat ? { repeat: was.repeat } : {}) })
    return { result: record, summary: `Reopened${quoted(record.title)}` }
  },
})

defineAction({
  name: 'task.link',
  title: 'Link a task to GitHub',
  description: 'Link a task to an issue, pull request, branch or commit. PRs and branches that mention the task’s key link themselves.',
  input: z.object({ id: z.string(), link: linkSchema }).strict(),
  async run(ctx, { id, link }) {
    const task = await ctx.need('task', id)
    if (task.links.some(l => sameLink(l, link))) return { result: task, summary: 'Already linked' }
    const record = await ctx.update('task', id, { links: [...task.links, link] })
    return { result: record, summary: `Linked${quoted(task.title)} to ${linkLabel(link)}` }
  },
})

defineAction({
  name: 'milestone.complete',
  title: 'Finish or reopen a milestone',
  description: 'Mark a milestone as finished once its finish line is reached, or reopen it.',
  input: z.object({ id: z.string(), done: z.boolean().default(true) }).strict(),
  async run(ctx, { id, done }) {
    const m = await ctx.update('milestone', id, { completedAt: done ? ctx.now : null })
    return { result: m, summary: `${done ? 'Finished' : 'Reopened'} milestone${quoted(m.title)}` }
  },
})

const newTask = z.object({
  title: z.string().trim().min(1), description: z.string().optional(), done: z.boolean().optional(),
  priority: z.enum(PRIORITY).optional(), size: z.enum(SIZE).nullable().optional(), dueDate: z.string().nullable().optional(), dueTime: z.string().nullable().optional(),
  dueBlock: z.enum(DAY_BLOCK).nullable().optional(),
}).strict()
type NewTask = z.infer<typeof newTask> & { subtasks?: NewTask[] }
/** A task and the ones under it, as deep as they go. */
const newTaskTree: z.ZodType<NewTask> = z.lazy(() => newTask.extend({ subtasks: z.array(newTaskTree).default([]) }))
defineAction({
  name: 'task.createMany',
  title: 'Make several tasks',
  description: 'Tasks with their subtasks, in order: all of them or none, and one undo takes them away.',
  input: z.object({ projectId: z.string().nullable(), tasks: z.array(newTaskTree).min(1).max(500) }).strict(),
  internal: true, // agents pass task_create a list
  async run(ctx, { projectId, tasks }) {
    let count = 0
    const make = async ({ done, ...t }: z.infer<typeof newTask>, more: object) => {
      count++
      return ctx.create('task', await beforeCreate('task', ctx, { ...t, ...(done ? { status: 'Done' } : {}), ...more }))
    }
    const made: string[] = []
    const tree = async ({ subtasks = [], ...t }: NewTask, more: object): Promise<string> => {
      const task = await make(t, more)
      for (const s of subtasks) await tree(s, { parentId: task.id })
      return task.id
    }
    for (const t of tasks) made.push(await tree(t, { projectId }))
    return { result: { ids: made }, summary: `Made ${count} task${count === 1 ? '' : 's'}` }
  },
})
