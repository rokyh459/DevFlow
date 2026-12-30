import { FIELD_NAMES } from '@devflow/core/actions/entities/shared'
import type { LogEvent, LogKind } from '@devflow/core/log/log'
import type { Activity } from '@devflow/core/model/schemas'

/** A line of Activity: a change, or something else that happened (core/log). */
export type Entry = Activity & { undoable: boolean; event?: LogKind; times?: number }

export const EVENT_LABELS: Record<Exclude<LogKind, 'change'>, string> = { backup: 'Backup', account: 'Account', app: 'DevFlow', problem: 'Problem' }

export const entryOf = (e: LogEvent): Entry => ({
  id: e.id, at: e.at, actor: e.actor, via: e.via, action: e.action ?? e.kind, summary: e.text, projectId: null, targets: [], undoable: false, event: e.kind, times: e.times,
})

/** `status: Todo → Done`. Empty for what the summary says already. */
export const changedText = (a: Activity) => (a.changed ?? []).map(c => `${FIELD_NAMES[c.field] ?? c.field}: ${c.from ?? 'none'} → ${c.to ?? 'none'}`).join(', ')
