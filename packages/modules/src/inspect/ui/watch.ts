import { create } from 'zustand'
import type { DbError } from '@devflow/core/databases/client'
import { addCalls, callOf, type Call } from '@devflow/core/inspect/calls'
import { addBroke, brokeOf, type Broke } from '@devflow/core/inspect/problems'
import { asksOpen, scriptIds } from '@devflow/core/inspect/scripts'
import { lighthouse } from '@devflow/core/inspect/lighthouse/client'
import { hostOf } from './address'
import { forgetPages } from './lighthouse/pagesRun'
import { forgetRuns } from './lighthouse/runs'
import { forgetResults } from './results'

/*
 * What the panel knows of its tab. It lives as long as the panel, so another page of DevFlow can be opened in it and left
 * again. The scripts are only in pages of a site the person allowed, and are taken out when the panel closes.
 */

/** `hidden`: Chrome only tells the address of a site that is allowed, or that the panel was just opened on. */
type Place = 'looking' | 'gone' | 'hidden' | 'other' | 'ask' | 'on'
export interface Counting { from: number; to: number | null }
interface Watched { tabId: number | null; place: Place; url: string; title: string; calls: Call[]; broke: Broke[]; counting: Counting | null }
const NOTHING: Watched = { tabId: null, place: 'looking', url: '', title: '', calls: [], broke: [], counting: null }
export const useWatch = create<Watched>(() => NOTHING)
const set = useWatch.setState, now = useWatch.getState

export { hostOf }
export const siteOf = (url: string) => { const u = new URL(url); return `${u.protocol}//${u.hostname}/*` }

/** The site whose pages get the scripts as they load, and the page they were last in. */
let site = '', doc = ''

async function takeOut(tabId: number) {
  site = ''
  const ids = scriptIds(tabId), there = await chrome.scripting.getRegisteredContentScripts({ ids })
  if (there.length) await chrome.scripting.unregisterContentScripts({ ids: there.map(s => s.id) })
}
async function putIn(tabId: number, to: string) {
  if (site !== to) {
    await takeOut(tabId)
    site = to
    const [page, relay] = scriptIds(tabId)
    await chrome.scripting.registerContentScripts([
      { id: page, matches: [to], js: ['record-page.js'], runAt: 'document_start', world: 'MAIN', persistAcrossSessions: false },
      { id: relay, matches: [to], js: ['inspect-relay.js'], runAt: 'document_start', persistAcrossSessions: false },
    ])
  }
  // The page that is open already. Each does nothing where it is already in.
  await chrome.scripting.executeScript({ target: { tabId }, files: ['record-page.js'], world: 'MAIN', injectImmediately: true })
  await chrome.scripting.executeScript({ target: { tabId }, files: ['inspect-relay.js'], injectImmediately: true })
}

let turn: Promise<unknown> = Promise.resolve()
/** Where the tab is now, one look at a time: a page that loads is told of several times. */
export const look = () => (turn = turn.then(async () => {
  const { tabId } = now()
  if (tabId === null) return
  const tab = await chrome.tabs.get(tabId).catch(() => null)
  if (!tab) { site = ''; return set({ place: 'gone' }) }
  const url = tab.url ?? '', title = tab.title ?? ''
  if (!url) return set({ place: 'hidden', url, title, calls: [], broke: [] })
  if (!/^https?:/.test(url)) return set({ place: 'other', url, title, calls: [], broke: [] })
  if (!await chrome.permissions.contains({ origins: [siteOf(url)] })) return set({ place: 'ask', url, title, calls: [], broke: [] })
  set({ place: 'on', url, title })
  // A page on its way out can't take them; the next one is looked at too.
  await putIn(tabId, siteOf(url)).catch(e => console.warn('[DevFlow] inspect:', (e as Error).message))
}).catch(e => console.warn('[DevFlow] inspect:', (e as Error).message)))

/** From the script in the page: `true` as long as this panel wants to hear from it. */
function hear(message: { type?: unknown; what?: unknown; doc?: unknown; calls?: unknown; problems?: unknown }, sender: chrome.runtime.MessageSender, reply: (answer: unknown) => void) {
  const { tabId, counting, calls, broke } = now()
  if (tabId === null || sender.id !== chrome.runtime.id) return
  if (!sender.tab && asksOpen(message, tabId)) return reply(true)
  if (message?.type !== 'devflow:inspect' || sender.tab?.id !== tabId || sender.frameId !== 0) return
  reply(true)
  if (message.what === 'hello' && typeof message.doc === 'string' && message.doc !== doc) {
    doc = message.doc
    // Another page starts at nothing, unless one action is being counted: it may lead to one.
    if (!counting || counting.to !== null) set({ calls: [], broke: [], counting: null })
  }
  if (message.what !== 'calls') return
  if (Array.isArray(message.calls) && message.calls.length) set({ calls: addCalls(calls, message.calls.map(callOf).filter(c => c !== null)) })
  if (Array.isArray(message.problems) && message.problems.length) set({ broke: addBroke(broke, message.problems.map(brokeOf).filter(b => b !== null)) })
}

/** The panel for this tab. Once: it stays that tab's. */
export function watch(tabId: number) {
  if (now().tabId === tabId) return
  const first = now().tabId === null, was = now().tabId
  if (was !== null) void takeOut(was).catch(() => {})
  doc = ''
  set({ ...NOTHING, tabId })
  if (first) {
    chrome.runtime.onMessage.addListener(hear)
    chrome.tabs.onUpdated.addListener((id, change) => { if (id === now().tabId && (change.status || change.url || change.title)) void look() })
    chrome.tabs.onRemoved.addListener(id => { if (id === now().tabId) void look() })
    chrome.permissions.onAdded.addListener(() => void look())
    chrome.permissions.onRemoved.addListener(() => void look())
    addEventListener('pagehide', () => { const { tabId } = now(); if (tabId !== null) void chrome.scripting.unregisterContentScripts({ ids: scriptIds(tabId) }).catch(() => {}) })
  }
  void look()
}

/** Chrome asks, and only soon after the click. */
export const allowSite = () => chrome.permissions.request({ origins: [siteOf(now().url)] })
export async function forgetSite() {
  const { tabId, url } = now()
  if (tabId === null || !url) return
  await takeOut(tabId)
  await forgetResults(hostOf(url))
  await forgetRuns(hostOf(url))
  await forgetPages(hostOf(url))
  // Without the helper, or with one from before Lighthouse, it keeps nothing.
  await lighthouse.forget(hostOf(url)).catch((e: DbError) => { if (e.code === 'failed') throw e })
  await chrome.permissions.remove({ origins: [siteOf(url)] })
}
export const reload = () => { const { tabId } = now(); if (tabId !== null) void chrome.tabs.reload(tabId) }
export const clear = () => set({ calls: [], counting: null })
export const clearErrors = () => set({ broke: [] })
export const startCount = () => set({ counting: { from: Date.now(), to: null } })
export const stopCount = () => set(s => ({ counting: s.counting && { ...s.counting, to: Date.now() } }))
export const endCount = () => set({ counting: null })
export const inCount = (calls: Call[], c: Counting | null) => (c ? calls.filter(x => x.at >= c.from && (c.to === null || x.at <= c.to)) : calls)
