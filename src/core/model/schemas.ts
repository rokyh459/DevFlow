import { z } from 'zod'

/**
 * The single source of truth for every DevFlow record.
 * Types, action inputs, agent tool schemas and the data repo's JSON Schemas are all derived from here.
 */

export const PROJECT_STATUS = ['Idea', 'Planning', 'Active', 'On Hold', 'Completed', 'Archived'] as const
export const PROJECT_CATEGORY = ['Personal', 'Learning', 'Open Source', 'Experimental', 'Business'] as const
export const PRIORITY = ['Low', 'Medium', 'High', 'Urgent', 'Critical'] as const
export const TASK_STATUS = ['Backlog', 'Todo', 'In Progress', 'In Review', 'Testing', 'Blocked', 'Done', 'Cancelled'] as const
export const BUG_STATUS = ['Open', 'Triaged', 'In Progress', 'Fixed', 'Verified', "Won't Fix"] as const
export const BUG_SEVERITY = ['Minor', 'Major', 'Critical', 'Blocker'] as const
export const MILESTONE_STATUS = ['Planned', 'Active', 'Done', 'Missed'] as const
export const ROLES = ['viewer', 'member', 'admin'] as const
export const VIA = ['ui', 'agent', 'repo', 'system'] as const

const isoDate = z.string().describe('ISO-8601 timestamp')
const dayDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('Calendar date YYYY-MM-DD')
const ref = z.string().describe('ULID of another record')

/** Fields every synced record carries. Managed by DevFlow; agents editing repo files may leave them alone. */
export const baseShape = {
  id: z.string().describe('ULID, never reused'),
  workspaceId: ref,
  createdAt: isoDate,
  updatedAt: isoDate,
  createdBy: z.string().nullable().default(null).describe('GitHub login of the author, if known'),
  updatedBy: z.string().nullable().default(null),
  via: z.enum(VIA).default('ui').describe('Where the last change came from'),
  deletedAt: isoDate.nullable().default(null).describe('Set when moved to Trash; records are never hard-deleted'),
}
export const BASE_KEYS = Object.keys(baseShape) as (keyof typeof baseShape)[]

const record = <T extends z.ZodRawShape>(shape: T) => z.object({ ...baseShape, ...shape })

export const workspaceSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  key: z.string().regex(/^[A-Z][A-Z0-9]{0,4}$/).describe('Short prefix for display keys, e.g. DF'),
  description: z.string().default(''),
  createdAt: isoDate,
  updatedAt: isoDate,
})

export const projectSchema = record({
  name: z.string().min(1),
  description: z.string().default(''),
  status: z.enum(PROJECT_STATUS).default('Active'),
  category: z.enum(PROJECT_CATEGORY).default('Personal'),
  priority: z.enum(PRIORITY).default('Medium'),
  color: z.string().nullable().default(null),
  repoFullName: z.string().nullable().default(null).describe('Linked code repo, owner/name'),
})

export const taskSchema = record({
  title: z.string().min(1),
  description: z.string().default(''),
  status: z.enum(TASK_STATUS).default('Todo'),
  priority: z.enum(PRIORITY).default('Medium'),
  projectId: ref.nullable().default(null),
  parentId: ref.nullable().default(null).describe('Parent task for subtasks'),
  milestoneId: ref.nullable().default(null),
  assignees: z.array(z.string()).default([]).describe('GitHub logins'),
  dueDate: dayDate.nullable().default(null),
  today: z.boolean().default(false).describe('Pinned to the Today list'),
  inbox: z.boolean().default(false).describe('Captured but not triaged'),
  sourceUrl: z.string().nullable().default(null),
  links: z.array(z.string()).default([]).describe('Linked issues/PRs, e.g. owner/repo#12'),
  order: z.number().default(0),
  completedAt: isoDate.nullable().default(null),
  timerResetAt: isoDate.nullable().default(null)
    .describe('The task’s timer counter adds up time entries from this moment on; Reset sets it. Entries are kept.'),
})

export const milestoneSchema = record({
  title: z.string().min(1),
  description: z.string().default(''),
  projectId: ref.nullable().default(null),
  status: z.enum(MILESTONE_STATUS).default('Planned'),
  startDate: dayDate.nullable().default(null),
  dueDate: dayDate.nullable().default(null),
})

export const bugSchema = record({
  title: z.string().min(1),
  description: z.string().default(''),
  status: z.enum(BUG_STATUS).default('Open'),
  severity: z.enum(BUG_SEVERITY).default('Major'),
  priority: z.enum(PRIORITY).default('Medium'),
  projectId: ref.nullable().default(null),
  assignees: z.array(z.string()).default([]),
  stepsToReproduce: z.string().default(''),
  links: z.array(z.string()).default([]),
})

