import { z } from 'zod'
import { db } from '../database/db'
import { settleDue } from '../model/dayBlock'
import { handoffBody } from '../model/handoff'
import { branchName } from '../model/ids'
import { activeClaim, findCycle, isClosed, taskKey } from '../model/plan'
import { NOTE_KIND, PRIORITY, SIZE, TASK_STATUS, acceptanceSchema, type Task } from '../model/schemas'
import { nextNumber, quoted } from './entities/shared'
import { ActionError, defineAction, type ActionContext } from './registry'

/** Working on tasks (claim, log, hand off, finish), and writing a whole roadmap at once. */

const touchClaim = async (ctx: ActionContext, task: Task) => {
  if (ctx.session && task.claim?.session === ctx.session) await ctx.update('task', task.id, { claim: { ...task.claim, at: ctx.now } })
}
const projectIdOf = (task: Task) => {
  if (!task.projectId) throw new ActionError('This task is still in Unsorted. Put it in a project first.')
  return task.projectId
}

defineAction({
  name: 'task.start',
  title: 'Start a task',
  description: 'Claim a task and move it to In Progress. Other agents see that you are on it.',
  input: z.object({ id: z.string(), takeOver: z.boolean().default(false).describe('Take it even if another agent is on it') }).strict(),
  async run(ctx, { id, takeOver }) {
    const task = await ctx.need('task', id)
    const project = await ctx.need('project', projectIdOf(task))
    const claim = activeClaim(task)
    if (claim && claim.session !== ctx.session && !takeOver) {
      throw new ActionError(`${claim.agent} is already working on this (last active ${claim.at}). Pick another task, or pass takeOver: true.`, 'conflict')
    }
    const record = await ctx.update('task', id, {
      claim: ctx.session ? { agent: ctx.actor ?? 'Agent', session: ctx.session, at: ctx.now } : null,
      ...(task.status === 'In Progress' || task.status === 'In Review' ? {} : { status: 'In Progress', completedAt: null }),
    })
    const key = taskKey(task, project)
    return { result: { task: record, key, branch: branchName(key, task.title) }, summary: `Started ${key}${quoted(task.title)}` }
  },
})

defineAction({
  name: 'task.log',
  title: 'Log progress on a task',
  description: 'Add a short progress note or a decision to a task.',
  input: z.object({ id: z.string(), text: z.string().trim().min(1).describe('Markdown'), kind: z.enum(NOTE_KIND).default('progress') }).strict(),
  async run(ctx, { id, text, kind }) {
    const task = await ctx.need('task', id)
    const note = await ctx.create('note', { projectId: projectIdOf(task), taskId: id, kind, body: text })
    await touchClaim(ctx, task)
    return { result: note, summary: `Logged ${kind === 'note' ? 'a note' : kind} on${quoted(task.title)}` }
  },
})

defineAction({
  name: 'task.handoff',
  title: 'Hand a task off',
  description: 'Stop working on a task and leave what the next person or agent needs: what is done, what is left, where things are.',
  input: z.object({
    id: z.string(),
    done: z.string().trim().min(1).describe('What is finished'),
    next: z.string().trim().min(1).describe('What to do next'),
    watchOut: z.string().optional().describe('Traps, open questions, things that looked right but were not'),
    branch: z.string().optional().describe('Where the work is'),
  }).strict(),
  async run(ctx, { id, done, next, watchOut, branch }) {
    const task = await ctx.need('task', id)
    const body = handoffBody({ done, next, watchOut, branch })
    const note = await ctx.create('note', { projectId: projectIdOf(task), taskId: id, kind: 'handoff', title: 'Handoff', body })
    await ctx.update('task', id, { claim: null })
    return { result: note, summary: `Handed off${quoted(task.title)}` }
  },
})

