import { ulid } from 'ulid'
import { addProblem, problemOf, REPORT_KEY, type BugReport } from '@devflow/core/bug/report'
import { openPage } from '@devflow/core/pages'

/*
 * “Report a bug on this page”: a picture of the tab and what it is, for the page where the person reviews it (modules/capture).
 * Recording reloads the tab with two scripts in it (public/record-*.js), on that site only and until it is stopped.
 */
const SCRIPTS = ['devflow-record-page', 'devflow-record-bar']
const load = async () => (await chrome.storage.session.get(REPORT_KEY))[REPORT_KEY] as BugReport | undefined
const save = (r: BugReport) => chrome.storage.session.set({ [REPORT_KEY]: r })
/** One change at a time: problems come faster than they are written. */
let last: Promise<unknown> = Promise.resolve()
const inTurn = <T>(work: () => Promise<T>): Promise<T> => { const next = last.then(work, work); last = next.catch(() => {}); return next }

/** Session storage holds 10 MB, and a picture in the backup 5: a very large window is sent as a JPEG. */
async function picture(windowId?: number): Promise<string | null> {
  const take = (o: chrome.extensionTypes.ImageDetails) => (windowId === undefined ? chrome.tabs.captureVisibleTab(o) : chrome.tabs.captureVisibleTab(windowId, o))
  try { const png = await take({ format: 'png' }); return png.length < 4_000_000 ? png : await take({ format: 'jpeg', quality: 85 }) } catch { return null }
}

/** `tab`: the one that was right-clicked. Chrome gives access to it for that click (activeTab). */
export async function reportBug(tab?: chrome.tabs.Tab, url = tab?.url ?? '') {
  await inTurn(stopScripts)
  const shot = await picture(tab?.windowId)
  const page = tab?.id === undefined ? null : await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => ({ width: innerWidth, height: innerHeight, scale: Math.round(devicePixelRatio * 100) / 100, language: navigator.language }) }).then(r => r[0]?.result ?? null, () => null)
  await inTurn(() => save({ id: ulid(), at: new Date().toISOString(), url, title: tab?.title ?? '', tabId: tab?.id ?? null, windowId: tab?.windowId ?? null, shot, page, agent: navigator.userAgent, problems: null, recording: false }))
  await openPage('bug')
}

const siteOf = (r: Pick<BugReport, 'url'>) => `${new URL(r.url).protocol}//${new URL(r.url).hostname}/*`
/** The site to give back once recording stops, kept on disk: Chrome may close before that. Not set for one that was already allowed. */
const LENT = 'devflow_bug_site'
const lent = async () => (await chrome.storage.local.get(LENT))[LENT] as string | undefined
async function giveBack(site?: string) {
  if (!site) return
  await chrome.permissions.remove({ origins: [site] }).catch(() => {})
  await chrome.storage.local.remove(LENT)
}
const takeOut = async () => { await chrome.scripting?.unregisterContentScripts({ ids: SCRIPTS }).catch(() => {}) }
async function stopScripts() { await takeOut(); await giveBack(await lent()) }

/** From the review page, once the person allowed the site. `had`: it was allowed before that too. */
export const startRecording = (had: boolean) => inTurn(async () => {
  const r = await load()
  if (!r) throw new Error('Right-click the page again: there is nothing to record.')
  const site = siteOf(r), before = await lent()
  if (before && before !== site) await giveBack(before)
  if (!had) await chrome.storage.local.set({ [LENT]: site })
  try {
    const tab = r.tabId === null ? null : await chrome.tabs.get(r.tabId).catch(() => null)
    if (r.tabId === null || !tab) throw new Error('That tab was closed. Open the page again and right-click it.')
    await takeOut()
    await chrome.scripting.registerContentScripts([
      { id: SCRIPTS[0], matches: [site], js: ['record-page.js'], runAt: 'document_start', world: 'MAIN', persistAcrossSessions: false },
      { id: SCRIPTS[1], matches: [site], js: ['record-bar.js'], runAt: 'document_start', persistAcrossSessions: false },
    ])
    await save({ ...r, problems: [], recording: true, at: new Date().toISOString() })
    await chrome.tabs.update(r.tabId, { active: true })
    if (r.windowId !== null) await chrome.windows.update(r.windowId, { focused: true }).catch(() => {})
    await chrome.tabs.reload(r.tabId)
  } catch (e) { await stopScripts(); await save({ ...r, recording: false }); throw e }
})

/** `seen`: stopped from the page itself, so it is the one in front, and its picture is of the bug. */
export const stopRecording = (seen = false) => inTurn(async () => {
  const r = await load()
  if (!r?.recording) return
  const shot = seen ? await picture(r.windowId ?? undefined) : null
  await stopScripts()
  await save({ ...r, recording: false, shot: shot ?? r.shot })
  if (seen) await openPage('bug')
})
/** When the worker starts: Chrome or DevFlow was closed in the middle of a recording. */
export const tidyRecording = () => inTurn(async () => { if (!(await load())?.recording && await lent()) await stopScripts() })

/** What the script in a page may ask, and nothing else: is this tab recorded, here is a problem, stop. */
export async function fromRecordedPage(message: { what?: unknown; problem?: unknown }, sender: chrome.runtime.MessageSender): Promise<{ on: boolean; count: number }> {
  const no = { on: false, count: 0 }, r = await load()
  if (!r?.recording || sender.tab?.id !== r.tabId || sender.frameId !== 0) return no
  if (message.what === 'stop') { await stopRecording(true); return no }
  if (message.what !== 'problem') return { on: true, count: (r.problems ?? []).length }
  const problem = problemOf(message.problem)
  return inTurn(async () => {
    const now = await load()
    if (!now?.recording) return no
    const problems = problem ? addProblem(now.problems ?? [], problem) : now.problems ?? []
    if (problem) await save({ ...now, problems })
    return { on: true, count: problems.length }
  })
}
/** The recorded tab was closed: what was collected can still be reviewed. */
export const recordedTabClosed = async (tabId: number) => { const r = await load(); if (r?.recording && r.tabId === tabId) await stopRecording() }
