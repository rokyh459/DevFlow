import { z } from 'zod'
import { LOGO_MAX_LENGTH } from './logo'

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
  logo: z.string().regex(/^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/, 'A small picture as a data: address').max(LOGO_MAX_LENGTH).nullable().default(null).describe('Its picture, made small by DevFlow. Without one its key is shown on its colour'),
  repo: z.string().regex(REPO_NAME, 'Use owner/name').nullable().default(null).describe('Connected GitHub repo, owner/name'),
  repoSince: isoDate.nullable().default(null).describe('When the repo was connected. Managed by DevFlow'),
  targetDate: dayDate.nullable().default(null),
  pinned: z.boolean().default(false).describe('Kept at the top of the projects'),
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
  startedAt: isoDate.nullable().optional().describe('When work on it first began. Managed by DevFlow'),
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
  source: z.object({
    folder: ref.nullable().describe('The DevFlow folder that listens, and this doc with it; null: the doc listens by itself'),
    path: z.string().min(1).describe('Its path in that folder on the computer, or the name of its own file'),
  }).nullable().optional().describe('The file on the person’s computers it is kept in step with. Where that is, each computer knows for itself. Managed by DevFlow'),
})

export const snippetSchema = record({
  title: z.string().trim().min(1),
  language: z.string().default('text'),
  tags: z.array(z.string()).default([]),
  projectId: ref.nullable().default(null),
  body: z.string().default('').describe('The code'),
})

export const REQUEST_METHOD = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const
/** A file a request sends: its name is saved, its bytes stay on this computer (core/api/files.ts). */
const requestFile = z.object({ id: z.string(), name: z.string(), size: z.number(), type: z.string().default('') })
const requestPair = z.object({ name: z.string(), value: z.string(), on: z.boolean().default(true), note: z.string().optional(), file: requestFile.optional() })
export const AUTH_KIND = ['inherit', 'none', 'bearer', 'basic', 'apikey', 'oauth2', 'jwt', 'digest', 'aws'] as const
/** `user` and `secret` are the name and the key of every kind; `more` is what only that kind has. */
const requestAuth = z.object({ kind: z.enum(AUTH_KIND), user: z.string().default(''), secret: z.string().default(''), more: z.record(z.string(), z.string()).optional() })
export const BODY_KIND = ['none', 'json', 'text', 'xml', 'html', 'form', 'multipart', 'graphql', 'file'] as const
/** A collection of the API page, or a folder in one. What it says about sign-in, variables and scripts counts for all in it. */
export const collectionSchema = record({
  title: z.string().trim().min(1).max(200),
  projectId: ref.nullable().default(null),
  parentId: ref.nullable().default(null),
  about: z.string().default(''),
  auth: requestAuth.default({ kind: 'inherit', user: '', secret: '' }),
  vars: z.array(z.object({ name: z.string(), value: z.string() })).default([]),
  pre: z.string().default(''),
  post: z.string().default(''),
  order: z.number().default(0),
})
/** A saved request of the API page. Its secrets are variables, `{{token}}`, whose values never leave the computer (core/api). */
export const requestSchema = record({
  title: z.string().trim().min(1).max(200),
  projectId: ref.nullable().default(null),
  collectionId: ref.nullable().default(null),
  /** From before there were collections: put in one of this name when the API page is opened. */
  group: z.string().trim().max(80).default(''),
  about: z.string().default(''),
  method: z.enum(REQUEST_METHOD).default('GET'),
  url: z.string().default(''),
  /** The query as a table. The address is what counts: this keeps the ones that are off, and the notes (core/api/params.ts). */
  params: z.array(requestPair).default([]),
  /** The values of `/:id` in the address. */
  paths: z.array(requestPair).default([]),
  headers: z.array(requestPair).default([]),
  auth: requestAuth.default({ kind: 'none', user: '', secret: '' }),
  bodyKind: z.enum(BODY_KIND).default('none'),
  /** Text of any kind, or a GraphQL query. */
  body: z.string().default(''),
  form: z.array(requestPair).default([]),
  graphql: z.string().default('').describe('The variables of a GraphQL query, as JSON'),
  file: requestFile.nullable().default(null),
  settings: z.object({ timeout: z.number().min(1).max(600).default(30), follow: z.boolean().default(true), verify: z.boolean().default(true), cookies: z.boolean().default(true) }).default({ timeout: 30, follow: true, verify: true, cookies: true }),
  pre: z.string().default(''),
  post: z.string().default(''),
  examples: z.array(z.object({ name: z.string(), status: z.number(), type: z.string().default(''), body: z.string().default('') })).default([]),
  order: z.number().default(0),
})

