import { z } from 'zod'
import { projectSchema, phaseSchema, milestoneSchema, taskSchema, linkSchema, claimSchema } from './schemas/plan'
import { folderSchema, noteSchema, docSchema, snippetSchema } from './schemas/writing'
import { requestSchema, collectionSchema, statusSchema } from './schemas/requests'
import { routineSchema, habitSchema, daySchema, journalSchema, templateSchema, logEntrySchema, pauseSchema, MEASURE, DAY_PART } from './schemas/routine'
import { moneyAccountSchema, moneyCategorySchema, moneyDebtSchema, moneyEntrySchema, moneyGoalSchema, moneyPlanSchema, moneyTemplateSchema, planLineSchema } from './schemas/money'
import { secretSchema } from './schemas/secrets'
import { deploySchema, placeSchema } from './schemas/deployments'
import { isoDate, VIA, googleRefSchema, TASK_STATUS, baseShape } from './schemas/base'

/**
 * The single source of truth for every DevFlow record.
 * Types, action inputs, agent tool schemas and the backup repo's JSON Schemas are all derived from here.
 */

export * from './schemas/base'
export * from './schemas/plan'
export * from './schemas/writing'
export * from './schemas/requests'
export * from './schemas/routine'
export * from './schemas/money'
export * from './schemas/secrets'
export * from './schemas/deployments'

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
  moneyAccount: moneyAccountSchema,
  moneyCategory: moneyCategorySchema,
  moneyEntry: moneyEntrySchema,
  moneyPlan: moneyPlanSchema,
  moneyTemplate: moneyTemplateSchema,
  moneyDebt: moneyDebtSchema,
  moneyGoal: moneyGoalSchema,
  secret: secretSchema,
  place: placeSchema,
  deploy: deploySchema,
} as const

export type EntityType = keyof typeof ENTITY_SCHEMAS
export const ENTITY_TYPES = Object.keys(ENTITY_SCHEMAS) as EntityType[]
/** One record a day, written only through the routine's own actions: nobody creates, trashes or looks one up. */
export const DAY_TYPES: readonly EntityType[] = ['day', 'journal']
const ROUTINE_TYPES: readonly EntityType[] = ['routine', 'habit', 'template', ...DAY_TYPES]
const MONEY_TYPES: readonly EntityType[] = ['moneyAccount', 'moneyCategory', 'moneyEntry', 'moneyPlan', 'moneyTemplate', 'moneyDebt', 'moneyGoal']
/**
 * What agents' tools for records work with. The routine has tools of its own (agent/routine.ts); the journal, the API page's
 * requests and passwords never will. Where a project runs has its own too (modules/deployments).
 */
const NOT_TOLD: readonly EntityType[] = ['request', 'collection', 'secret', 'place', 'deploy', ...ROUTINE_TYPES, ...MONEY_TYPES]
export const AGENT_TYPES = ENTITY_TYPES.filter(t => !NOT_TOLD.includes(t))
export const forAgents = (type: EntityType) => AGENT_TYPES.includes(type)

/** Fields that are a list by key, each entry with its own `at`: merged and undone one entry at a time. */
export const KEYED: ReadonlySet<string> = new Set(['log', 'blocks', 'focus', 'lines'])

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
  moneyAccount: { table: 'moneyAccounts', titleField: 'name', label: 'Account' },
  moneyCategory: { table: 'moneyCategories', titleField: 'name', label: 'Category' },
  moneyEntry: { table: 'moneyEntries', titleField: 'title', label: 'Transaction' },
  moneyPlan: { table: 'moneyPlans', titleField: 'month', label: 'Month plan' },
  moneyTemplate: { table: 'moneyTemplates', titleField: 'name', label: 'Plan template' },
  moneyDebt: { table: 'moneyDebts', titleField: 'person', label: 'Loan' },
  moneyGoal: { table: 'moneyGoals', titleField: 'name', label: 'Goal' },
  // Its name is encrypted: it has none where a name is asked for.
  secret: { table: 'secrets', titleField: '', label: 'Password' },
  place: { table: 'places', titleField: 'name', label: 'Place' },
  deploy: { table: 'deploys', titleField: 'version', label: 'Deploy' },
}

/** Fields DevFlow sets itself; not accepted from forms or agents. */
export const MANAGED: Partial<Record<EntityType, string[]>> = {
  project: ['repoSince', 'environments'],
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
export type MoneyAccount = z.infer<typeof moneyAccountSchema>
export type MoneyCategory = z.infer<typeof moneyCategorySchema>
export type MoneyEntry = z.infer<typeof moneyEntrySchema>
export type MoneyPlan = z.infer<typeof moneyPlanSchema>
export type MoneyTemplate = z.infer<typeof moneyTemplateSchema>
export type MoneyDebt = z.infer<typeof moneyDebtSchema>
export type MoneyGoal = z.infer<typeof moneyGoalSchema>
export type Secret = z.infer<typeof secretSchema>
export type Place = z.infer<typeof placeSchema>
export type Deploy = z.infer<typeof deploySchema>
export type PlanLine = z.infer<typeof planLineSchema>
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

export interface TypeMap {
  project: Project; phase: Phase; milestone: Milestone; task: Task; folder: Folder; note: Note
  doc: Doc; snippet: Snippet; request: ApiRequest; collection: Collection; status: Status; routine: Routine
  habit: Habit; day: Day; journal: Journal; template: Template
  moneyAccount: MoneyAccount; moneyCategory: MoneyCategory; moneyEntry: MoneyEntry; moneyPlan: MoneyPlan; moneyTemplate: MoneyTemplate
  moneyDebt: MoneyDebt; moneyGoal: MoneyGoal; secret: Secret; place: Place; deploy: Deploy
}
export type EntityRecord = TypeMap[EntityType]
type KeysOf<U> = U extends unknown ? keyof U : never
type FieldOf<U, K extends PropertyKey> = U extends unknown ? (K extends keyof U ? U[K] : never) : never
/** For code that works on every type: each field that some type has. A record without it answers undefined. */
export type AnyRecord = BaseRecord & { [K in Exclude<KeysOf<EntityRecord>, keyof BaseRecord>]?: FieldOf<EntityRecord, K> }
/** What is given to make or change a record of whatever type. */
export type Fields = Partial<AnyRecord>
export type BaseRecord = z.infer<z.ZodObject<typeof baseShape>>
