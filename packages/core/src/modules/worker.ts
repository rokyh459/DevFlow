import type { NotificationRow } from '../database/db'
import type { Ahead } from '../notify/ahead'
import type { NotifyInput } from '../notify/notify'

type Of<T> = { module: string } & T

/** For the background worker. It can't load code later, so these are in it whether they are on or not. Types only: the list is in modules/system/worker.ts. */
export interface WorkerPart {
  /** Each minute, in each workspace, before the notifications. `read`: this device may ask GitHub. */
  tick?: Of<{ name: string; run(o: { read: boolean }): Promise<unknown> }>[]
  /** Soon after a change to one of these tables, in the workspace it was made in. */
  follow?: Of<{ tables: string[]; key: string; delay: number; run(): Promise<unknown> }>[]
  /** Chrome's alarms it set itself. */
  alarm?: Of<{ is(name: string): boolean; run(): Promise<unknown> }>[]
  /** After an action a page had the worker run. */
  acted?: Of<{ is(action: string): boolean; run(): Promise<unknown> }>[]
  /** What it has to tell now, and in the time to come (the phone plans that ahead). */
  notices?: Of<{ name: string; now(): Promise<NotifyInput[]>; ahead(from: number, to: number): Promise<Ahead[]> }>[]
  /** An entry in Chrome's right-click menu on any page. */
  menu?: Of<{ id: string; title: string; contexts: chrome.contextMenus.CreateProperties['contexts']; documentUrlPatterns?: string[]
    /** Run at once: Chrome opens a side panel only while it still counts as the click. */
    first?(tab: chrome.tabs.Tab): unknown
    /** 'added': says so on the toolbar icon. */ chosen?(info: chrome.contextMenus.OnClickData, tab?: chrome.tabs.Tab): Promise<unknown> }>[]
  /** A button on a popup of one of these kinds. `open` opens what it is about. */
  buttons?: Of<{ kinds: string[]; press(row: NotificationRow, button: number, open: () => Promise<unknown>): Promise<unknown> }>[]
  /** Keeps something in the DevFlow calendar. Also called while it is off, to take out what it put there. `before` brings in what other computers did, and is called before the first change. */
  calendar?: Of<{ name: string; tables: string[]; sync(before: () => Promise<void>): Promise<unknown> }>[]
}