export const statusSchema = record({
  title: z.string().trim().min(1).max(40),
  color: z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a colour like #4f6ef7').default('#5c6675'),
  for: z.enum(['task', 'project']).default('task').describe('What it is a status of'),
  base: z.enum(['Backlog', 'Todo', 'In Progress', 'In Review', 'Done', 'Cancelled', 'Idea', 'Active', 'Paused'])
    .describe('The built-in status it works like. For a task: Backlog, Todo, In Progress, In Review, Done or Cancelled; for a project: Idea, Active, Paused or Done'),
  order: z.number().default(0),
})

/* ── The daily routine (core/routine) ── */

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM')
const emoji = z.string().trim().max(16).default('').describe('One emoji, or empty')
export const DAY_PART = ['any', 'morning', 'afternoon', 'evening'] as const
export const MEASURE = ['check', 'amount', 'timer', 'avoid', 'number'] as const
export const CHECKED_BY = ['me', 'github', 'tasks', 'focus'] as const

const every = (unit: string, max: number) => z.number().int().min(1).max(max).optional().describe(`Every so many ${unit}, counted from the one \`from\` is in; left out: each`)
/** What goes for every kind of schedule. */
const limits = {
  starts: dayDate.optional().describe('Its first day'), ends: dayDate.optional().describe('Its last day'),
  skip: z.array(dayDate).max(1000).optional().describe('Days left out'), also: z.array(dayDate).max(1000).optional().describe('Days added to it'),
}
/** On which days something is done. `times` is on any days, so many in a week or a month. */
export const scheduleSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('daily'), ...limits }),
  z.object({ kind: z.literal('weekdays'), days: z.array(z.number().int().min(0).max(6)).min(1, 'Choose at least one day').describe('0 is Sunday'), every: every('weeks', 52), from: dayDate.optional(), ...limits }),
  z.object({ kind: z.literal('interval'), every: z.number().int().min(1).max(99), unit: z.enum(['day', 'week']), from: dayDate, ...limits }),
  z.object({ kind: z.literal('monthdays'), days: z.array(z.number().int().min(1).max(31)).min(1, 'Choose at least one day').describe('A day a month doesn’t have is its last day'), every: every('months', 12), from: dayDate.optional(), ...limits }),
  z.object({ kind: z.literal('monthweek'), nth: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(-1)]).describe('-1 is the last'), day: z.number().int().min(0).max(6).describe('0 is Sunday'), every: every('months', 12), from: dayDate.optional(), ...limits }),
  z.object({ kind: z.literal('once'), dates: z.array(dayDate).min(1, 'Choose at least one day').max(366), ...limits }),
  z.object({ kind: z.literal('times'), times: z.number().int().min(1).max(31), per: z.enum(['week', 'month']), ...limits }),
])
export type Schedule = z.infer<typeof scheduleSchema>

export const pauseSchema = z.object({ from: dayDate, to: dayDate.nullable().default(null).describe('Last day of it; null: until it is resumed'), reason: z.string().max(200).default('') })

/** Other times on the days of the weekend, which are in the routine's settings. */
const weekendTimes = z.object({ time: hhmm, minutes: z.number().int().min(1).max(1440).nullable().default(null) }).nullable().default(null).describe('Its time and length at the weekend; null: the same')

/** Habits done together, in order. One without habits is time that comes back, like lunch. */
export const routineSchema = record({
  title: z.string().trim().min(1).max(120),
  icon: emoji,
  color: z.string().nullable().default(null),
  schedule: scheduleSchema.default({ kind: 'daily' }),
  time: hhmm.nullable().default(null).describe('When it starts, HH:MM; null: any time in its part of the day'),
  part: z.enum(DAY_PART).default('any').describe('The part of the day it belongs to, when it has no time'),
  minutes: z.number().int().min(1).max(1440).nullable().default(null).describe('How long it takes; null: as long as its habits'),
  weekend: weekendTimes,
  remind: z.number().int().min(0).max(1440).nullable().default(null).describe('Minutes before its time; null: no reminder'),
  inCalendar: z.boolean().default(false).describe('Also shown in DevFlow’s Google calendar'),
  projectId: ref.nullable().default(null),
  pauses: z.array(pauseSchema).default([]).describe('Managed by DevFlow'),
  archivedOn: dayDate.nullable().default(null).describe('Managed by DevFlow'),
  /** Its schedule before it was changed, so that days gone by keep the one they had. */
  past: z.array(z.object({ until: dayDate, schedule: scheduleSchema })).default([]).describe('Managed by DevFlow'),
  order: z.number().default(0),
})

