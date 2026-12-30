import type { NotifyInput } from './notify'

/** A notification that is to come: when, and until when it is still worth telling. */
export interface Ahead { at: number; until: number; input: NotifyInput }

const MINUTE = 60_000
/** Shorter than any notice is up, so a look this often misses none. */
const STEP = 30 * MINUTE

/**
 * What `notices` will say between two moments, found by asking it: every half hour, then to the minute for each one that
 * is new. So a phone, which has to give Android its alarms beforehand, tells the same as a computer that looks each minute.
 */
export function ahead(notices: (now: Date) => NotifyInput[], from: number, to: number, lasts: number): Ahead[] {
  const start = Math.floor(from / MINUTE) * MINUTE
  const at = (t: number) => notices(new Date(t)), found: Ahead[] = []
  // What is up already began earlier.
  const seen = new Set(at(start).map(n => n.dedupeKey))
  for (let t = start + STEP; t < to + STEP; t += STEP) {
    for (const { dedupeKey } of at(t)) {
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      let before = t - STEP, on = t
      while (on - before > MINUTE) {
        const mid = before + Math.floor((on - before) / MINUTE / 2) * MINUTE
        if (at(mid).some(n => n.dedupeKey === dedupeKey)) on = mid; else before = mid
      }
      if (on <= to) found.push({ at: on, until: on + lasts, input: at(on).find(n => n.dedupeKey === dedupeKey)! })
    }
  }
  return found.sort((a, b) => a.at - b.at)
}