export const noteSchema = record({
  title: z.string().min(1),
  kind: z.enum(['note', 'doc']).default('note'),
  projectId: ref.nullable().default(null),
  tags: z.array(z.string()).default([]),
  content: z.string().default('').describe('Markdown body'),
})

export const snippetSchema = record({
  title: z.string().min(1),
  language: z.string().default('text'),
  tags: z.array(z.string()).default([]),
  projectId: ref.nullable().default(null),
  content: z.string().default('').describe('The code'),
})

export const repositorySchema = record({
  fullName: z.string().regex(/^[\w.-]+\/[\w.-]+$/).describe('owner/name'),
  projectId: ref.nullable().default(null),
  defaultBranch: z.string().default('main'),
})

export const timeEntrySchema = record({
  taskId: ref.nullable().default(null),
  projectId: ref.nullable().default(null),
  startAt: isoDate,
  endAt: isoDate.nullable().default(null).describe('null while the timer runs'),
  note: z.string().default(''),
  kind: z.enum(['manual', 'timer', 'focus']).default('timer'),
  minutes: z.number().int().min(1).max(480).nullable().default(null).describe('Planned length of a focus session, in minutes'),
})

export const commentSchema = record({
  targetType: z.enum(['task', 'bug', 'project', 'note', 'milestone']),
  targetId: ref,
  body: z.string().min(1).describe('Markdown; @login mentions notify members'),
  mentions: z.array(z.string()).default([]),
})

/** Record types stored as one file per record in the data repo. */
export const ENTITY_SCHEMAS = {
  project: projectSchema,
  task: taskSchema,
  milestone: milestoneSchema,
  bug: bugSchema,
  note: noteSchema,
  snippet: snippetSchema,
  repository: repositorySchema,
  timeEntry: timeEntrySchema,
  comment: commentSchema,
} as const

export type EntityType = keyof typeof ENTITY_SCHEMAS
export const ENTITY_TYPES = Object.keys(ENTITY_SCHEMAS) as EntityType[]

/** Dexie table name and repo folder for each type. */
export const ENTITY_META: Record<EntityType, { table: string; folder: string; markdown?: boolean; titleField: string; label: string }> = {
  project: { table: 'projects', folder: 'projects', titleField: 'name', label: 'Project' },
  task: { table: 'tasks', folder: 'tasks', titleField: 'title', label: 'Task' },
  milestone: { table: 'milestones', folder: 'milestones', titleField: 'title', label: 'Milestone' },
  bug: { table: 'bugs', folder: 'bugs', titleField: 'title', label: 'Bug' },
  note: { table: 'notes', folder: 'notes', markdown: true, titleField: 'title', label: 'Note' },
  snippet: { table: 'snippets', folder: 'snippets', markdown: true, titleField: 'title', label: 'Snippet' },
  repository: { table: 'repositories', folder: 'repositories', titleField: 'fullName', label: 'Repository' },
  timeEntry: { table: 'timeEntries', folder: 'time', titleField: 'note', label: 'Time entry' },
  comment: { table: 'comments', folder: 'comments', titleField: 'body', label: 'Comment' },
}

export const memberSchema = z.object({
  login: z.string(),
  role: z.enum(ROLES),
  name: z.string().nullable().default(null),
  avatarUrl: z.string().nullable().default(null),
})

export const activitySchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  at: isoDate,
  actor: z.string().nullable(),
  via: z.enum(VIA),
  action: z.string(),
  summary: z.string(),
  targets: z.array(z.object({ type: z.string(), id: z.string() })).default([]),
})

export type Workspace = z.infer<typeof workspaceSchema>
export type Project = z.infer<typeof projectSchema>
export type Task = z.infer<typeof taskSchema>
export type Milestone = z.infer<typeof milestoneSchema>
export type Bug = z.infer<typeof bugSchema>
export type Note = z.infer<typeof noteSchema>
export type Snippet = z.infer<typeof snippetSchema>
export type Repository = z.infer<typeof repositorySchema>
export type TimeEntry = z.infer<typeof timeEntrySchema>
export type Comment = z.infer<typeof commentSchema>
export type Member = z.infer<typeof memberSchema>
export type Activity = z.infer<typeof activitySchema>
export type Role = (typeof ROLES)[number]
export type Via = (typeof VIA)[number]

export type EntityRecord = z.infer<(typeof ENTITY_SCHEMAS)[EntityType]>
export type BaseRecord = z.infer<z.ZodObject<typeof baseShape>>
