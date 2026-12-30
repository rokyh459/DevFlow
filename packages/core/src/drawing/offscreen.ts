/** The extension's one offscreen document: it plays sounds and draws diagrams for the service worker, which can do neither. */
export const DRAW = 'devflow:draw'
export type DrawAnswer = { svg: string } | { error: string }

let opening: Promise<void> | null = null
export async function openOffscreen() {
  opening ??= (async () => {
    if (await chrome.offscreen.hasDocument()) return
    // Chrome closes it by itself once it has been silent for half a minute.
    await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: [chrome.offscreen.Reason.AUDIO_PLAYBACK], justification: 'Plays the notification sound you chose, and draws the diagrams your agents write.' })
  })().finally(() => { opening = null })
  await opening
}

/**
 * How a page draws: set by the page (`app/mount.tsx`). This file never imports draw.ts itself: the service worker
 * imports this one, and Excalidraw reads `window` as it loads, which a worker doesn't have. The development build puts
 * dynamically imported code into the worker's one file, where it runs at startup and stops the worker.
 */
let pageDraw: ((text: string, svg?: string) => Promise<string>) | null = null
export const setPageDraw = (draw: typeof pageDraw) => { pageDraw = draw }

/** Diagram text as a drawing (an SVG), or put into `svg`. From a page it is drawn there. */
export async function drawAnywhere(text: string, svg?: string): Promise<string> {
  if (typeof document !== 'undefined' && pageDraw) return pageDraw(text, svg)
  for (let again = false; ; again = true) {
    try {
      await openOffscreen()
      const a = await chrome.runtime.sendMessage({ type: DRAW, text, svg }) as DrawAnswer | undefined
      if (!a) throw new Error('The diagram couldn’t be drawn.')
      if ('error' in a) { again = true; throw new Error(a.error) }
      return a.svg
    } catch (e) { if (again) throw e } // it may have been closing just then
  }
}