export const habitSchema = record({
  title: z.string().trim().min(1).max(120),
  icon: emoji,
  routineId: ref.nullable().default(null).describe('The routine it is a step of; null: on its own'),
  measure: z.enum(MEASURE).default('check').describe('check: done or not; amount: so much a day; timer: so many minutes; avoid: not to do, at most `target` times; number: a value to record'),
  target: z.number().min(0).max(1_000_000).nullable().default(null).describe('For amount and avoid: how many; for timer: minutes'),
  unit: z.string().trim().max(24).default('').describe('What an amount or a number counts: glasses, pages, kg'),
  schedule: scheduleSchema.nullable().default(null).describe('null: the days of its routine, or every day without one'),
  time: hhmm.nullable().default(null).describe('When it starts; null in a routine: after the one before it'),
  part: z.enum(DAY_PART).default('any'),
  minutes: z.number().int().min(1).max(1440).nullable().default(null),
  weekend: weekendTimes,
  remind: z.number().int().min(0).max(1440).nullable().default(null),
  checkedBy: z.enum(CHECKED_BY).default('me').describe('What checks it: me (the person), tasks finished, focus time (check or timer), or github contributions; tasks and github go with check and amount'),
  /** The day it began to check itself: earlier ones stay as they are. */
  checkedFrom: dayDate.nullable().default(null).describe('Managed by DevFlow'),
  projectId: ref.nullable().default(null),
  startDate: dayDate.nullable().default(null).describe('The first day it counts; the day it was added when left out'),
  endDate: dayDate.nullable().default(null),
  pauses: z.array(pauseSchema).default([]).describe('Managed by DevFlow'),
  archivedOn: dayDate.nullable().default(null).describe('Managed by DevFlow'),
  past: z.array(z.object({ until: dayDate, schedule: scheduleSchema, measure: z.enum(MEASURE), target: z.number().nullable() })).default([]).describe('Managed by DevFlow'),
  order: z.number().default(0),
})

/** What was done of one habit on one day. `at` is when it was last set: of two computers' entries the later one counts. */
export const logEntrySchema = z.object({
  value: z.number().min(0).optional().describe('check: 1 when done; amount, avoid and number: how many; timer: minutes'),
  skipped: z.boolean().optional(),
  auto: z.boolean().optional().describe('Filled in by DevFlow, not set by the person'),
  reason: z.string().max(200).optional(),
  note: z.string().max(2000).optional(),
  at: isoDate,
})
export const blockSchema = z.object({
  title: z.string().max(200).optional(), taskId: ref.optional(), routineId: ref.optional(),
  start: hhmm.nullable(), minutes: z.number().int().min(5).max(1440), order: z.number().default(0),
  outcome: z.enum(['done', 'moved', 'dropped']).nullable().default(null), at: isoDate,
})
export const focusSchema = z.object({
  title: z.string().max(200).optional(), taskId: ref.optional(), habitId: ref.optional(),
  start: isoDate, seconds: z.number().int().min(0), at: isoDate,
})

/** One day, with an id made from its date (`dayId`), so every computer writes the same record. */
export const daySchema = record({
  date: dayDate,
  log: z.record(z.string(), logEntrySchema).default({}).describe('By habit'),
  blocks: z.record(z.string(), blockSchema).default({}).describe('The plan of the day'),
  focus: z.record(z.string(), focusSchema).default({}).describe('Time worked with the timer'),
})

/** What the person wrote about a day or a week. Never given to agents. */
export const TEMPLATE_DAYS = ['any', 'weekdays', 'weekend'] as const
export const TEMPLATE_BLOCK = ['any', 'morning', 'afternoon', 'evening', 'day'] as const
const templateHabit = z.object({
  title: z.string().trim().min(1).max(120), icon: emoji, measure: z.enum(MEASURE).default('check'), target: z.number().min(0).max(1_000_000).nullable().default(null), unit: z.string().trim().max(24).default(''),
  minutes: z.number().int().min(1).max(1440).nullable().default(null), time: hhmm.nullable().default(null), schedule: scheduleSchema.nullable().default(null),
})
const templateBlock = z.object({
  title: z.string().trim().min(1).max(120), icon: emoji, color: z.string().nullable().default(null), time: hhmm.nullable().default(null), part: z.enum(DAY_PART).default('any'), minutes: z.number().int().min(1).max(1440).nullable().default(null),
  habits: z.array(templateHabit).max(50).default([]),
})
export type TemplateBlock = z.infer<typeof templateBlock>
/** Routines to make again: one, or the blocks of a full day. */
export const templateSchema = record({
  title: z.string().trim().min(1).max(120), icon: emoji, description: z.string().trim().max(300).default(''),
  days: z.enum(TEMPLATE_DAYS).default('any'), block: z.enum(TEMPLATE_BLOCK).default('any').describe('The part of the day it is for; day: all of it, in several blocks'),
  blocks: z.array(templateBlock).min(1, 'Add at least one block').max(20), order: z.number().default(0),
})

