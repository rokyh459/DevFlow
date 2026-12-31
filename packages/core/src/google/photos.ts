import { pickedBytes, pickedPicture, pickerEnd, pickerItems, pickerStart, pickerState } from './api'
import { GoogleError } from './auth'

/*
 * Photos and videos from Google Photos, through Google's own picker: DevFlow opens it in a tab, the person
 * picks, and only what they picked comes back. (Apps can't browse a Photos library any more.)
 */

const seconds = (d?: string, fallback = 3) => (d ? parseFloat(d) || fallback : fallback)

/** `forDoc`: one only, and a photo in a size and kind a doc can show. */
export async function pickFromPhotos(opts: { forDoc?: boolean; signal?: AbortSignal; onWaiting?: () => void; onProgress?: (done: number, total: number) => void } = {}): Promise<File[]> {
  const session = await pickerStart(opts.forDoc ? 1 : undefined)
  const tab = typeof chrome !== 'undefined' && chrome.tabs
    ? await chrome.tabs.create({ url: `${session.pickerUri}/autoclose` })
    : (window.open(`${session.pickerUri}/autoclose`, '_blank'), null)
  opts.onWaiting?.()
  try {
    const every = seconds(session.pollingConfig?.pollInterval) * 1000
    const until = Date.now() + seconds(session.pollingConfig?.timeoutIn, 1800) * 1000
    for (;;) {
      if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
      if (Date.now() > until) throw new GoogleError('Nothing was picked in Google Photos in time.', 'cancelled')
      const state = await pickerState(session.id)
      if (state.mediaItemsSet) break
      // The person closed the picker tab without picking.
      if (tab?.id !== undefined && !(await chrome.tabs.get(tab.id).catch(() => null))) {
        const again = await pickerState(session.id)
        if (again.mediaItemsSet) break
        throw new GoogleError('Nothing was picked in Google Photos.', 'cancelled')
      }
      await new Promise(r => setTimeout(r, every))
    }
    const items = await pickerItems(session.id)
    const files: File[] = []
    for (const [i, item] of items.entries()) {
      if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
      opts.onProgress?.(i, items.length)
      if (opts.forDoc && item.type !== 'VIDEO') {
        const { bytes, mime } = await pickedPicture(item)
        const name = (item.mediaFile.filename || `photo-${i + 1}`).replace(/\.[^.]+$/, '')
        files.push(new File([bytes as BlobPart], `${name}.${mime.split('/')[1].replace('jpeg', 'jpg')}`, { type: mime }))
        continue
      }
      const bytes = await pickedBytes(item)
      files.push(new File([bytes as BlobPart], item.mediaFile.filename || `photo-${i + 1}`, { type: item.mediaFile.mimeType }))
    }
    opts.onProgress?.(items.length, items.length)
    return files
  } finally {
    void pickerEnd(session.id)
    if (tab?.id !== undefined) chrome.tabs.remove(tab.id).catch(() => {})
  }
}
