import { forgetPhotosAdd, GoogleError } from '../auth'
import { call, q, type Watch } from './call'

/* ── Photos: only what the person picks, through Google's own picker, and adding new ones ── */

const PICK = 'https://photospicker.googleapis.com/v1'
export interface PickedItem { id: string; type: 'PHOTO' | 'VIDEO' | string; mediaFile: { baseUrl: string; mimeType: string; filename: string } }
export const pickerStart = (most?: number) => call<{ id: string; pickerUri: string; pollingConfig?: { pollInterval?: string; timeoutIn?: string } }>('photos', `${PICK}/sessions`, { method: 'POST', json: most ? { pickingConfig: { maxItemCount: String(most) } } : {} })
export const pickerState = (id: string) => call<{ mediaItemsSet?: boolean; pollingConfig?: { pollInterval?: string; timeoutIn?: string } }>('photos', `${PICK}/sessions/${id}`)
export async function pickerItems(id: string): Promise<PickedItem[]> {
  const out: PickedItem[] = []
  let page: string | undefined
  do {
    const r = await call<{ mediaItems?: PickedItem[]; nextPageToken?: string }>('photos', `${PICK}/mediaItems?${q({ sessionId: id, pageSize: 100, pageToken: page })}`)
    out.push(...(r.mediaItems ?? []))
    page = r.nextPageToken
  } while (page)
  return out
}
export const pickerEnd = (id: string) => call('photos', `${PICK}/sessions/${id}`, { method: 'DELETE' }).catch(() => {})
/** The picked file itself: full size for a photo, the video file for a video. */
export const pickedBytes = async (item: PickedItem) =>
  new Uint8Array(await (await call<Response>('photos', `${item.mediaFile.baseUrl}=${item.type === 'VIDEO' ? 'dv' : 'd'}`, { raw: true })).arrayBuffer())

/** A picked photo as a JPEG or PNG that fits a screen, whatever the camera made (HEIC, 20 MB …). A GIF keeps moving. */
export async function pickedPicture(item: PickedItem): Promise<{ bytes: Uint8Array; mime: string }> {
  if (item.mediaFile.mimeType === 'image/gif') return { bytes: await pickedBytes(item), mime: 'image/gif' }
  const r = await call<Response>('photos', `${item.mediaFile.baseUrl}=w2560-h2560`, { raw: true })
  return { bytes: new Uint8Array(await r.arrayBuffer()), mime: r.headers.get('content-type')?.split(';')[0] || 'image/jpeg' }
}

const LIBRARY = 'https://photoslibrary.googleapis.com/v1'
/** The upload address answers 401 whatever is wrong. The one that makes items says why, so ask that with nothing to make. */
async function whyNoPhotos(refused: GoogleError): Promise<GoogleError> {
  const e = await call('photos', `${LIBRARY}/mediaItems:batchCreate`, { method: 'POST', json: { newMediaItems: [] } }).then(() => null, (e: GoogleError) => e)
  if (e?.status === 403 && /has not been used|disabled/i.test(e.message)) {
    return new GoogleError('The Photos Library API is off in DevFlow’s Google Cloud project. Turn it on there, wait a few minutes and try again.', 'setup', 403)
  }
  if (e?.code === 'reconnect' || e?.status === 401) {
    await forgetPhotosAdd() // so the next try asks Google again
    return new GoogleError('Google Photos access is missing. Try again and allow it.', 'reconnect', e.status)
  }
  return e?.status === 403 ? e : refused
}
/** Add one photo or video to the person's Google Photos: the bytes first, then the item made from them. */
export async function photosAdd(file: { name: string; mime: string; bytes: Uint8Array }, watch?: Watch) {
  const sent = await call<Response>('photos', `${LIBRARY}/uploads`, {
    method: 'POST', raw: true, body: file.bytes as BodyInit, watch,
    headers: { 'Content-Type': 'application/octet-stream', 'X-Goog-Upload-Content-Type': file.mime, 'X-Goog-Upload-Protocol': 'raw' },
  }).catch(async (e: GoogleError) => { throw e.status === 401 || e.status === 403 ? await whyNoPhotos(e) : e })
  const uploadToken = await sent.text()
  const r = await call<{ newMediaItemResults?: { status?: { code?: number; message?: string }; mediaItem?: { id: string; productUrl?: string } }[] }>('photos', `${LIBRARY}/mediaItems:batchCreate`, {
    method: 'POST', json: { newMediaItems: [{ simpleMediaItem: { fileName: file.name, uploadToken } }] },
  })
  // The answer is fine as a whole even when the photo was refused.
  const one = r.newMediaItemResults?.[0]
  if (!one?.mediaItem) throw new GoogleError(`Google Photos didn’t take it: ${one?.status?.message ?? 'no reason given'}`)
  return one.mediaItem
}
/** A photo or video DevFlow added, read back. Google gives it an address that works for an hour. */
export async function photosGet(id: string) {
  const item = await call<{ baseUrl: string; mimeType: string }>('photos', `${LIBRARY}/mediaItems/${encodeURIComponent(id)}`)
  const res = await fetch(`${item.baseUrl}=${item.mimeType.startsWith('video/') ? 'dv' : 'd'}`)
  if (!res.ok) throw new GoogleError(`Google Photos didn’t send it (${res.status}).`, 'api', res.status)
  return new Uint8Array(await res.arrayBuffer())
}