export const journalSchema = record({
  date: dayDate.describe('The day; for a week its first one'),
  kind: z.enum(['day', 'week']).default('day'),
  mood: z.number().int().min(1).max(5).nullable().default(null),
  energy: z.number().int().min(1).max(5).nullable().default(null),
  answers: z.array(z.object({ question: z.string(), answer: z.string() })).default([]),
  body: z.string().default('').describe('Markdown'),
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
  request: requestSchema,
  collection: collectionSchema,
  status: statusSchema,
  routine: routineSchema,
  habit: habitSchema,
  day: daySchema,
  journal: journalSchema,
  template: templateSchema,
} as const

export type EntityType = keyof typeof ENTITY_SCHEMAS
export const ENTITY_TYPES = Object.keys(ENTITY_SCHEMAS) as EntityType[]
/** One record a day, written only through the routine's own actions: nobody creates, trashes or looks one up. */
export const DAY_TYPES: readonly EntityType[] = ['day', 'journal']
const ROUTINE_TYPES: readonly EntityType[] = ['routine', 'habit', 'template', ...DAY_TYPES]
/** What agents' tools for records work with. The routine has tools of its own (agent/routine.ts); the journal and the API page's requests never will. */
export const AGENT_TYPES = ENTITY_TYPES.filter(t => t !== 'request' && t !== 'collection' && !ROUTINE_TYPES.includes(t))
export const forAgents = (type: EntityType) => AGENT_TYPES.includes(type)

/** Fields that are a list by key, each entry with its own `at`: merged and undone one entry at a time. */
export const KEYED: ReadonlySet<string> = new Set(['log', 'blocks', 'focus'])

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
  request: { table: 'requests', titleField: 'title', label: 'API request' },
  collection: { table: 'collections', titleField: 'title', label: 'API collection' },
  status: { table: 'statuses', titleField: 'title', label: 'Status' },
  routine: { table: 'routines', titleField: 'title', label: 'Routine' },
  habit: { table: 'habits', titleField: 'title', label: 'Habit' },
  day: { table: 'days', titleField: 'date', label: 'Day' },
  journal: { table: 'journals', text: true, titleField: 'date', label: 'Journal' },
  template: { table: 'routineTemplates', titleField: 'title', label: 'Routine template' },
}

/** Fields DevFlow sets itself; not accepted from forms or agents. */
export const MANAGED: Partial<Record<EntityType, string[]>> = {
  project: ['repoSince'],
  task: ['number', 'aliases', 'claim', 'applied', 'completedAt', 'doneFrom', 'startedAt'],
  milestone: ['completedAt'],
  note: ['doneAt'],
  doc: ['file', 'source'],
  routine: ['pauses', 'archivedOn', 'past'],
  habit: ['pauses', 'archivedOn', 'past', 'checkedFrom'],
}

const changedSchema = z.object({ field: z.string(), from: z.string().nullable(), to: z.string().nullable() })
export const activitySchema = z.object({
  id: z.string(),
  at: isoDate,
  actor: z.string().nullable(),
  via: z.enum(VIA),
  action: z.string(),
  summary: z.string(),
  projectId: z.string().nullable().default(null),
  targets: z.array(z.object({ type: z.string(), id: z.string() })).default([]),
  changed: z.array(changedSchema).optional().describe('What it changed, where that is a picked value: never what a person wrote'),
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
export type ApiRequest = z.infer<typeof requestSchema>
export type Collection = z.infer<typeof collectionSchema>
export type Status = z.infer<typeof statusSchema>
export type Routine = z.infer<typeof routineSchema>
export type Habit = z.infer<typeof habitSchema>
export type Day = z.infer<typeof daySchema>
export type Journal = z.infer<typeof journalSchema>
export type Template = z.infer<typeof templateSchema>
export type LogEntry = z.infer<typeof logEntrySchema>
export type Pause = z.infer<typeof pauseSchema>
export type Measure = (typeof MEASURE)[number]
export type DayPart = (typeof DAY_PART)[number]
export type TaskLink = z.infer<typeof linkSchema>
export type GoogleRef = z.infer<typeof googleRefSchema>
export type Claim = z.infer<typeof claimSchema>
export type Activity = z.infer<typeof activitySchema>
export type Changed = z.infer<typeof changedSchema>
export type TaskStatus = (typeof TASK_STATUS)[number]
export type Via = (typeof VIA)[number]

export interface TypeMap { project: Project; phase: Phase; milestone: Milestone; task: Task; folder: Folder; note: Note; doc: Doc; snippet: Snippet; request: ApiRequest; collection: Collection; status: Status; routine: Routine; habit: Habit; day: Day; journal: Journal; template: Template }
export type EntityRecord = TypeMap[EntityType]
export type BaseRecord = z.infer<z.ZodObject<typeof baseShape>>
