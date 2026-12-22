import { z } from 'zod'
import { getKV } from '../../database/db'
import { settingsFile } from '../storage/settingsFile'

/** How the person's day works. In kv, and in the backup as routines.json. */
export const ROUTINE_PREFS_KEY = 'routine:prefs'
export const ROUTINE_PREFS_PATH = 'routines.json'

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM')
const questions = z.array(z.string().trim().min(1).max(300)).max(12, 'At most 12 questions')
export const routinePrefsSchema = z.object({
  /** Until noon at most: later, it would be the day itself that is cut in two. */
  dayEnds: hhmm.refine(t => t < '12:00', 'The day can end at noon at the latest').default('03:00').describe('What is done after midnight but before this counts for the day before'),
  weekStart: z.number().int().min(0).max(6).default(1).describe('0 is Sunday'),
  weekend: z.array(z.number().int().min(0).max(6)).min(1, 'The weekend has at least one day').max(6, 'Leave at least one weekday').default([6, 0]).describe('Its days; 0 is Sunday'),
  parts: z.object({ morning: hhmm.default('05:00'), afternoon: hhmm.default('12:00'), evening: hhmm.default('17:00') }).prefault({}).describe('When each part of the day starts'),
  streak: z.object({
    skipsKeep: z.boolean().default(true).describe('A skipped day doesn’t end a streak'),
    grace: z.number().int().min(0).max(3).default(0).describe('Misses in a row that don’t end a streak'),
  }).prefault({}),
  remind: z.object({
    later: z.number().int().min(1).max(240).default(10).describe('Minutes until a reminder put off comes again'),
    streakAt: hhmm.default('20:00').describe('When to tell about streaks that end with the day'),
  }).prefault({}),
  plan: z.object({
    from: hhmm.default('08:00'), to: hhmm.default('22:00').describe('The hours there are to plan'),
    minutes: z.number().int().min(5).max(480).default(60).describe('How long a new block is, for a task without a size'),
    unfinished: z.enum(['ask', 'move', 'leave']).default('ask').describe('What wasn’t done of the plan: asked about on the next day, moved to it, or left'),
    events: z.boolean().default(true).describe('Shows the events of Google Calendar'),
  }).prefault({}),
  review: z.object({
    mood: z.boolean().default(true), energy: z.boolean().default(true),
    day: questions.default(['What went well?', 'What could have gone better?', 'What matters most tomorrow?']),
    week: questions.default(['What went well this week?', 'What got in the way?', 'One change for next week']),
    remindDay: z.boolean().default(false), dayAt: hhmm.default('21:00'),
    remindWeek: z.boolean().default(false), weekday: z.number().int().min(0).max(6).default(0).describe('0 is Sunday'), weekAt: hhmm.default('18:00'),
  }).prefault({}).describe('The journal: what it asks, and when it reminds'),
  focus: z.object({
    work: z.number().int().min(1).max(240).default(25), short: z.number().int().min(1).max(120).default(5), long: z.number().int().min(1).max(240).default(15),
    rounds: z.number().int().min(1).max(12).default(4).describe('Rounds of work before a long break'),
    autoBreak: z.boolean().default(true).describe('Breaks start by themselves'), autoWork: z.boolean().default(false).describe('Work starts by itself after a break'),
    autoStep: z.boolean().default(true).describe('In a guided run, the time of the next step starts by itself'),
  }).prefault({}).describe('The focus timer, in minutes'),
})
export type RoutinePrefs = z.infer<typeof routinePrefsSchema>
export const DEFAULT_ROUTINE_PREFS: RoutinePrefs = routinePrefsSchema.parse({})

export const readRoutinePrefs = (raw: unknown): RoutinePrefs => {
  const r = routinePrefsSchema.safeParse(raw ?? {})
  return r.success ? r.data : DEFAULT_ROUTINE_PREFS
}
export const getRoutinePrefs = async () => readRoutinePrefs(await getKV<unknown>(ROUTINE_PREFS_KEY, {}))

export const { file: routinePrefsFile, take: takeRoutinePrefs } = settingsFile(ROUTINE_PREFS_KEY, readRoutinePrefs)
