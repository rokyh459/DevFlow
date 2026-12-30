import { create } from 'zustand'
import type { Picked } from '@devflow/core/inspect/picked'
import { useUi } from '@devflow/kit/data/state'
import { inPage } from './inPage'
import { shareWay } from './measure'
import { showPlace } from './page'
import { framePicked, pickOne, readPicked, stopPicking } from './picking'
import { pageOf } from './results'
import { useWatch } from './watch'

/** What was picked in the page of the panel's tab. `shot`: a picture of it, as a data URL, or null when Chrome allowed none. */
interface Pick { page: string; picking: boolean; picked: Picked | null; shot: string | null }
const NOTHING: Pick = { page: '', picking: false, picked: null, shot: null }
export const usePick = create<Pick>(() => NOTHING)
const set = usePick.setState

const AROUND = 24, WIDEST = 1600
/** The tab as it is now, cut to the element with a little around it, and a line at its edge. */
async function picture(tabId: number): Promise<string | null> {
  const tab = await chrome.tabs.get(tabId), at = tab.active ? await inPage(tabId, framePicked) : null
  if (!at || !at.width || !at.height) return null
  const whole = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' }), image = await createImageBitmap(await (await fetch(whole)).blob())
  const scale = image.width / at.view, x = Math.max(0, (at.x - AROUND) * scale), y = Math.max(0, (at.y - AROUND) * scale)
  const w = Math.min(image.width, (at.x + at.width + AROUND) * scale) - x, h = Math.min(image.height, (at.y + at.height + AROUND) * scale) - y
  if (w < 1 || h < 1) return null
  const small = Math.min(1, WIDEST / Math.max(w, h)), canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!
  canvas.width = Math.round(w * small); canvas.height = Math.round(h * small)
  pen.drawImage(image, x, y, w, h, 0, 0, canvas.width, canvas.height)
  pen.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--red'); pen.lineWidth = 2 * scale * small
  pen.strokeRect((at.x * scale - x) * small, (at.y * scale - y) * small, at.width * scale * small, at.height * scale * small)
  return canvas.toDataURL('image/png')
}

/** `up`: what the picked one is in. */
async function read(tabId: number, up: boolean): Promise<boolean> {
  const picked = await inPage(tabId, readPicked, up)
  if (!picked) return false
  // Chrome allows it on a tab where DevFlow was opened from its icon or menu, until another site is opened there.
  const shot = await picture(tabId).catch(e => { console.warn('[DevFlow] inspect:', (e as Error).message); return null })
  set({ picked, shot, page: pageOf(useWatch.getState().url) })
  return true
}
const failed = (text: string) => useUi.getState().toast({ text, tone: 'error' })

export async function pick() {
  const { tabId } = useWatch.getState()
  if (tabId === null) return
  set({ picking: true })
  try {
    await inPage(tabId, shareWay)
    // The page can be clicked at once, without a first click to get there.
    const tab = await chrome.tabs.update(tabId, { active: true }).catch(() => null)
    if (tab) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {})
    if (await inPage(tabId, pickOne) && !await read(tabId, false)) failed('It isn’t on the page any more')
  } catch (e) { failed(`Nothing could be picked. ${(e as Error).message}`) } finally { set({ picking: false }) }
}
export const cancel = async () => { const { tabId } = useWatch.getState(); if (tabId !== null) await inPage(tabId, stopPicking).catch(() => {}); set({ picking: false }) }
export async function pickParent() {
  const { tabId } = useWatch.getState()
  if (tabId !== null && !await read(tabId, true).catch(() => false)) useUi.getState().toast({ text: 'There is nothing above it' })
}
export async function showPicked() {
  const { tabId } = useWatch.getState(), { picked } = usePick.getState()
  if (tabId !== null && picked && !await inPage(tabId, showPlace, picked.at).catch(() => false)) useUi.getState().toast({ text: 'It isn’t on the page now' })
}
