import { z } from 'zod'
import { dayDate, record, ref, isoDate } from './base'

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
