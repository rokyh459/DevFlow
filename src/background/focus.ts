import { execute } from '../core/actions/registry'
import { FOCUS_MINUTES } from '../core/actions/entities'
import { addNotification } from '../core/notifications'
import { currentLogin } from '../core/session'
import { db } from '../database/db'
import { showDesktop } from './notify'

export const FOCUS_ALARM = 'devflow-focus'

/** Set an alarm for the end of the running focus session (if any). Called whenever time entries may have changed. */
export async function scheduleFocusAlarm() {
  const me = await currentLogin()
  const running = await db.timeEntries.filter(e => e.kind === 'focus' && !e.endAt && !e.deletedAt && e.createdBy === me).toArray()
  await chrome.alarms.clear(FOCUS_ALARM)
  if (!running.length) return
  const end = Math.min(...running.map(e => Date.parse(e.startAt))) + FOCUS_MINUTES * 60_000
  chrome.alarms.create(FOCUS_ALARM, { when: Math.max(end, Date.now() + 1000) })
}

/** End due focus sessions in every workspace and say so. */
export async function finishDueFocus() {
  for (const ws of await db.workspaces.toArray()) {
    const res = await execute('focus.finish', {}, { workspaceId: ws.id, via: 'system' }).catch(() => null)
    const finished = (res?.result as { finished: string[] } | undefined)?.finished ?? []
    if (!finished.length) continue
    const entry = await db.timeEntries.get(finished[0])
    const task = entry?.taskId ? await db.tasks.get(entry.taskId) : null
    const n = await addNotification(ws.id, {
      kind: 'focus', title: `${FOCUS_MINUTES} minutes of focus done`,
      body: task ? `“${task.title}”. Take a short break.` : 'Take a short break.',
      actor: null, targetType: 'time', targetId: null,
    })
    showDesktop(n)
  }
  await scheduleFocusAlarm()
}
