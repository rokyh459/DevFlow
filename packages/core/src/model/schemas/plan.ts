import { z } from 'zod'
import { envList } from '../environments'
import { LOGO_MAX_LENGTH } from '../logo'
import { record, PROJECT_KEY, PROJECT_STATUS, ref, REPO_NAME, isoDate, dayDate, googleRefSchema, LINK_KIND, TASK_STATUS, PRIORITY, SIZE, DAY_BLOCK } from './base'

export const projectSchema = record({
  name: z.string().trim().min(1),
  key: z.string().regex(PROJECT_KEY, '1–5 capital letters or digits, starting with a letter').describe('Short prefix for task keys, e.g. DF'),
  goal: z.string().default('').describe('One sentence: what this project is for and when it has succeeded'),
  description: z.string().default('').describe('Markdown'),
  status: z.enum(PROJECT_STATUS).default('Active'),
  customStatus: ref.nullable().default(null).describe('One of the person’s own project statuses, by id or name. It sets status to the one it works like'),
  color: z.string().nullable().default(null),
  logo: z.string().regex(/^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/, 'A small picture as a data: address').max(LOGO_MAX_LENGTH).nullable().default(null).describe('Its picture, made small by DevFlow. Without one its key is shown on its colour'),
  repo: z.string().regex(REPO_NAME, 'Use owner/name').nullable().default(null).describe('Connected GitHub repo, owner/name'),
  repoSince: isoDate.nullable().default(null).describe('When the repo was connected. Managed by DevFlow'),
  targetDate: dayDate.nullable().default(null),
  pinned: z.boolean().default(false).describe('Kept at the top of the projects'),
  automation: z.boolean().default(true).describe('Move tasks automatically when their branches, PRs and issues change'),
  google: z.array(googleRefSchema).default([]).describe('Gmail conversations and Calendar events that belong to the project'),
  order: z.number().default(0),
  // Optional, not defaulted: a project that has the usual ones stays the same file in the backup.
  environments: envList.optional().describe('Where it runs, in order. Without it: Development, Staging and Production'),
})

export const phaseSchema = record({
  projectId: ref,
  title: z.string().trim().min(1),
  goal: z.string().default('').describe('What is true when this phase is over'),
  order: z.number().default(0),
})

export const milestoneSchema = record({
  projectId: ref,
  phaseId: ref.nullable().default(null),
  title: z.string().trim().min(1),
  finishLine: z.string().default('').describe('How you can tell it is finished'),
  startDate: dayDate.nullable().default(null),
  targetDate: dayDate.nullable().default(null),
  order: z.number().default(0),
  completedAt: isoDate.nullable().default(null),
})

export const acceptanceSchema = z.object({ text: z.string().min(1), done: z.boolean().default(false) })

export const linkSchema = z.object({
  kind: z.enum(LINK_KIND),
  repo: z.string().regex(REPO_NAME),
  ref: z.string().describe('Issue or PR number, branch name, or commit sha'),
})

/** Something in a connected Google service a task points to: a Gmail conversation, a Calendar event or a Drive file. */
export const claimSchema = z.object({
  agent: z.string(),
  session: z.string(),
  at: isoDate.describe('Last activity; a claim lapses after 2 hours without any'),
})

/** How often a task comes back. */
export const REPEAT_UNIT = ['day', 'week', 'month', 'year'] as const
export const repeatSchema = z.object({
  every: z.number().int().min(1).max(99),
  unit: z.enum(REPEAT_UNIT),
  /** The day of the month that is meant, when a short month moved it. */
  day: z.number().int().min(1).max(31).optional(),
})
export type Repeat = z.infer<typeof repeatSchema>

export const taskSchema = record({
  number: z.number().int().positive().nullable().default(null).describe('Per-project number; null while in Unsorted. Managed by DevFlow'),
  aliases: z.array(z.string()).default([]).describe('Earlier keys of this task. Managed by DevFlow'),
  title: z.string().trim().min(1),
  description: z.string().default('').describe('Markdown'),
  status: z.enum(TASK_STATUS).default('Todo'),
  customStatus: ref.nullable().default(null).describe('One of the person’s own statuses, by id or name. It sets status to the one it works like'),
  priority: z.enum(PRIORITY).default('None'),
  size: z.enum(SIZE).nullable().default(null).describe('Effort; weights progress'),
  labels: z.array(z.string()).default([]),
  projectId: ref.nullable().default(null).describe('null: in Unsorted'),
  milestoneId: ref.nullable().default(null),
  parentId: ref.nullable().default(null).describe('Parent task, for subtasks'),
  blockedBy: z.array(ref).default([]).describe('Tasks that must be finished first'),
  acceptance: z.array(acceptanceSchema).default([]).describe('Checklist of what must be true when done'),
  startDate: dayDate.nullable().default(null),
  dueDate: dayDate.nullable().default(null),
  dueTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM').nullable().default(null).describe('Time of day it is due, HH:MM in 24 hours; needs dueDate'),
  links: z.array(linkSchema).default([]).describe('Linked GitHub issues, PRs, branches and commits'),
  google: z.array(googleRefSchema).default([]).describe('Linked Gmail conversations, Calendar events and Drive files'),
  claim: claimSchema.nullable().default(null).describe('The agent working on it. Managed by task_start'),
  sourceUrl: z.string().nullable().default(null),
  order: z.number().default(0),
  completedAt: isoDate.nullable().default(null),
  // Optional, not defaulted: a task that never had them stays the same file in the backup.
  dueBlock: z.enum(DAY_BLOCK).nullable().optional().describe('Needs dueDate; dueTime decides it'),
  repeat: repeatSchema.nullable().optional().describe('Finishing it makes the next one'),
  doneFrom: z.object({
    status: z.enum(TASK_STATUS), customStatus: ref.nullable().default(null),
    repeat: repeatSchema.optional(), next: ref.optional(),
  }).nullable().optional().describe('What it was before it was finished, for reopening it. Managed by DevFlow'),
  startedAt: isoDate.nullable().optional().describe('When work on it first began. Managed by DevFlow'),
  applied: z.array(z.string()).default([]).describe('GitHub events already applied. Managed by DevFlow'),
})
