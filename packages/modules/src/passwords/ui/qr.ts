import jsQR from 'jsqr'

const MOST = 2000
/** The text in a picture of a QR code, or null. Read here: the picture goes nowhere. */
export async function readQr(file: Blob): Promise<string | null> {
  const picture = await createImageBitmap(file).catch(() => null)
  if (!picture) return null
  const by = Math.min(1, MOST / Math.max(picture.width, picture.height)), w = Math.round(picture.width * by), h = Math.round(picture.height * by)
  const ctx = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(picture, 0, 0, w, h)
  return jsQR(ctx.getImageData(0, 0, w, h).data, w, h)?.data ?? null
}
