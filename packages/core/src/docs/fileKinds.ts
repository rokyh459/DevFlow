import type JSZip from 'jszip'

/*
 * What a file is when its name or its given type doesn't tell, and what is in the kinds that have no viewer of their
 * own. All of it is read on this device.
 */

const TYPES: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml',
  heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff', psd: 'image/vnd.adobe.photoshop',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', avi: 'video/x-msvideo', ogv: 'video/ogg',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xlsm: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', zip: 'application/zip', jar: 'application/zip', apk: 'application/zip', epub: 'application/zip', gz: 'application/gzip',
}
/** Names that are text whatever a server calls them: `.ts` is also a kind of video. */
const TEXT = /\.(md|markdown|txt|csv|tsv|jsonl?|ya?ml|log|toml|ini|m?js|cjs|m?ts|cts|tsx|jsx|py|rs|go|sh|css|sql|xml|html?|env|conf)$/i
export const isTextName = (name: string) => TEXT.test(name)

const latin = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to))
/** By its first bytes. */
export function sniffType(b: Uint8Array): string | null {
  const s = latin(b, 0, 16)
  if (b[0] === 0x89 && s.startsWith('PNG', 1)) return 'image/png'
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (s.startsWith('GIF8')) return 'image/gif'
  if (s.startsWith('RIFF')) return s.startsWith('WEBP', 8) ? 'image/webp' : s.startsWith('WAVE', 8) ? 'audio/wav' : null
  if (latin(b, 0, Math.min(b.length, 1024)).includes('%PDF-')) return 'application/pdf'
  if (s.startsWith('PK\x03\x04') || s.startsWith('PK\x05\x06')) return 'application/zip'
  if (s.startsWith('ftyp', 4)) return /^(hei|mif)/.test(s.slice(8)) ? 'image/heic' : s.startsWith('avif', 8) ? 'image/avif' : s.startsWith('M4A', 8) ? 'audio/mp4' : 'video/mp4'
  if (s.startsWith('\x1a\x45\xdf\xa3')) return 'video/webm'
  if (s.startsWith('OggS')) return 'audio/ogg'
  if (s.startsWith('ID3')) return 'audio/mpeg'
  if (s.startsWith('fLaC')) return 'audio/flac'
  if (s.startsWith('\x1f\x8b')) return 'application/gzip'
  if (s.startsWith('wOFF')) return 'font/woff'
  if (s.startsWith('wOF2')) return 'font/woff2'
  if (s.startsWith('\xd0\xcf\x11\xe0')) return 'application/x-ole-storage' // Word, Excel and PowerPoint before 2007, and newer ones with a password
  return null
}

/** The type to show it as: what was said, unless that says nothing, then its name, then its first bytes. */
export function typeOfFile(name: string, said: string | null | undefined, first: Uint8Array): string {
  const mime = (said ?? '').split(';')[0].trim().toLowerCase()
  if (isTextName(name) && /^(video|application\/octet-stream)/.test(mime)) return 'text/plain'
  // A picture, a sound, a video or a PDF is known by its beginning for sure, whatever it was marked as.
  const real = isTextName(name) ? null : sniffType(first)
  if (real && /^(image|audio|video)\/|pdf/.test(real) && !(mime && mime.split('/')[0] === real.split('/')[0])) return real
  if (mime && !/octet-stream|^binary|force-download/.test(mime)) return mime
  return TYPES[/\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? ''] ?? (isTextName(name) ? 'text/plain' : real ?? '')
}

/** Words, not a program's own data: no zero bytes, and it reads as UTF-8. The end may be cut through a letter. */
export function looksLikeText(b: Uint8Array) {
  const part = b.subarray(0, 8192)
  if (!part.length || part.includes(0)) return false
  try { new TextDecoder('utf-8', { fatal: true }).decode(part, { stream: true }) } catch { return false }
  return part.filter(c => c < 32 && c !== 9 && c !== 10 && c !== 13 && c !== 27 && c !== 12).length <= part.length / 100
}

/** Every byte as likely as any other and no known beginning: encrypted, as good as always. */
export function looksEncrypted(b: Uint8Array) {
  if (b.length < 256 || sniffType(b)) return false
  const part = b.subarray(0, 65_536), count = new Array<number>(256).fill(0)
  for (const c of part) count[c]++
  // How far from even the bytes are (chi squared): about 255 for random ones, thousands for anything compressed or written.
  const even = part.length / 256
  return count.reduce((n, c) => n + (c - even) ** 2 / even, 0) < 400
}

/** "00000000  25 50 44 46 …  %PDF", sixteen bytes a line. */
export function hexOf(b: Uint8Array, most = 4096) {
  const lines: string[] = []
  for (let at = 0; at < Math.min(b.length, most); at += 16) {
    const row = [...b.subarray(at, Math.min(at + 16, most))]
    lines.push(`${at.toString(16).padStart(8, '0')}  ${row.map(c => c.toString(16).padStart(2, '0')).join(' ').padEnd(47)}  ${row.map(c => (c > 31 && c < 127 ? String.fromCharCode(c) : '·')).join('')}`)
  }
  return lines.join('\n')
}

const open = async (bytes: Uint8Array): Promise<JSZip> => (await import('jszip')).default.loadAsync(bytes)
export interface ZipFile { path: string; size: number | null; at: string }
export async function zipFiles(bytes: Uint8Array): Promise<ZipFile[]> {
  return Object.values((await open(bytes)).files).filter(f => !f.dir).map(f => ({ path: f.name, size: (f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? null, at: f.date?.toISOString() ?? '' }))
}

/** The words on each slide, a line for each paragraph. */
export async function readSlides(bytes: Uint8Array): Promise<string[][]> {
  const zip = await open(bytes), xml = async (path: string) => { const f = zip.file(path); return f && new DOMParser().parseFromString(await f.async('string'), 'application/xml') }
  const all = (from: Document | Element, tag: string) => [...from.getElementsByTagNameNS('*', tag)]
  const book = await xml('ppt/presentation.xml'), rels = await xml('ppt/_rels/presentation.xml.rels')
  if (!book || !rels) throw new Error('Not a presentation')
  const paths = new Map(all(rels, 'Relationship').map(r => [r.getAttribute('Id'), (r.getAttribute('Target') ?? '').replace(/^\/ppt\//, '')]))
  const slides: string[][] = []
  for (const s of all(book, 'sldId')) {
    const doc = await xml(`ppt/${paths.get([...s.attributes].find(a => a.localName === 'id' && a.prefix)?.value ?? null) ?? ''}`)
    if (doc) slides.push(all(doc, 'p').map(p => all(p, 't').map(t => t.textContent ?? '').join('').trim()).filter(Boolean))
  }
  return slides
}

/** What a .gz holds. Stops at `most` bytes, so a small file can't fill the memory. */
export async function gunzip(bytes: Uint8Array, most = 5_000_000): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(), parts: Uint8Array[] = []
  let size = 0
  while (size < most) { const { done, value } = await reader.read(); if (done) break; parts.push(value); size += value.length }
  void reader.cancel().catch(() => {})
  const out = new Uint8Array(size)
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out.subarray(0, most)
}
