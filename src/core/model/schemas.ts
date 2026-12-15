import { z } from 'zod'

/**
 * The single source of truth for every DevFlow record.
 * Types, action inputs, agent tool schemas and the backup repo's JSON Schemas are all derived from here.
 */

export const PROJECT_STATUS = ['Idea', 'Active', 'Paused', 'Done'] as const
export const PRIORITY = ['None', 'Low', 'Medium', 'High', 'Urgent'] as const
export const TASK_STATUS = ['Backlog', 'Todo', 'In Progress', 'In Review', 'Done', 'Cancelled'] as const
export const SIZE = ['XS', 'S', 'M', 'L', 'XL'] as const
export const NOTE_KIND = ['note', 'decision', 'progress', 'handoff'] as const
export const DOC_FORMAT = ['md', 'html', 'file'] as const
export const DOC_TEMPLATE = ['plan', 'spec', 'architecture', 'decision', 'research', 'report', 'blank'] as const
export const VIA = ['ui', 'agent', 'repo', 'github', 'system'] as const
export const LINK_KIND = ['issue', 'pr', 'branch', 'commit'] as const

const isoDate = z.string().describe('ISO-8601 timestamp')
const dayDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').describe('Calendar date YYYY-MM-DD')
const ref = z.string().describe('Id of another record')
export const REPO_NAME = /^[\w.-]+\/[\w.-]+$/
export const PROJECT_KEY = /^[A-Z][A-Z0-9]{0,4}$/

/** Fields every record carries. Managed by DevFlow. */
export const baseShape = {
  id: z.string().describe('ULID, never reused'),
  createdAt: isoDate,
  updatedAt: isoDate,
  createdBy: z.string().nullable().default(null).describe('GitHub login, or the agent’s name'),
  updatedBy: z.string().nullable().default(null),
  via: z.enum(VIA).default('ui').describe('Where the last change came from'),
  deletedAt: isoDate.nullable().default(null).describe('Set when moved to Trash'),
}
export const BASE_KEYS = Object.keys(baseShape) as (keyof typeof baseShape)[]

const record = <T extends z.ZodRawShape>(shape: T) => z.object({ ...baseShape, ...shape })

