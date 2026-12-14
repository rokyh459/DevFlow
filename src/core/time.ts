import type { TimeEntry } from './model/schemas'

/** Default length of a focus session, in minutes. */
export const FOCUS_MINUTES = 25

/** How long a focus session is planned to run. */
export const focusMinutes = (entry: Pick<TimeEntry, 'minutes'>) => entry.minutes ?? FOCUS_MINUTES

/** When a focus session is due to end (ms since epoch). */
export const focusEndsAt = (entry: Pick<TimeEntry, 'startAt' | 'minutes'>) => Date.parse(entry.startAt) + focusMinutes(entry) * 60_000

/**
 * A task's timer counter: the time of every entry, counted only from `resetAt` on (Reset moves that point;
 * the entries themselves stay for reports). A running entry counts up to `now`.
 */
export function trackedMs(entries: Pick<TimeEntry, 'startAt' | 'endAt' | 'deletedAt'>[], resetAt: string | null, now = Date.now()) {
  const from = resetAt ? Date.parse(resetAt) : -Infinity
  let total = 0
  for (const e of entries) {
    if (e.deletedAt) continue
    const start = Math.max(Date.parse(e.startAt), from)
    const end = e.endAt ? Date.parse(e.endAt) : now
    if (end > start) total += end - start
  }
  return total
}

/** Name of the alarm that ends focus sessions (the background worker handles it). */
export const FOCUS_ALARM = 'devflow-focus'

/**
 * Arm the end-of-focus alarm right away, from whichever extension page started the session. Alarms belong to the
 * extension, not the page, so it fires in the background even after the popup closes. Fire-and-forget: this may
 * run inside a database transaction, which must not wait on anything else.
 */
export function armFocusAlarm(entry: Pick<TimeEntry, 'startAt' | 'minutes'>) {
  if (typeof chrome === 'undefined' || !chrome.alarms?.create) return
  try {
    void Promise.resolve(chrome.alarms.create(FOCUS_ALARM, { when: Math.max(focusEndsAt(entry), Date.now() + 1000) })).catch(() => {})
  } catch { /* not in an extension context (tests) */ }
}
