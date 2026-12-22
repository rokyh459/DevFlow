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
export const DOC_FORMAT = ['md', 'page', 'file'] as const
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

export const GOOGLE_REF_KIND = ['mail', 'event', 'file'] as const
export const googleRefSchema = z.object({
  kind: z.enum(GOOGLE_REF_KIND),
  id: z.string().min(1).describe('Gmail threadId, Calendar eventId or Drive fileId'),
  calendarId: z.string().optional().describe('For an event: its calendar'),
  title: z.string().trim().min(1).max(300).describe('Subject, event title or file name, so it reads well without Google'),
})

export const projectSchema = record({
  name: z.string().trim().min(1),
  key: z.string().regex(PROJECT_KEY, '1–5 capital letters or digits, starting with a letter').describe('Short prefix for task keys, e.g. DF'),
  goal: z.string().default('').describe('One sentence: what this project is for and when it has succeeded'),
  description: z.string().default('').describe('Markdown'),
  status: z.enum(PROJECT_STATUS).default('Active'),
  customStatus: ref.nullable().default(null).describe('One of the person’s own project statuses, by id or name. It sets status to the one it works like'),
  color: z.string().nullable().default(null),
  repo: z.string().regex(REPO_NAME, 'Use owner/name').nullable().default(null).describe('Connected GitHub repo, owner/name'),
  repoSince: isoDate.nullable().default(null).describe('When the repo was connected. Managed by DevFlow'),
  targetDate: dayDate.nullable().default(null),
  automation: z.boolean().default(true).describe('Move tasks automatically when their branches, PRs and issues change'),
  google: z.array(googleRefSchema).default([]).describe('Gmail conversations and Calendar events that belong to the project'),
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
  repeat: repeatSchema.nullable().optional().describe('Finishing it makes the next one'),
  doneFrom: z.object({
    status: z.enum(TASK_STATUS), customStatus: ref.nullable().default(null),
    repeat: repeatSchema.optional(), next: ref.optional(),
  }).nullable().optional().describe('What it was before it was finished, for reopening it. Managed by DevFlow'),
  applied: z.array(z.string()).default([]).describe('GitHub events already applied. Managed by DevFlow'),
})

/** A folder of a project's notes and docs. Folders hold folders; notes and docs are listed on their own tabs, in the same folders. */
export const folderSchema = record({
  projectId: ref,
  parentId: ref.nullable().default(null).describe('The folder it is in; null: at the top of the project'),
  name: z.string().trim().min(1).max(120),
  order: z.number().default(0),
})

const folderRef = ref.nullable().default(null).describe('The folder it is in (a folder of the same project); null: at the top')

export const noteSchema = record({
  projectId: ref.nullable().default(null).describe('null: in Unsorted, outside any project'),
  folderId: folderRef,
  taskId: ref.nullable().default(null),
  title: z.string().default(''),
  kind: z.enum(NOTE_KIND).default('note'),
  pinned: z.boolean().default(false),
  body: z.string().default('').describe('Markdown'),
  doneAt: isoDate.nullable().default(null).describe('For a handoff: when it was picked up and finished. Managed by handoff_done'),
  google: z.array(googleRefSchema).default([]).describe('The Gmail conversation or Calendar event the note is about'),
})

export const docSchema = record({
  projectId: ref.nullable().default(null).describe('null: in Unsorted, outside any project'),
  folderId: folderRef,
  title: z.string().trim().min(1),
  description: z.string().trim().max(300).optional().describe('One sentence under the title: what the doc is for'),
  template: z.enum(DOC_TEMPLATE).default('blank'),
  format: z.enum(DOC_FORMAT).default('md'),
  order: z.number().default(0),
  file: z.object({
    name: z.string(), mime: z.string(), size: z.number(),
    /** Where the contents are kept: the GitHub backup repo (the default), the person's Google Drive or their Google Photos. */
    store: z.enum(['github', 'drive', 'photos']).optional(),
    driveId: z.string().optional(),
    photosId: z.string().optional(),
    /** A file that was already in the person's Drive, linked rather than copied: DevFlow never holds its contents, and removing the doc leaves the file. */
    linked: z.boolean().optional(),
    /** Written in DevFlow, then moved to Drive: the format it gets back, with its text, when it is moved back. */
    written: z.enum(['md', 'page']).optional(),
    /** Put in from inside a doc or a note, where it is shown: it isn't listed among the docs by itself. */
    embed: z.boolean().optional(),
    /** Put in a folder (or a project's top) by hand: listed among the docs there, even while a text shows it. */
    listed: z.boolean().optional(),
  }).nullable().default(null)
    .describe('For format "file": the attachment. Managed by DevFlow'),
  from: z.enum(['photos', 'docs']).optional().describe('Where a copy came from: "photos" (Google Photos) or "docs" (copied from Google Docs). Left out: written or uploaded in DevFlow'),
  body: z.string().default('').describe('Markdown with DevFlow\'s blocks (md, see guide "docs"), or a whole web page with its own CSS and JavaScript (page, built with the DevFlow kit, see guide "pages")'),
})

