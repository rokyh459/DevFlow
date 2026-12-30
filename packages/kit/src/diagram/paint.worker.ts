import outfit from '@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2?url'
import plex from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2?url'
import { arrange } from '@devflow/core/diagram/layout'
import type { Model } from '@devflow/core/diagram/model'
import { paint, type Scene } from './paint'
import { forgetText } from './paintCard'

/** Lays the diagram out and paints pieces of it, away from the page's thread, so neither ever holds up a frame. */
export type Ask =
  | { type: 'scene'; scene: Scene }
  | { type: 'piece'; id: number; x: number; y: number; s: number; w: number; h: number; detail?: number }
  | { type: 'png'; id: number; x: number; y: number; s: number; w: number; h: number }
  | { type: 'arrange'; id: number; model: Model }

let scene: Scene | null = null
// A worker has no stylesheet, so the two fonts are loaded by hand. Without them the system's own are used.
const fonts = Promise.all([['Outfit Variable', outfit, '100 900'], ['IBM Plex Mono', plex, '400']].map(async ([family, url, weight]) => {
  const face = new FontFace(family, `url(${new URL(url, self.location.origin)})`, { weight })
  ;(self as unknown as { fonts: FontFaceSet }).fonts.add(await face.load())
})).catch(() => {})
// Painted by the processor on this thread: on the graphics card it would share the page's.
const canvas = new OffscreenCanvas(1, 1), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!
const post = self.postMessage.bind(self) as (message: unknown, transfer?: Transferable[]) => void

self.onmessage = async ({ data: ask }: MessageEvent<Ask>) => {
  if (ask.type === 'scene') { if (scene?.model !== ask.scene.model) forgetText(); scene = ask.scene; return }
  try {
    if (ask.type === 'arrange') return post({ id: ask.id, places: await arrange(ask.model) })
    await fonts
    if (!scene) return post({ id: ask.id })
    if (ask.type === 'png') {
      const all = new OffscreenCanvas(ask.w, ask.h)
      paint(all.getContext('2d', { alpha: false })!, scene, ask.x, ask.y, ask.s, ask.w, ask.h)
      return post({ id: ask.id, blob: await all.convertToBlob({ type: 'image/png' }) })
    }
    if (canvas.width !== ask.w) canvas.width = ask.w
    if (canvas.height !== ask.h) canvas.height = ask.h
    paint(ctx, scene, ask.x, ask.y, ask.s, ask.w, ask.h, ask.detail)
    const image = await createImageBitmap(canvas)
    post({ id: ask.id, image }, [image])
  } catch (e) { post({ id: ask.id, error: (e as Error).message }) }
}