defineAction({
  name: 'handoff.done',
  title: 'Mark a handoff done',
  description: 'What a handoff asked for is finished, so nobody else picks it up. done: false opens it again. Finishing a task settles its handoff by itself.',
  input: z.object({ id: z.string().describe('The handoff’s id, as overview and task_start give it'), done: z.boolean().default(true) }).strict(),
  async run(ctx, { id, done }) {
    const note = await ctx.need('note', id)
    if (note.kind !== 'handoff') throw new ActionError('That note isn’t a handoff.')
    const result = await ctx.update('note', id, { doneAt: done ? ctx.now : null })
    const about = note.taskId ? (await ctx.get('task', note.taskId))?.title : null
    return { result, summary: `${done ? 'Finished' : 'Reopened'} the handoff${about ? quoted(about) : ''}` }
  },
})

defineAction({
  name: 'task.finish',
  title: 'Finish a task',
  description: 'Mark a task Done (or In Review). Refused while acceptance items are open, unless you say they are met.',
  input: z.object({
    id: z.string(),
    summary: z.string().trim().min(1).describe('What was done, for the record'),
    to: z.enum(['Done', 'In Review']).default('Done'),
    acceptanceMet: z.boolean().default(false).describe('Confirm that every acceptance item is true; ticks them all'),
  }).strict(),
  async run(ctx, { id, summary, to, acceptanceMet }) {
    const task = await ctx.need('task', id)
    const open = task.acceptance.filter(a => !a.done)
    if (to === 'Done' && open.length && !acceptanceMet) {
      throw new ActionError(`Not finished yet: ${open.map(a => a.text).join('; ')}. Do these, or pass acceptanceMet: true if they are true.`, 'conflict')
    }
    const children = (await db.tasks.where('parentId').equals(id).toArray()).filter(t => !t.deletedAt && !isClosed(t))
    if (to === 'Done' && children.length) throw new ActionError(`Finish its subtasks first: ${children.map(c => c.title).join('; ')}.`, 'conflict')
    await ctx.create('note', { projectId: projectIdOf(task), taskId: id, kind: 'progress', body: summary })
    const record = await ctx.update('task', id, {
      status: to, claim: null, completedAt: to === 'Done' ? ctx.now : null,
      ...(acceptanceMet ? { acceptance: task.acceptance.map(a => ({ ...a, done: true })) } : {}),
    })
    return { result: record, summary: `${to === 'Done' ? 'Finished' : 'Sent to review'}${quoted(task.title)}` }
  },
})

const planTask = z.object({
  ref: z.string().optional().describe('A name for this task inside this call, for blockedBy'),
  id: z.string().optional().describe('An existing task to update and place here'),
  title: z.string().trim().min(1),
  description: z.string().optional(),
  status: z.enum(TASK_STATUS).optional(),
  priority: z.enum(PRIORITY).optional(),
  size: z.enum(SIZE).optional(),
  labels: z.array(z.string()).optional(),
  acceptance: z.array(z.union([z.string().min(1), acceptanceSchema])).optional(),
  dueDate: z.string().optional(),
  dueTime: z.string().optional().describe('HH:MM, with dueDate'),
  blockedBy: z.array(z.string()).optional().describe('refs from this call, or ids of existing tasks'),
  subtasks: z.array(z.object({ title: z.string().trim().min(1), description: z.string().optional(), size: z.enum(SIZE).optional() }).strict()).optional(),
}).strict()

const planMilestone = z.object({
  id: z.string().optional(),
  title: z.string().trim().min(1),
  finishLine: z.string().optional().describe('How you can tell it is finished'),
  startDate: z.string().optional(),
  targetDate: z.string().optional(),
  tasks: z.array(planTask).default([]),
}).strict()

export const roadmapInput = z.object({
  projectId: z.string(),
  phases: z.array(z.object({
    id: z.string().optional().describe('An existing phase to update'),
    title: z.string().trim().min(1),
    goal: z.string().optional(),
    milestones: z.array(planMilestone).default([]),
  }).strict()).min(1),
}).strict()

