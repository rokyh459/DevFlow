import { LOGO_MAX_LENGTH } from '../model/logo'
import { decode } from './thumb'

/** Twice the biggest place it is shown in, for sharp screens. */
const SIDE = 96

/**
 * A picture made small and square. `cover` fills the square and cuts what is over; `contain` keeps all of it, for a logo
 * that is wide or tall.
 */
export async function makeLogo(file: Blob, fit: 'cover' | 'contain' = 'cover'): Promise<string> {
  const picture = await decode(file).catch(() => { throw new Error('That file isn’t a picture DevFlow can read. Try a PNG, JPG, WebP or SVG.') })
  // An SVG may have no size of its own.
  const w = picture.width || SIDE, h = picture.height || SIDE, scale = SIDE / (fit === 'cover' ? Math.min(w, h) : Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIDE
  const at = canvas.getContext('2d')!
  at.imageSmoothingQuality = 'high'
  at.drawImage(picture, (SIDE - w * scale) / 2, (SIDE - h * scale) / 2, w * scale, h * scale)
  if ('close' in picture) picture.close()
  const url = canvas.toDataURL('image/webp', 0.85)
  if (url.length > LOGO_MAX_LENGTH) throw new Error('That picture is too big even made small. Try a simpler one.')
  return url
}
