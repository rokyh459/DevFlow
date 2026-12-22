import { z } from 'zod'
import { getKV } from '../../database/db'
import { settingsFile } from '../storage/settingsFile'
import { currentWorkspace, databaseOf } from '../workspace/scope'
import type { NotifySource } from './catalog'
import { CUSTOM_SOUND, SOUND_NAMES, type SoundId } from './sounds'

/*
 * What the person wants to hear about. Kept in the backup (notifications.json), so every computer sends the same,
 * and merged one setting at a time: a switch flipped here and another flipped elsewhere both stay.
 */

export const PREFS_KEY = 'notify:prefs'
export const PREFS_PATH = 'notifications.json'

/** A kind's own sound: one of the sounds, or 'off' for a silent popup. */
export const kindSoundValue = z.union([z.enum(SOUND_NAMES), z.string().regex(CUSTOM_SOUND), z.literal('off')]).transform(v => v as SoundId | 'off')
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM')
export const prefsSchema = z.object({
  enabled: z.boolean().default(true).describe('Every notification, all at once'),
  popups: z.boolean().default(true).describe('System popups; off keeps them only in DevFlow'),
  sound: z.boolean().default(true),
  soundName: z.union([z.enum(SOUND_NAMES), z.string().regex(CUSTOM_SOUND)]).default('system').transform(v => v as SoundId).describe('The popup’s sound: the system’s own, one of DevFlow’s, or custom:<id>, a file added on a computer'),
  badge: z.enum(['all', 'high', 'off']).default('all').describe('What the number on the toolbar icon counts'),
  sources: z.object({ app: z.boolean().default(true), github: z.boolean().default(true), google: z.boolean().default(true) }).prefault({}),
  /** Only what differs from the catalog's defaults. `sound`: this kind's own popup sound, or 'off' for none; unset uses `soundName`. */
  kinds: z.record(z.string(), z.object({ on: z.boolean().optional(), popup: z.boolean().optional(), sound: kindSoundValue.optional() })).default({}),
  mutedProjects: z.array(z.string()).default([]).describe('Projects that send nothing'),
  quiet: z.object({
    on: z.boolean().default(false),
    from: hhmm.default('22:00'),
    to: hhmm.default('08:00'),
    /** 0 is Sunday. */
    days: z.array(z.number().int().min(0).max(6)).default([0, 1, 2, 3, 4, 5, 6]),
  }).prefault({}).describe('No popups in these hours, on this computer’s clock; they are still listed'),
  dueLead: z.number().int().min(0).max(24 * 60).default(60).describe('Minutes before a task’s due time'),
  dueMorning: hhmm.default('09:00').describe('When to tell about tasks and milestones due on a day without a time'),
  calendarLead: z.number().int().min(0).max(24 * 60).default(10).describe('Minutes before an event starts'),
  gmail: z.enum(['inbox', 'important', 'projects']).default('important').describe('Which new mail: all of the inbox, only important, only mail in a project’s label'),
})
export type NotifyPrefs = z.infer<typeof prefsSchema>
export const DEFAULT_PREFS: NotifyPrefs = prefsSchema.parse({})

export const readPrefs = (raw: unknown): NotifyPrefs => {
  const r = prefsSchema.safeParse(raw ?? {})
  return r.success ? r.data : DEFAULT_PREFS
}
export const getPrefs = async () => readPrefs(await getKV<unknown>(PREFS_KEY, {}))
/** Any workspace's settings, read from its database without putting it in place. */
export const prefsOf = async (workspace: string) =>
  workspace === currentWorkspace() ? getPrefs() : readPrefs((await databaseOf(workspace).kv.get(PREFS_KEY).catch(() => undefined))?.value ?? {})

export const sourceOn = (p: NotifyPrefs, s: NotifySource) => p.enabled && p.sources[s]

/** The sound a popup of this kind makes, or null for none. The main switch silences every kind. */
export const kindSound = (p: NotifyPrefs, kind: string): SoundId | null => {
  if (!p.sound) return null
  const own = p.kinds[kind]?.sound
  return own === 'off' ? null : own ?? p.soundName
}

/* ── In the backup ── */

export const { file: prefsFile, take: takePrefs } = settingsFile(PREFS_KEY, readPrefs)
