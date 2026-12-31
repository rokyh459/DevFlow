/*
 * When to sync. A change goes a moment after it was made. What others change is told by the server (live.ts); while
 * that isn't connected it is asked for every few minutes, and now and then all the same.
 */
export const SOON_MS = 1_500
export const LOOK_MS = 5 * 60_000, LOOK_LIVE_MS = 30 * 60_000
/** After a failure: longer each time, up to five minutes. */
export const retryMs = (failures: number) => Math.min(5 * 60_000, 5_000 * 2 ** (failures - 1))

export function nextAt(s: { waiting: boolean; at: number | null; live: boolean; failures: number; failedAt: number }, now = Date.now()) {
  const due = s.waiting ? now : s.at === null ? now : s.at + (s.live ? LOOK_LIVE_MS : LOOK_MS)
  return s.failures ? Math.max(due, s.failedAt + retryMs(s.failures)) : due
}
