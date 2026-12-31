import type { Picture } from './blocks'

/** Pictures, drawings and diagrams as files Word can show. Needs a page: the browser draws them. */

/** Twice as sharp as on screen, for print. */
const SHARP = 2, MOST = 4000

const loaded = (src: string) => new Promise<HTMLImageElement>((ok, fail) => {
  const img = new Image()
  img.onload = () => ok(img)
  img.onerror = () => fail(new Error('This picture can’t be drawn.'))
  img.src = src
})
/** Drawn on white where it must have a ground (JPEG has no see-through). */
export async function draw(img: CanvasImageSource, width: number, height: number, type: 'image/png' | 'image/jpeg' | 'image/webp'): Promise<Uint8Array> {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width)); canvas.height = Math.max(1, Math.round(height))
  const g = canvas.getContext('2d')
  if (!g) throw new Error('This picture is too big to convert.')
  if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height) }
  g.drawImage(img, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>(ok => canvas.toBlob(ok, type, 0.92))
  if (blob?.type !== type) throw new Error('This picture is too big to convert.')
  return new Uint8Array(await blob.arrayBuffer())
}

async function pictureOf(src: string): Promise<Picture> {
  const blob = await (await fetch(src)).blob(), url = URL.createObjectURL(blob)
  try {
    const img = await loaded(url), width = img.naturalWidth || 300, height = img.naturalHeight || 150
    const as = ({ 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/gif': 'gif' } as const)[blob.type as 'image/png']
    if (as) return { data: new Uint8Array(await blob.arrayBuffer()), ext: as, width, height }
    const by = Math.min(blob.type === 'image/svg+xml' ? SHARP : 1, MOST / Math.max(width, height))
    return { data: await draw(img, width * by, height * by, 'image/png'), ext: 'png', width, height }
  } finally { URL.revokeObjectURL(url) }
}

const LOOKS = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'dominant-baseline', 'paint-order', 'letter-spacing', 'display', 'visibility']
/** A diagram takes its colours from the page's styles: they go into it, as alone it has none. */
async function diagramOf(svg: SVGSVGElement): Promise<Picture> {
  const box = svg.getBoundingClientRect(), view = svg.viewBox.baseVal, width = view?.width || box.width || 600, height = view?.height || box.height || 300
  const copy = svg.cloneNode(true) as SVGSVGElement, from = [svg, ...svg.querySelectorAll('*')], to = [copy, ...copy.querySelectorAll('*')]
  from.forEach((el, i) => { const now = getComputedStyle(el); to[i].setAttribute('style', LOOKS.map(l => `${l}:${now.getPropertyValue(l)}`).join(';')) })
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); copy.setAttribute('width', String(width)); copy.setAttribute('height', String(height))
  const img = await loaded(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`)
  const by = Math.min(SHARP, MOST / Math.max(width, height))
  return { data: await draw(img, width * by, height * by, 'image/png'), ext: 'png', width, height }
}

/** What each picture under `root` looks like. One that can't be read is left out: its description stands in for it. */
export async function picturesIn(root: ParentNode): Promise<Map<Element, Picture>> {
  const found = new Map<Element, Picture>()
  for (const el of root.querySelectorAll<HTMLImageElement | SVGSVGElement>('img, figure.diagram svg')) {
    try { found.set(el, el instanceof SVGSVGElement ? await diagramOf(el) : await pictureOf(el.getAttribute('src') ?? '')) } catch { /* its alt text stays */ }
  }
  return found
}

export type PictureFormat = 'png' | 'jpg' | 'webp'
/** A photo in another format, at its full size. */
export async function convertPicture(bytes: Uint8Array, mime: string, as: PictureFormat): Promise<Uint8Array> {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }))
  try {
    const img = await loaded(url)
    return await draw(img, img.naturalWidth || 1024, img.naturalHeight || 768, as === 'jpg' ? 'image/jpeg' : `image/${as}`)
  } finally { URL.revokeObjectURL(url) }
}
