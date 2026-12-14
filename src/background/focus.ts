import { execute } from '../core/actions/registry'
import { addNotification } from '../core/notifications'
import { currentLogin } from '../core/session'
import { FOCUS_ALARM, focusEndsAt, focusMinutes } from '../core/time'
import type { Task } from '../core/model/schemas'
import { db } from '../database/db'

export { FOCUS_ALARM }
const PREFIX = 'devflow-focus|'
const EXTRA_MINUTES = 5
const DONE_BADGE = '✓'
const plural = (m: number) => `${m} minute${m === 1 ? '' : 's'}`

/*
 * The end of a focus session must reach you on any website, with DevFlow and its popup closed. So it doesn't
 * rest on one thing:
 * - an alarm (set when the session starts, re-checked on every change and by the once-a-minute alarm) wakes this worker;
 * - a desktop notification that stays until you act on it, with "Focus on next" and "+5 minutes";
 * - a soft chime, from a hidden page, heard even when notifications are hidden or muted;
 * - the toolbar icon counts the minutes down and shows ✓ when done;
 * - if Chrome can't show notifications, a small DevFlow window opens instead.
 */

const runningFocus = async () => {
  const me = await currentLogin()
  return db.timeEntries.filter(e => e.kind === 'focus' && !e.endAt && !e.deletedAt && e.createdBy === me).toArray()
}

/** Set the alarm for the end of the running focus session (if any). Called whenever time entries may have changed. */
export async function scheduleFocusAlarm() {
  const running = await runningFocus()
  await updateFocusBadge(running)
  await chrome.alarms.clear(FOCUS_ALARM)
  if (!running.length) return
  const end = Math.min(...running.map(focusEndsAt))
  chrome.alarms.create(FOCUS_ALARM, { when: Math.max(end, Date.now() + 1000) })
}

/** Minutes left on the toolbar icon while you focus; ✓ (until you open the popup) after. */
export async function updateFocusBadge(running?: Awaited<ReturnType<typeof runningFocus>>) {
  if (!chrome.action) return
  const list = running ?? (await runningFocus())
  const current = await chrome.action.getBadgeText({})
  if (list.length) {
    const left = Math.max(1, Math.ceil((Math.min(...list.map(focusEndsAt)) - Date.now()) / 60_000))
    await chrome.action.setBadgeBackgroundColor({ color: '#7c3aed' })
    await chrome.action.setBadgeText({ text: `${left}m` })
    await chrome.action.setTitle({ title: `DevFlow · focus, ${left} min left` })
  } else if (current && current !== DONE_BADGE && current.endsWith('m')) {
    await chrome.action.setBadgeText({ text: '' })
    await chrome.action.setTitle({ title: 'DevFlow' })
  }
}

/** A friendly line for the end of a session, so the reminder doesn't feel like an alarm clock. */
const CHEERS = [
  'Nice focus! Stand up, stretch, and drink some water.',
  'That was real deep work. Take a breath before the next thing.',
  'Session done. Look away from the screen for a minute, your eyes will thank you.',
  'Great run. A short walk is the best reward right now.',
  'Done and dusted. Roll your shoulders, then pick the next one.',
]
const cheer = () => CHEERS[Math.floor(Math.random() * CHEERS.length)]

const STATUS_RANK = ['In Progress', 'In Review', 'Testing', 'Todo', 'Backlog', 'Blocked']
const PRIORITY_RANK = ['Critical', 'Urgent', 'High', 'Medium', 'Low']

/** What to do next: the most pressing open task on Today (pinned, due or overdue), other than the one just worked on. */
export async function nextTask(workspaceId: string, exceptId: string | null): Promise<Task | null> {
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
  const open = (await db.tasks.where('workspaceId').equals(workspaceId).toArray())
    .filter(t => !t.deletedAt && !t.parentId && t.id !== exceptId && STATUS_RANK.includes(t.status) && t.status !== 'Blocked'
      && (t.today || (t.dueDate && t.dueDate <= today)))
  open.sort((a, b) => STATUS_RANK.indexOf(a.status) - STATUS_RANK.indexOf(b.status)
    || PRIORITY_RANK.indexOf(a.priority) - PRIORITY_RANK.indexOf(b.priority)
    || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')
    || a.order - b.order)
  return open[0] ?? null
}

/** End due focus sessions in every workspace and tell you, every way available. */
export async function finishDueFocus() {
  for (const ws of await db.workspaces.toArray()) {
    const res = await execute('focus.finish', {}, { workspaceId: ws.id, via: 'system' }).catch(() => null)
    const finished = (res?.result as { finished: string[] } | undefined)?.finished ?? []
    if (!finished.length) continue
    const entry = await db.timeEntries.get(finished[0])
    if (!entry) continue
    const task = entry.taskId ? await db.tasks.get(entry.taskId) : null
    const next = await nextTask(ws.id, entry.taskId)
    const minutes = focusMinutes(entry)
    await addNotification(ws.id, {
      kind: 'focus', title: `${plural(minutes)} of focus done`,
      body: [task ? `“${task.title}”.` : null, cheer(), next ? `Up next: ${next.title}` : null].filter(Boolean).join(' '),
      actor: null, targetType: entry.taskId ? 'task' : 'time', targetId: entry.taskId,
    })
    await alert({ workspaceId: ws.id, taskId: entry.taskId, taskTitle: task?.title ?? null, next, minutes })
  }
  await scheduleFocusAlarm()
}

