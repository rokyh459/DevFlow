/**
 * Small copies of pictures, for lists. Made on this computer from the file itself, a few at a time, and kept in the
 * browser's memory only (chrome.storage.session), so a list shows them at once after a reload and nothing is left on disk.
 */

/** Twice the biggest place they are shown in, for sharp screens. */
const SIDE = 96
/** Bigger files keep their icon: a whole file has to be read to make its small copy. */
export const MAX_PICTURE = 25 * 1024 * 1024
const AT_ONCE = 4
const PREFIX = 'devflow_thumb:'

/** What Chrome can draw. Not Photoshop, TIFF, HEIC or camera files. */
export const isPicture = (name: string, mime?: string | null) => /\.(png|jpe?g|jfif|gif|webp|avif|bmp|ico|svg)$/i.test(name) || /^image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml|x-icon|vnd\.microsoft\.icon)\b/.test(mime ?? '')
/** Only an SVG has to be named: the others are known by their first bytes, whatever they are called. */
export const pictureType = (name: string, mime?: string | null) => (/svg/.test(mime ?? '') || /\.svg$/i.test(name) ? 'image/svg+xml' : /^image\//.test(mime ?? '') ? mime! : '')

/** null: read before, and it holds no picture. undefined: not read yet. */
const known = new Map<string, string | null>()
export const knownThumb = (id: string) => known.get(id)
const store = () => (typeof chrome === 'undefined' ? undefined : chrome.storage?.session)

/** What this browser session already made. */
export async function keptThumb(id: string): Promise<string | null | undefined> {
  if (known.has(id)) return known.get(id)
  const kept = (await store()?.get(PREFIX + id).catch(() => undefined))?.[PREFIX + id] as string | undefined
  if (kept !== undefined) known.set(id, kept || null)
  return known.get(id)
}

let running = 0
const waiting: (() => void)[] = []
const making = new Map<string, Promise<string | null>>()
/** Reads the picture and makes its small copy. `wanted` is asked again when its turn comes: it may have scrolled away by then. */
export function makeThumb(id: string, read: () => Promise<Blob>, wanted: () => boolean): Promise<string | null | undefined> {
  const busy = making.get(id)
  if (busy) return busy
  return (async () => {
    if (running >= AT_ONCE) await new Promise<void>(go => waiting.push(go)); else running++
    try {
      if (known.has(id)) return known.get(id)
      if (!wanted()) return undefined
      const work = making.get(id) ?? read().then(shrink)
      making.set(id, work)
      const small = await work
      known.set(id, small)
      await keep(id, small)
      return small
    } finally {
      making.delete(id)
      const next = waiting.shift()
      if (next) next(); else running--
    }
  })()
}

async function keep(id: string, small: string | null) {
  const area = store(), item = { [PREFIX + id]: small ?? '' }
  await area?.set(item).catch(async () => {
    // Full: the old ones go, and are made again when they are seen.
    await area.remove(Object.keys(await area.get(null)).filter(k => k.startsWith(PREFIX))).then(() => area.set(item)).catch(() => {})
  })
}

/** null when it isn't a picture after all: damaged, or encrypted by what saved it. */
async function shrink(blob: Blob): Promise<string | null> {
  const picture = await decode(blob).catch(() => null)
  if (!picture) return null
  // An SVG without a size of its own.
  const w = picture.width || SIDE, h = picture.height || SIDE, scale = Math.min(1, SIDE / Math.min(w, h))
  // It fills a square: what a very long picture has beyond three squares is never seen.
  const canvas = document.createElement('canvas')
  canvas.width = Math.min(SIDE * 3, Math.max(1, Math.round(w * scale)))
  canvas.height = Math.min(SIDE * 3, Math.max(1, Math.round(h * scale)))
  const at = canvas.getContext('2d')!
  at.imageSmoothingQuality = 'high'
  const dw = w * scale, dh = h * scale
  at.drawImage(picture, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh)
  if ('close' in picture) picture.close()
  return canvas.toDataURL('image/webp', 0.8)
}
export async function decode(blob: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (!/svg|icon/.test(blob.type)) return createImageBitmap(blob)
  // Drawn as a picture, an SVG can't run its scripts or load anything.
  const url = URL.createObjectURL(blob), img = new Image()
  try { img.src = url; await img.decode(); return img } finally { URL.revokeObjectURL(url) }
}