export const snippetSchema = record({
  title: z.string().trim().min(1),
  language: z.string().default('text'),
  tags: z.array(z.string()).default([]),
  projectId: ref.nullable().default(null),
  body: z.string().default('').describe('The code'),
})

export const statusSchema = record({
  title: z.string().trim().min(1).max(40),
  color: z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a colour like #4f6ef7').default('#5c6675'),
  for: z.enum(['task', 'project']).default('task').describe('What it is a status of'),
  base: z.enum(['Backlog', 'Todo', 'In Progress', 'In Review', 'Done', 'Cancelled', 'Idea', 'Active', 'Paused'])
    .describe('The built-in status it works like. For a task: Backlog, Todo, In Progress, In Review, Done or Cancelled; for a project: Idea, Active, Paused or Done'),
  order: z.number().default(0),
})

export const ENTITY_SCHEMAS = {
  project: projectSchema,
  phase: phaseSchema,
  milestone: milestoneSchema,
  task: taskSchema,
  folder: folderSchema,
  note: noteSchema,
  doc: docSchema,
  snippet: snippetSchema,
  status: statusSchema,
} as const

export type EntityType = keyof typeof ENTITY_SCHEMAS
export const ENTITY_TYPES = Object.keys(ENTITY_SCHEMAS) as EntityType[]

/** Database table (also the backup folder), file style and title field of each type. */
export const ENTITY_META: Record<EntityType, { table: string; text?: boolean; titleField: string; label: string }> = {
  project: { table: 'projects', titleField: 'name', label: 'Project' },
  phase: { table: 'phases', titleField: 'title', label: 'Phase' },
  milestone: { table: 'milestones', titleField: 'title', label: 'Milestone' },
  task: { table: 'tasks', titleField: 'title', label: 'Task' },
  folder: { table: 'folders', titleField: 'name', label: 'Folder' },
  note: { table: 'notes', text: true, titleField: 'title', label: 'Note' },
  doc: { table: 'docs', text: true, titleField: 'title', label: 'Doc' },
  snippet: { table: 'snippets', text: true, titleField: 'title', label: 'Snippet' },
  status: { table: 'statuses', titleField: 'title', label: 'Status' },
}

/** Fields DevFlow sets itself; not accepted from forms or agents. */
export const MANAGED: Partial<Record<EntityType, string[]>> = {
  project: ['repoSince'],
  task: ['number', 'aliases', 'claim', 'applied', 'completedAt', 'doneFrom'],
  milestone: ['completedAt'],
  note: ['doneAt'],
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
export type Folder = z.infer<typeof folderSchema>
export type Note = z.infer<typeof noteSchema>
export type Doc = z.infer<typeof docSchema>
/** The file a written doc becomes in Google Drive. */
export const writtenFile = (doc: Doc) => (doc.format === 'page' ? { name: `${doc.title}.html`, mime: 'text/html' } : { name: `${doc.title}.md`, mime: 'text/markdown' })
export type Snippet = z.infer<typeof snippetSchema>
export type Status = z.infer<typeof statusSchema>
export type TaskLink = z.infer<typeof linkSchema>
export type GoogleRef = z.infer<typeof googleRefSchema>
export type Claim = z.infer<typeof claimSchema>
export type Activity = z.infer<typeof activitySchema>
export type TaskStatus = (typeof TASK_STATUS)[number]
export type Via = (typeof VIA)[number]

export interface TypeMap { project: Project; phase: Phase; milestone: Milestone; task: Task; folder: Folder; note: Note; doc: Doc; snippet: Snippet; status: Status }
export type EntityRecord = TypeMap[EntityType]
export type BaseRecord = z.infer<z.ZodObject<typeof baseShape>>