interface FocusAlert { workspaceId: string; taskId: string | null; taskTitle: string | null; next: Task | null; minutes: number; test?: boolean }

async function alert(a: FocusAlert) {
  await chrome.action?.setBadgeBackgroundColor({ color: '#16a34a' })
  await chrome.action?.setBadgeText({ text: DONE_BADGE })
  await chrome.action?.setTitle({ title: `DevFlow · ${plural(a.minutes)} of focus done` })
  const shown = await notify(a)
  await playChime()
  if (!shown) await openReminderWindow()
}

/** The desktop notification. Returns false when Chrome can't show it (notifications blocked for DevFlow). */
async function notify(a: FocusAlert): Promise<boolean> {
  if (!chrome.notifications) return false
  try {
    const level = await chrome.notifications.getPermissionLevel()
    if (level !== 'granted') return false
    const message = [a.taskTitle ? `“${a.taskTitle}”` : null, cheer(), a.next ? `Up next: ${a.next.title}` : null].filter(Boolean).join('\n')
    const buttons = [
      ...(a.next ? [{ title: `Focus on next: ${a.next.title}`.slice(0, 60) }] : []),
      { title: `+${EXTRA_MINUTES} minutes${a.taskId ? ' on this task' : ''}` },
    ]
    // The id carries what the buttons act on: workspace, finished task, next task, length.
    const id = `${PREFIX}${a.workspaceId}|${a.taskId ?? ''}|${a.next?.id ?? ''}|${a.minutes}|${Date.now()}`
    await chrome.notifications.create(id, {
      type: 'basic', iconUrl: 'images/logo-128.png', priority: 2, requireInteraction: true, silent: false, buttons,
      title: a.test ? 'DevFlow reminders work 👍' : `🎉 ${plural(a.minutes)} of focus done`,
      message: a.test ? 'This is how the end of a focus session will look, on any website.' : message,
    })
    return true
  } catch (e) {
    console.warn('[DevFlow] focus notification failed', e)
    return false
  }
}

/** Play the chime from a hidden page (service workers can't play sound). */
async function playChime() {
  if (!chrome.offscreen) return
  try {
    const url = chrome.runtime.getURL('offscreen.html')
    const existing = await chrome.runtime.getContexts?.({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT], documentUrls: [url] })
    if (existing?.length) await chrome.runtime.sendMessage({ type: 'devflow:play-chime' })
    else await chrome.offscreen.createDocument({ url, reasons: [chrome.offscreen.Reason.AUDIO_PLAYBACK], justification: 'Chime when a focus session ends' })
    setTimeout(() => chrome.offscreen.closeDocument().catch(() => {}), 4000)
  } catch (e) {
    console.warn('[DevFlow] chime failed', e)
  }
}

/** Last resort when notifications are blocked: a small window with the popup, which shows the "focus done" banner. */
async function openReminderWindow() {
  try {
    await chrome.windows.create({ url: chrome.runtime.getURL('popup.html?reminder=1'), type: 'popup', width: 416, height: 640, focused: true })
  } catch (e) {
    console.warn('[DevFlow] reminder window failed', e)
  }
}

/** A sample reminder, so you can check that notifications aren't blocked by Chrome or the system. */
export async function testReminder(workspaceId: string) {
  const next = await nextTask(workspaceId, null)
  const shown = await notify({ workspaceId, taskId: null, taskTitle: null, next, minutes: 0, test: true })
  await playChime()
  return { shown, level: chrome.notifications ? await chrome.notifications.getPermissionLevel() : 'denied' }
}

/** Start the next session from a reminder: on the next task, or a few more minutes on the same one. */
export async function continueFocus(workspaceId: string, choice: 'next' | 'more', taskId: string | null, nextId: string | null, minutes?: number) {
  await execute('timer.start', choice === 'next' && nextId
    ? { taskId: nextId, kind: 'focus', minutes: minutes || undefined }
    : { taskId, kind: 'focus', minutes: EXTRA_MINUTES }, { workspaceId, via: 'ui' })
  await clearDoneBadge()
  await scheduleFocusAlarm()
}

export async function clearDoneBadge() {
  if (!chrome.action) return
  if ((await chrome.action.getBadgeText({})) === DONE_BADGE) {
    await chrome.action.setBadgeText({ text: '' })
    await chrome.action.setTitle({ title: 'DevFlow' })
  }
}

/** The focus notification's buttons start the next session; clicking its body opens the next (or finished) task. */
export function handleFocusNotifications() {
  chrome.notifications?.onButtonClicked.addListener(async (id, index) => {
    if (!id.startsWith(PREFIX)) return
    const [workspaceId, taskId, nextId, minutes] = id.slice(PREFIX.length).split('|')
    chrome.notifications.clear(id)
    const choice = nextId && index === 0 ? 'next' : 'more'
    await continueFocus(workspaceId, choice, taskId || null, nextId || null, Number(minutes)).catch(() => {})
  })
  chrome.notifications?.onClicked.addListener(id => {
    if (!id.startsWith(PREFIX)) return
    const [, taskId, nextId] = id.slice(PREFIX.length).split('|')
    const target = nextId || taskId
    chrome.tabs.create({ url: chrome.runtime.getURL(`index.html#/today${target ? `?task=${target}` : ''}`) })
    chrome.notifications.clear(id)
    clearDoneBadge()
  })
}
