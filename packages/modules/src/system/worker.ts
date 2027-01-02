import { later } from '@devflow/core/each'
import { isOn } from '@devflow/core/modules/flags'
import type { WorkerPart } from '@devflow/core/modules/worker'
import { captureWorker } from '../capture/worker'
import { deploymentsWorker } from '../deployments/worker'
import { docsWorker } from '../docs/worker'
import { expensesWorker } from '../expenses/worker'
import { inspectWorker } from '../inspect/worker'
import { noDates, passwordsWorker } from '../passwords/worker'
import { routineWorker } from '../routine/worker'
import { tasksWorker } from '../tasks/worker'

/** What the modules that are on do in the background. Called in the workspace the work is for, with its flags read. */
const PARTS: WorkerPart[] = [tasksWorker, deploymentsWorker, docsWorker, routineWorker, expensesWorker, passwordsWorker, inspectWorker, captureWorker]

const every = <K extends keyof WorkerPart>(what: K) => PARTS.flatMap(p => (p[what] ?? []) as NonNullable<WorkerPart[K]>[number][]).filter(x => isOn(x.module))
/** One that fails doesn't keep the others from their turn. */
const each = async <T extends object>(list: T[], name: (x: T) => string, run: (x: T) => Promise<unknown>) => {
  for (const x of list) await run(x).catch(e => console.warn(`[DevFlow] ${name(x)}:`, (e as Error).message))
}

/** What a module that is off leaves behind, where it promised not to. */
export const tidyOff = () => noDates().catch(e => console.warn('[DevFlow] password reminders:', (e as Error).message))
export const tickModules = (o: { read: boolean }) => each(every('tick'), x => x.name, x => x.run(o))
export const followModules = (tables: string[] | undefined) => {
  for (const f of every('follow')) if (!tables || tables.some(t => f.tables.includes(t))) later(f.key, f.delay, async () => { if (isOn(f.module)) await f.run() })
}
/** Asked before any workspace is entered, so whether the module is on is looked at when it runs. */
export const isModuleAlarm = (name: string) => PARTS.some(p => p.alarm?.some(a => a.is(name)))
export const alarmModules = (name: string) => each(every('alarm').filter(a => a.is(name)), x => x.module, x => x.run())
export const actedModules = (action: string) => each(every('acted').filter(a => a.is(action)), x => x.module, x => x.run())
const menus = PARTS.flatMap(p => p.menu ?? [])
/** Its entries in Chrome's right-click menu are made once, when DevFlow is installed or updated. Those of what is off are hidden. */
export const makeMenus = () => { for (const { module, chosen: _, first: __, ...item } of menus) chrome.contextMenus.create({ ...item, visible: isOn(module) }) }
export const menusInStep = () => { for (const m of menus) chrome.contextMenus.update(m.id, { visible: isOn(m.module) }, () => void chrome.runtime.lastError) }
export const menuOfModule = (id: unknown) => every('menu').find(m => m.id === id)
export const noticesOfModules = () => every('notices')
export const buttonOfModule = (kind: string) => every('buttons').find(b => b.kinds.includes(kind))
const calendars = PARTS.flatMap(p => p.calendar ?? [])
export const calendarModules = (before: () => Promise<void>) => each(calendars, x => x.name, x => x.sync(before))
/** Tables whose changes show in the calendar. */
export const calendarTables = calendars.flatMap(c => c.tables)
/** Recording a page for a bug report: Chrome's messages and closed tabs reach it through the background. */
export { fromRecordedPage, recordedTabClosed, startRecording, stopRecording, tidyRecording } from '../capture/bug'
