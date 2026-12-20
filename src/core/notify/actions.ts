import { z } from 'zod'
import { defineAction } from '../actions/registry'
import { getPrefs, kindSoundValue, PREFS_KEY, prefsSchema, type NotifyPrefs } from './prefs'
import { kindDef, SOURCE_LABEL, type NotifySource } from './catalog'
import { CUSTOM_SOUND, isCustom, SOUND_LABEL, SOUND_NAMES, type SoundId, type SoundName } from './sounds'

/** Notification settings change through an action, so a change is in Activity, can be undone, and agents can make it. */

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM')
export const prefsPatch = z.object({
  enabled: z.boolean().optional(),
  popups: z.boolean().optional(),
  sound: z.boolean().optional(),
  soundName: z.union([z.enum(SOUND_NAMES), z.string().regex(CUSTOM_SOUND)]).transform(v => v as SoundId).optional(),
  badge: z.enum(['all', 'high', 'off']).optional(),
  sources: z.object({ app: z.boolean(), github: z.boolean(), google: z.boolean() }).partial().optional(),
  kinds: z.record(z.string(), z.object({ on: z.boolean(), popup: z.boolean(), sound: z.union([kindSoundValue, z.literal('default')]) }).partial()).optional()
    .describe('By kind, as notifications_settings lists them. sound: its own popup sound (a sound name or custom:<id>), "off" for silent, "default" for the main sound'),
  muteProject: z.object({ id: z.string(), muted: z.boolean() }).optional(),
  quiet: z.object({ on: z.boolean(), from: hhmm, to: hhmm, days: z.array(z.number().int().min(0).max(6)) }).partial().optional(),
  dueLead: z.number().int().min(0).max(1440).optional(),
  dueMorning: hhmm.optional(),
  calendarLead: z.number().int().min(0).max(1440).optional(),
  gmail: z.enum(['inbox', 'important', 'projects']).optional(),
}).strict()
export type PrefsPatch = z.infer<typeof prefsPatch>

export function applyPatch(p: NotifyPrefs, patch: PrefsPatch): NotifyPrefs {
  const { muteProject, sources, kinds, quiet, ...rest } = patch
  const next: NotifyPrefs = { ...p, ...rest, sources: { ...p.sources, ...sources }, quiet: { ...p.quiet, ...quiet }, kinds: { ...p.kinds } }
  for (const [kind, { sound, ...v }] of Object.entries(kinds ?? {})) {
    const entry = { ...next.kinds[kind], ...v }
    // "default" takes the kind's own sound away: it plays the main one again.
    if (sound === 'default') delete entry.sound
    else if (sound !== undefined) entry.sound = sound
    next.kinds[kind] = entry
  }
  if (muteProject) next.mutedProjects = muteProject.muted ? [...new Set([...p.mutedProjects, muteProject.id])] : p.mutedProjects.filter(id => id !== muteProject.id)
  return prefsSchema.parse(next)
}

const onOff = (v: boolean) => (v ? 'on' : 'off')
function describe(patch: PrefsPatch, projectName?: string): string {
  const parts: string[] = []
  if (patch.enabled !== undefined) parts.push(`all notifications ${onOff(patch.enabled)}`)
  if (patch.popups !== undefined) parts.push(`popups ${onOff(patch.popups)}`)
  if (patch.sound !== undefined) parts.push(`sound ${onOff(patch.sound)}`)
  if (patch.soundName) parts.push(`sound: ${isCustom(patch.soundName) ? 'your own' : SOUND_LABEL[patch.soundName as SoundName]}`)
  if (patch.badge) parts.push(`badge: ${patch.badge}`)
  for (const [s, v] of Object.entries(patch.sources ?? {})) parts.push(`${SOURCE_LABEL[s as NotifySource]} ${onOff(!!v)}`)
  for (const [k, v] of Object.entries(patch.kinds ?? {})) {
    const label = kindDef(k)?.label ?? k
    if (v.on !== undefined) parts.push(`“${label}” ${onOff(v.on)}`)
    if (v.popup !== undefined) parts.push(`“${label}” ${v.popup ? 'pops up' : 'only listed'}`)
    if (v.sound !== undefined) parts.push(`“${label}” sound: ${v.sound === 'default' ? 'the main one' : v.sound === 'off' ? 'none' : isCustom(v.sound) ? 'your own' : SOUND_LABEL[v.sound as SoundName]}`)
  }
  if (patch.muteProject) parts.push(`${projectName ?? 'a project'} ${patch.muteProject.muted ? 'muted' : 'unmuted'}`)
  if (patch.quiet) parts.push('quiet hours')
  if (patch.dueLead !== undefined || patch.dueMorning) parts.push('due date timing')
  if (patch.calendarLead !== undefined) parts.push(`events ${patch.calendarLead} min before`)
  if (patch.gmail) parts.push(`mail: ${patch.gmail}`)
  return `Notifications: ${parts.join(', ') || 'no change'}`
}

defineAction({
  name: 'notify.prefs.update',
  title: 'Change notification settings',
  description: 'Turn notifications on or off: all of them, a source (app, github, google), one kind, popups, a project; quiet hours and timing.',
  input: prefsPatch,
  async run(ctx, patch) {
    const before = await getPrefs()
    const after = applyPatch(before, patch)
    if (JSON.stringify(after) !== JSON.stringify(before)) await ctx.put('kv', PREFS_KEY, { key: PREFS_KEY, value: after })
    const project = patch.muteProject && await ctx.get('project', patch.muteProject.id)
    return { result: after, summary: describe(patch, project?.name) }
  },
})

