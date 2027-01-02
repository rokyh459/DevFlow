import { execute } from '@devflow/core/actions/registry'
import type { Secret } from '@devflow/core/model/schemas'
import { isOn } from '@devflow/core/modules/flags'
import { dueOf, todayUtc } from '@devflow/core/secrets/dates'
import type { Entry } from '@devflow/core/secrets/entry'

/** The only day that is readable while it is locked, and none while reminders are off. */
export const dueNow = (e: Entry) => (isOn('passwords.reminders') ? dueOf(e) : null)

/** Those whose day isn't right any more: it passed, reminders were turned on or off, or two devices changed the entry. */
export function lateDue(records: readonly Secret[], items: readonly { id: string; entry: Entry }[]): { id: string; due: string | null; was: string | null }[] {
  const saved = new Map(records.map(r => [r.id, r.due]))
  return items.filter(i => saved.has(i.id)).map(i => ({ id: i.id, due: dueNow(i.entry), was: saved.get(i.id)! })).filter(d => d.due !== d.was)
}
export const setDue = (dates: ReturnType<typeof lateDue>) => execute('passwords.due', { dates }, { via: 'system' })

/** An old value that has stopped: it isn't shown any more, and stays in the history. */
export const withoutStopped = (e: Entry, today = todayUtc()): Entry =>
  ({ ...e, envs: Object.fromEntries(Object.entries(e.envs).map(([id, v]) => [id, v.before && v.until && v.until < today ? { ...v, before: '', until: null } : v])) })
