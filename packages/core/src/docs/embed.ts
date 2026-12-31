/**
 * What a link becomes when it is embedded in a doc: the provider's own player or viewer where it has one (YouTube,
 * Vimeo, Loom, Figma, Google Docs, Sheets, Slides and Maps, CodePen, CodeSandbox), else the page itself. Only https.
 */
export interface Embed { src: string; provider: string; /** Its usual shape, width over height, for its first height. */ ratio: number }

export function embedOf(raw: string): Embed | null {
  let url: URL
  try { url = new URL(raw.trim()) } catch { return null }
  if (url.protocol !== 'https:') return null
  const host = url.hostname.replace(/^www\./, '').replace(/^m\./, '')
  const path = url.pathname
  const id = (re: RegExp) => re.exec(path)?.[1]
  if (host === 'youtube.com' || host === 'youtu.be' || host === 'youtube-nocookie.com') {
    const v = host === 'youtu.be' ? id(/^\/([\w-]{6,})/) : url.searchParams.get('v') ?? id(/^\/(?:embed|shorts|live)\/([\w-]{6,})/)
    if (!v) return null
    const t = url.searchParams.get('t') ?? url.searchParams.get('start')
    return { src: `https://www.youtube-nocookie.com/embed/${v}${t ? `?start=${parseInt(t, 10) || 0}` : ''}`, provider: 'YouTube', ratio: 16 / 9 }
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const v = id(/(?:^|\/)(\d{6,})/)
    return v ? { src: `https://player.vimeo.com/video/${v}`, provider: 'Vimeo', ratio: 16 / 9 } : null
  }
  if (host === 'loom.com') {
    const v = id(/^\/(?:share|embed)\/([\da-f]{20,})/)
    return v ? { src: `https://www.loom.com/embed/${v}`, provider: 'Loom', ratio: 16 / 9 } : null
  }
  if (host === 'figma.com') return { src: `https://www.figma.com/embed?embed_host=devflow&url=${encodeURIComponent(url.href)}`, provider: 'Figma', ratio: 4 / 3 }
  if (host === 'docs.google.com') {
    const m = /^\/(document|spreadsheets|presentation|forms)\/d\/([\w-]+)/.exec(path)
    if (m) return { src: `https://docs.google.com/${m[1]}/d/${m[2]}/${m[1] === 'presentation' ? 'embed' : m[1] === 'forms' ? 'viewform?embedded=true' : 'preview'}`, provider: { document: 'Google Docs', spreadsheets: 'Google Sheets', presentation: 'Google Slides', forms: 'Google Forms' }[m[1]]!, ratio: m[1] === 'presentation' ? 16 / 9 : 4 / 3 }
  }
  if (host === 'drive.google.com') {
    const v = id(/^\/file\/d\/([\w-]+)/) ?? url.searchParams.get('id')
    if (v) return { src: `https://drive.google.com/file/d/${v}/preview`, provider: 'Google Drive', ratio: 16 / 9 }
  }
  if (host === 'google.com' && path.startsWith('/maps')) return { src: `https://maps.google.com/maps?q=${encodeURIComponent(url.searchParams.get('q') ?? decodeURIComponent(path.split('/')[3] ?? ''))}&output=embed`, provider: 'Google Maps', ratio: 4 / 3 }
  if (host === 'codepen.io') {
    const m = /^\/([\w-]+)\/(?:pen|full|details)\/([\w-]+)/.exec(path)
    if (m) return { src: `https://codepen.io/${m[1]}/embed/${m[2]}?default-tab=result`, provider: 'CodePen', ratio: 4 / 3 }
  }
  if (host === 'codesandbox.io') {
    const v = id(/^\/(?:s|p\/sandbox|embed)\/([\w-]+)/)
    if (v) return { src: `https://codesandbox.io/embed/${v}`, provider: 'CodeSandbox', ratio: 4 / 3 }
  }
  return { src: url.href, provider: host, ratio: 4 / 3 }
}

/** How a block's width is kept: a share of the column, 20 to 100. */
export const widthOf = (v: unknown) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 20 && n < 100 ? n : null }
/** An embed's height in pixels, 160 to 1200. */
export const heightOf = (v: unknown) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 160 && n <= 1200 ? n : null }