defineAction({
  name: 'roadmap.apply',
  title: 'Write a roadmap',
  description: 'Create or extend a project’s roadmap in one go: phases, their milestones, their tasks, subtasks and dependencies. '
    + 'All of it is written or none, and one undo removes it. Give ids to update what exists; nothing you leave out is deleted.',
  input: roadmapInput,
  async run(ctx, { projectId, phases }) {
    const project = await ctx.need('project', projectId)
    const refs = new Map<string, string>()
    const waits: { id: string; blockedBy: string[]; title: string }[] = []
    let number = await nextNumber(project)
    const last = async (table: 'phases' | 'milestones' | 'tasks') =>
      Math.max(0, ...(await db.table(table).where('projectId').equals(projectId).toArray()).map(r => r.order))
    let phaseOrder = await last('phases'), milestoneOrder = await last('milestones'), taskOrder = await last('tasks')
    const count = { phase: 0, milestone: 0, task: 0 }

    const upsert = async (type: 'phase' | 'milestone' | 'task', id: string | undefined, fields: Record<string, unknown>, extra: () => Record<string, unknown>) => {
      if (id) {
        const existing = await ctx.need(type, id)
        if (existing.projectId !== projectId) throw new ActionError(`The ${type} “${existing.title}” belongs to another project.`)
        return ctx.update(type, id, type === 'task' ? { ...fields, ...settleDue(fields, existing as Task) } : fields)
      }
      count[type]++
      return ctx.create(type, { ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)), ...(type === 'task' ? settleDue(fields) : {}), ...extra() })
    }

    for (const p of phases) {
      const phase = await upsert('phase', p.id, { title: p.title, goal: p.goal }, () => ({ projectId, order: ++phaseOrder }))
      for (const m of p.milestones) {
        const milestone = await upsert('milestone', m.id,
          { title: m.title, finishLine: m.finishLine, startDate: m.startDate, targetDate: m.targetDate, phaseId: phase.id },
          () => ({ projectId, order: ++milestoneOrder }))
        for (const { ref, id, subtasks, blockedBy, acceptance, ...fields } of m.tasks) {
          const task = await upsert('task', id, {
            ...fields, milestoneId: milestone.id,
            ...(acceptance ? { acceptance: acceptance.map(a => (typeof a === 'string' ? { text: a, done: false } : a)) } : {}),
            ...(fields.status ? { completedAt: fields.status === 'Done' ? ctx.now : null } : {}),
          }, () => ({ projectId, number: number++, order: ++taskOrder }))
          // One that repeats made its next one, which took a number.
          if (id && fields.status === 'Done') number = Math.max(number, await nextNumber(project))
          if (ref) {
            if (refs.has(ref)) throw new ActionError(`Two tasks use the ref “${ref}”.`)
            refs.set(ref, task.id)
          }
          if (blockedBy) waits.push({ id: task.id, blockedBy, title: fields.title })
          for (const s of subtasks ?? []) {
            await upsert('task', undefined, { ...s, parentId: task.id, milestoneId: milestone.id }, () => ({ projectId, number: number++, order: ++taskOrder }))
          }
        }
      }
    }

    const byId = new Map((await db.tasks.toArray()).map(t => [t.id, t]))
    for (const w of waits) {
      const ids = w.blockedBy.map(b => {
        const id = refs.get(b) ?? (byId.has(b) ? b : null)
        if (!id) throw new ActionError(`“${w.title}” waits for “${b}”, which is neither a ref in this call nor a task id.`)
        return id
      })
      const loop = findCycle(w.id, ids, byId)
      if (loop) throw new ActionError(`These tasks would wait for each other: ${loop.map(i => byId.get(i)?.title).join(' → ')}.`)
      byId.set(w.id, (await ctx.update('task', w.id, { blockedBy: [...new Set(ids)] })) as Task)
    }
    const parts = (['phase', 'milestone', 'task'] as const).filter(k => count[k]).map(k => `${count[k]} ${k}${count[k] === 1 ? '' : 's'}`)
    return {
      result: { projectId, created: count, refs: Object.fromEntries(refs) },
      summary: `Planned “${project.name}”: ${parts.length ? `added ${parts.join(', ')}` : 'updated the roadmap'}`,
    }
  },
})
