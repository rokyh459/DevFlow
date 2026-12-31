/**
 * Reminders ring from Android's alarms, to the minute and with the app closed (Reminders.kt). The background works out
 * the coming days and hands them over as finished notifications; what has rung is put in DevFlow's list afterwards.
 */
import { decide } from '@devflow/core/notify/gate'
import { fromOf, keyIn, notify, POPUP_PREFIX, type NotifyInput } from '@devflow/core/notify/notify'
import { getPrefs, kindSound, sourceOn } from '@devflow/core/notify/prefs'
import { kindDef } from '@devflow/core/notify/catalog'
import { dueAhead } from '@devflow/core/notify/sources/due'
import { loadFlags } from '@devflow/core/modules/flags'
import { noticesOfModules } from '@devflow/modules/system/worker'
import { newId } from '@devflow/core/model/ids'
import { listWorkspaces } from '@devflow/core/workspace/registry'
import { withWorkspace } from '@devflow/core/workspace/scope'
import { db } from '@devflow/core/database/db'
import { shared } from '@devflow/core/database/shared'
import { popupButtons } from './chrome'
import { call } from './native'

const HOUR = 3_600_000, DAYS = 7, MOST = 300
/** `popup` as Notify.kt shows it; null is only listed (quiet hours, or the person wants no popup of it). */
interface Reminder { key: string; id: string; at: number; until: number; ws: string; input: NotifyInput; popup: object | null }

let turn: Promise<unknown> = Promise.resolve()
/** One at a time: listing and planning both look at what has rung. */
const inTurn = <T>(fn: () => Promise<T>) => { const p = turn.then(fn, fn); turn = p.catch(() => {}); return p }

export const planReminders = () => inTurn(async () => {
  const now = Date.now(), to = now + DAYS * 24 * HOUR, all: Reminder[] = []
  // A failure leaves what was planned before: old reminders are better than none.
  for (const { id: ws } of await listWorkspaces()) await withWorkspace(ws, async () => {
    const prefs = await getPrefs()
    if (!sourceOn(prefs, 'app')) return
    const due = dueAhead(await db.tasks.filter(t => !!t.dueDate).toArray(), await db.milestones.filter(m => !!m.targetDate).toArray(), prefs, now - 12 * HOUR, to)
    await loadFlags()
    const theirs = (await Promise.all(noticesOfModules().map(n => n.ahead(now - HOUR, to)))).flat()
    for (const { at, until, input } of [...theirs, ...due]) {
      const { source, priority } = kindDef(input.kind)!, key = keyIn(ws, input.dedupeKey)
      const verdict = decide({ kind: input.kind, source, projectId: input.projectId ?? null }, prefs, new Date(at))
      if (!verdict.store || (at <= now && await shared.notifications.where('dedupeKey').equals(key).count())) continue
      const id = newId()
      all.push({ key, id, at, until, ws, input, popup: verdict.popup ? {
        id: POPUP_PREFIX + id, title: input.title, body: input.body ?? '', from: await fromOf({ workspaceIds: [ws], source }),
        silent: !kindSound(prefs, input.kind), high: priority === 'high', buttons: popupButtons(input.buttons ?? []),
      } : null })
    }
  })
  await call('reminders_set', { items: all.sort((a, b) => a.at - b.at).slice(0, MOST) })
})

export const listReminders = () => inTurn(async () => {
  const rung = await call<Reminder[]>('reminders_rung')
  for (const r of rung) await withWorkspace(r.ws, () => notify({ ...r.input, at: new Date(r.at).toISOString(), told: { id: r.id, popup: !!r.popup } }))
    .catch(e => console.warn('[DevFlow] reminder:', (e as Error).message))
  if (rung.length) await call('reminders_listed', { ids: rung.map(r => r.id) })
})
