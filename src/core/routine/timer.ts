import { getKV } from '../../database/db'
import type { RoutinePrefs } from './prefs'

/*
 * The focus timer: one per workspace, kept as when it was started, never as a count, so closing the popup, the page or
 * Chrome loses nothing. On this computer only; what was worked goes in the day's `focus` when it stops.
 */

export const TIMER_KEY = 'routine:timer'
export interface Timer {
  id: string
  phase: 'focus' | 'break'
  title: string; taskId: string | null; habitId: string | null
  /** With breaks, round after round. Without, it is over when it ends. */
  cycle: boolean
  /** How long it is, and how much of that was over at the last pause. */
  seconds: number; spent: number
  /** Running since; null while it is paused or waits to be started. */
  since: string | null
  began: string | null
  /** Focus rounds finished since the last long break. */
  round: number
}
export const getTimer = () => getKV<Timer | null>(TIMER_KEY, null)

export const spentOf = (t: Timer, now: number) => Math.min(t.seconds, Math.max(0, t.spent + (t.since ? (now - Date.parse(t.since)) / 1000 : 0)))
export const leftOf = (t: Timer, now: number) => t.seconds - spentOf(t, now)
export const endsAt = (t: Timer) => (t.since ? Date.parse(t.since) + (t.seconds - t.spent) * 1000 : null)
export const isOver = (t: Timer, now: number) => { const end = endsAt(t); return end !== null && end <= now }
/** 24:05, or 1:04:05. Rounded up, so it reads 0:00 only when it is over. */
export function clockText(seconds: number) {
  const s = Math.ceil(seconds), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), pad = (n: number) => String(n).padStart(2, '0')
  return `${h ? `${h}:${pad(m)}` : m}:${pad(s % 60)}`
}

/** Shorter than this isn't worth writing down: it was started by mistake. */
export const LEAST = 60
/** Found over only this long after (the computer slept): what comes next waits to be started. */
const LATE = 5 * 60_000

/** What comes when a phase is over or skipped; null when nothing does. */
export function nextTimer(t: Timer, focus: RoutinePrefs['focus'], id: string, now: number, skipped = false): Timer | null {
  if (!t.cycle) return null
  const late = !skipped && now - (endsAt(t) ?? now) > LATE
  const round = t.phase === 'focus' ? t.round + 1 : t.round >= focus.rounds ? 0 : t.round
  const phase = t.phase === 'focus' ? 'break' as const : 'focus' as const
  const minutes = phase === 'focus' ? focus.work : round >= focus.rounds ? focus.long : focus.short
  const goes = !late && (skipped || (phase === 'break' ? focus.autoBreak : focus.autoWork)), at = goes ? new Date(now).toISOString() : null
  return { ...t, id, phase, round, seconds: minutes * 60, spent: 0, since: at, began: at }
}
