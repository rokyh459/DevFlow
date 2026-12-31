import Dexie, { type Table } from 'dexie'
import { newId } from '../model/ids'
import type { Via } from '../model/schemas'
import { currentWorkspace } from '../workspace/scope'

/*
 * What happens in DevFlow that isn't a change to its data: backups, sign-ins, updates and problems, and the small
 * changes that Activity leaves out (a habit checked off). Activity and this are shown together. In a database of its
 * own, on this computer only: it says how this one is doing, and it never holds up or undoes what it tells of.
 */

export const LOG_KIND = ['backup', 'account', 'app', 'problem', 'change'] as const
export type LogKind = (typeof LOG_KIND)[number]
export interface LogEvent {
  id: string
  /** The last time, when it happened more than once in a row. */
  at: string
  workspace: string
  kind: LogKind
  text: string
  times: number
  via: Via
  actor: string | null
  /** Of a small change: the action. */
  action?: string
}

export class LogDB extends Dexie {
  events!: Table<LogEvent, string>
  constructor(name = 'devflow-log') {
    super(name)
    this.version(1).stores({ events: 'id, at, [workspace+at]' })
  }
}
let log = new LogDB()
/** Tests use a fresh one per case. */
export const useLogDatabase = (next: LogDB) => { log = next }

export const KEEP_EVENTS = 5000, KEEP_DAYS = 90
const AGAIN_MS = 24 * 60 * 60_000, LAST = 20, LONGEST = 300

/** A message without what may be secret in it, or what a person wrote: tokens, the values in addresses, and quoted text. */
export function cleanText(text: string): string {
  return text
    .replace(/([?&#][\w.-]+=)[^&\s]+/g, '$1…').replace(/\/\/[^/@\s]+@/g, '//…@')
    .replace(/\b(bearer|basic|token|password|secret|api[-_]?key)\b(\s*[:=]\s*|\s+(?=\S*\d))[^\s,;“”"']+/gi, '$1 …')
    .replace(/\b(?:gh[a-z]_|github_pat_|glpat-|xox[a-z]-|sk-|ya29\.|eyJ)[\w.\-/+]+/g, '…')
    .replace(/“[^”]*”|"[^"]*"/g, '“…”').replace(/\s+/g, ' ').trim().slice(0, LONGEST)
}

let sinceTidy = 0
async function tidy() {
  await log.events.where('at').below(new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString()).delete()
  const extra = (await log.events.count()) - KEEP_EVENTS
  if (extra > 0) await log.events.orderBy('at').limit(extra).delete()
}

export type NewEvent = Pick<LogEvent, 'kind' | 'text'> & Partial<Pick<LogEvent, 'via' | 'actor' | 'action' | 'workspace'>>
/** Writes it down. Never fails: what it tells of has happened either way. */
export async function logEvent({ kind, text, via = 'system', actor = null, action, workspace = currentWorkspace() }: NewEvent): Promise<void> {
  const at = new Date().toISOString()
  try {
    await log.transaction('rw', log.events, async () => {
      // The same thing again, such as a backup that fails each few minutes, is one line that counts.
      const since = new Date(Date.now() - AGAIN_MS).toISOString()
      const recent = kind === 'change' ? [] : await log.events.where('[workspace+at]').between([workspace, since], [workspace, '\uffff']).reverse().limit(LAST).toArray()
      const same = recent.find(e => e.kind === kind && e.text === text)
      if (same) await log.events.update(same.id, { at, times: same.times + 1 })
      else await log.events.add({ id: newId(), at, workspace, kind, text, times: 1, via, actor, ...(action ? { action } : {}) })
    })
    if (sinceTidy++ % 100 === 0) await tidy()
  } catch { /* no room or no database: the log is the least of it */ }
}

/** The newest first. */
export const readLog = (limit: number, workspace = currentWorkspace()) =>
  log.events.where('[workspace+at]').between([workspace, ''], [workspace, '\uffff']).reverse().limit(limit).toArray()
/** A deleted workspace leaves nothing behind. */
export const forgetLog = async (workspace: string) => {
  try { await log.events.where('[workspace+at]').between([workspace, ''], [workspace, '\uffff']).delete() } catch { /* there is none */ }
}

/* ── What tells it ── */

const some = (n: number) => `${n} ${n === 1 ? 'change' : 'changes'}`
/** Backups that had nothing to do aren't told: there is one every few minutes. */
export function logBackup({ pulled, pushed }: { pulled: number; pushed: number }) {
  const text = [pushed && `Sent ${some(pushed)}`, pulled && `Took in ${some(pulled)}`].filter(Boolean).join(', ')
  if (text) return logEvent({ kind: 'backup', text })
}
export const logBackupFailed = (e: unknown) => logEvent({ kind: 'problem', text: `Backup: ${cleanText((e as Error)?.message ?? String(e))}` })

/** `was` and `now`: who is signed in, if anyone. A renewed token is nobody new. */
export async function logSignIn(where: string, was: string | null, now: string | null, workspace?: string) {
  if (was !== now) await logEvent({ kind: 'account', text: now ? `Signed in to ${where} as ${now}` : `Signed out of ${where}`, via: 'ui', workspace })
}

/** The version that runs now, told when it is another one than before. */
export async function logVersion(version: string, before: { get(): Promise<string | null>; set(version: string): Promise<unknown> }) {
  const was = await before.get()
  if (was === version) return
  await before.set(version)
  if (was) await logEvent({ kind: 'app', text: `Updated from ${was} to ${version}` })
}

/** DevFlow's own warnings all start with this. Those of a backup are told by the backup. */
const OURS = /^(?:\[DevFlow\]|DevFlow:)(?!\s*(?:backup|sync):)\s*(.*)$/s
const sayOf = (x: unknown) => (x instanceof Error ? x.message : typeof x === 'string' ? x : '')
export function problemText(args: unknown[]): string | null {
  const ours = typeof args[0] === 'string' ? OURS.exec(args[0]) : null
  if (!ours) return null
  // What comes third is where in the code: for the console.
  const text = cleanText([ours[1].replace(/:\s*$/, ''), sayOf(args[1])].filter(Boolean).join(': '))
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : null
}
/** Not a fault, or another extension's. */
const NOT_OURS = /^(ResizeObserver loop|Script error)/
/** From here on, what goes wrong in this page or worker is also in the log. Nothing that was in the console leaves it. */
export function watchProblems() {
  for (const level of ['warn', 'error'] as const) {
    const before = console[level].bind(console)
    console[level] = (...args: unknown[]) => { before(...args); const text = problemText(args); if (text) void logEvent({ kind: 'problem', text }) }
  }
  const uncaught = (e: unknown) => { const text = cleanText(sayOf(e)); if (text && !NOT_OURS.test(text)) void logEvent({ kind: 'problem', text }) }
  addEventListener('error', e => uncaught((e as ErrorEvent).error ?? (e as ErrorEvent).message))
  addEventListener('unhandledrejection', e => uncaught((e as PromiseRejectionEvent).reason))
}