export const projectSchema = record({
  name: z.string().trim().min(1),
  key: z.string().regex(PROJECT_KEY, '1–5 capital letters or digits, starting with a letter').describe('Short prefix for task keys, e.g. DF'),
  goal: z.string().default('').describe('One sentence: what this project is for and when it has succeeded'),
  description: z.string().default('').describe('Markdown'),
  status: z.enum(PROJECT_STATUS).default('Active'),
  color: z.string().nullable().default(null),
  repo: z.string().regex(REPO_NAME, 'Use owner/name').nullable().default(null).describe('Connected GitHub repo, owner/name'),
  repoSince: isoDate.nullable().default(null).describe('When the repo was connected. Managed by DevFlow'),
  targetDate: dayDate.nullable().default(null),
  automation: z.boolean().default(true).describe('Move tasks automatically when their branches, PRs and issues change'),
  order: z.number().default(0),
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

export const claimSchema = z.object({
  agent: z.string(),
  session: z.string(),
  at: isoDate.describe('Last activity; a claim lapses after 2 hours without any'),
})

export const taskSchema = record({
  number: z.number().int().positive().nullable().default(null).describe('Per-project number; null while in the Inbox. Managed by DevFlow'),
  aliases: z.array(z.string()).default([]).describe('Earlier keys of this task. Managed by DevFlow'),
  title: z.string().trim().min(1),
  description: z.string().default('').describe('Markdown'),
  status: z.enum(TASK_STATUS).default('Todo'),
  priority: z.enum(PRIORITY).default('None'),
  size: z.enum(SIZE).nullable().default(null).describe('Effort; weights progress'),
  labels: z.array(z.string()).default([]),
  projectId: ref.nullable().default(null).describe('null: in the Inbox'),
  milestoneId: ref.nullable().default(null),
  parentId: ref.nullable().default(null).describe('Parent task, for subtasks'),
  blockedBy: z.array(ref).default([]).describe('Tasks that must be finished first'),
  acceptance: z.array(acceptanceSchema).default([]).describe('Checklist of what must be true when done'),
  startDate: dayDate.nullable().default(null),
  dueDate: dayDate.nullable().default(null),
  links: z.array(linkSchema).default([]).describe('Linked GitHub issues, PRs, branches and commits'),
  claim: claimSchema.nullable().default(null).describe('The agent working on it. Managed by task_start'),
  sourceUrl: z.string().nullable().default(null),
  order: z.number().default(0),
  completedAt: isoDate.nullable().default(null),
  applied: z.array(z.string()).default([]).describe('GitHub events already applied. Managed by DevFlow'),
})

export const noteSchema = record({
  projectId: ref,
  taskId: ref.nullable().default(null),
  title: z.string().default(''),
  kind: z.enum(NOTE_KIND).default('note'),
  pinned: z.boolean().default(false),
  body: z.string().default('').describe('Markdown'),
})

export const docSchema = record({
  projectId: ref,
  title: z.string().trim().min(1),
  template: z.enum(DOC_TEMPLATE).default('blank'),
  format: z.enum(DOC_FORMAT).default('md'),
  order: z.number().default(0),
  file: z.object({ name: z.string(), mime: z.string(), size: z.number() }).nullable().default(null)
    .describe('For format "file": the attachment. Managed by DevFlow'),
  body: z.string().default('').describe('Markdown, or DevFlow HTML blocks'),
})

export const snippetSchema = record({
  title: z.string().trim().min(1),
  language: z.string().default('text'),
  tags: z.array(z.string()).default([]),
  projectId: ref.nullable().default(null),
  body: z.string().default('').describe('The code'),
})

export const ENTITY_SCHEMAS = {
  project: projectSchema,
  phase: phaseSchema,
  milestone: milestoneSchema,
  task: taskSchema,
  note: noteSchema,
  doc: docSchema,
  snippet: snippetSchema,
} as const

export type EntityType = keyof typeof ENTITY_SCHEMAS
export const ENTITY_TYPES = Object.keys(ENTITY_SCHEMAS) as EntityType[]

/** Database table (also the backup folder), file style and title field of each type. */
export const ENTITY_META: Record<EntityType, { table: string; text?: boolean; titleField: string; label: string }> = {
  project: { table: 'projects', titleField: 'name', label: 'Project' },
  phase: { table: 'phases', titleField: 'title', label: 'Phase' },
  milestone: { table: 'milestones', titleField: 'title', label: 'Milestone' },
  task: { table: 'tasks', titleField: 'title', label: 'Task' },
  note: { table: 'notes', text: true, titleField: 'title', label: 'Note' },
  doc: { table: 'docs', text: true, titleField: 'title', label: 'Doc' },
  snippet: { table: 'snippets', text: true, titleField: 'title', label: 'Snippet' },
}

/** Fields DevFlow sets itself; not accepted from forms or agents. */
export const MANAGED: Partial<Record<EntityType, string[]>> = {
  project: ['repoSince'],
  task: ['number', 'aliases', 'claim', 'applied', 'completedAt'],
  milestone: ['completedAt'],
  doc: ['file'],
}

export const activitySchema = z.object({
  id: z.string(),
  at: isoDate,
  actor: z.string().nullable(),
  via: z.enum(VIA),
  action: z.string(),
  summary: z.string(),
  projectId: z.string().nullable().default(null),
  targets: z.array(z.object({ type: z.string(), id: z.string() })).default([]),
})

export type Project = z.infer<typeof projectSchema>
export type Phase = z.infer<typeof phaseSchema>
export type Milestone = z.infer<typeof milestoneSchema>
export type Task = z.infer<typeof taskSchema>
export type Note = z.infer<typeof noteSchema>
export type Doc = z.infer<typeof docSchema>
export type Snippet = z.infer<typeof snippetSchema>
export type TaskLink = z.infer<typeof linkSchema>
export type Claim = z.infer<typeof claimSchema>
export type Activity = z.infer<typeof activitySchema>
export type TaskStatus = (typeof TASK_STATUS)[number]
export type Via = (typeof VIA)[number]

export interface TypeMap { project: Project; phase: Phase; milestone: Milestone; task: Task; note: Note; doc: Doc; snippet: Snippet }
export type EntityRecord = TypeMap[EntityType]
export type BaseRecord = z.infer<z.ZodObject<typeof baseShape>>
