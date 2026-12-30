import { kindDef, type NotifySource } from './catalog'
import type { NotifyPrefs } from './prefs'
import { shows } from '../modules/flags'

/** What becomes of one notification: listed in DevFlow, and raised as a system popup. Pure, so it is tested alone. */
export interface Decision { store: boolean; popup: boolean; why: string }

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))

/** Inside quiet hours on this computer's clock. Hours that pass midnight belong to the day they start on. */
export function inQuiet(q: NotifyPrefs['quiet'], now: Date): boolean {
  if (!q.on) return false
  const at = now.getHours() * 60 + now.getMinutes(), from = minutes(q.from), to = minutes(q.to)
  if (from === to) return q.days.includes(now.getDay())
  if (from < to) return at >= from && at < to && q.days.includes(now.getDay())
  // 22:00 → 08:00: the evening of a day, or the morning after one.
  if (at >= from) return q.days.includes(now.getDay())
  if (at < to) return q.days.includes((now.getDay() + 6) % 7)
  return false
}

export const kindOn = (p: NotifyPrefs, kind: string) => p.kinds[kind]?.on ?? kindDef(kind)?.on ?? true
export const kindPopup = (p: NotifyPrefs, kind: string) => p.kinds[kind]?.popup ?? kindDef(kind)?.popup ?? true

export function decide(event: { kind: string; source: NotifySource; projectId: string | null }, p: NotifyPrefs, now: Date): Decision {
  const none = (why: string): Decision => ({ store: false, popup: false, why })
  if (!p.enabled) return none('all notifications are off')
  if (!p.sources[event.source]) return none(`${event.source} notifications are off`)
  if (!shows('kinds', event.kind)) return none('its module is off')
  if (!kindOn(p, event.kind)) return none('this kind is off')
  if (event.projectId && p.mutedProjects.includes(event.projectId)) return none('the project is muted')
  const quiet = (why: string): Decision => ({ store: true, popup: false, why })
  if (!p.popups) return quiet('popups are off')
  if (!kindPopup(p, event.kind)) return quiet('only listed in DevFlow')
  if (inQuiet(p.quiet, now)) return quiet('quiet hours')
  return { store: true, popup: true, why: '' }
}
