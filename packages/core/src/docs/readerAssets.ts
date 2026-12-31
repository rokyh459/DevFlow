import layout from './reader/layout.css?raw'
import prose from './reader/prose.css?raw'
import blocks from './reader/blocks.css?raw'
import { bytesToBase64 } from '../b64'
import { followToc } from './followToc'
import { enhanceReader } from './readerScript'

/** The reader's styles, one after another: they are put in pages as text. */
export const readerCss = layout + prose + blocks

const FACES = [['Outfit Variable', '100 900', 'outfit-latin-wght-normal'], ['IBM Plex Mono', '400', 'ibm-plex-mono-latin-400-normal'], ['IBM Plex Mono', '500', 'ibm-plex-mono-latin-500-normal']]
let faces: Promise<string> | null = null
/**
 * DevFlow's fonts, inlined, for pages that stand alone. Read from the app's own files (public/fonts) when one is made:
 * in the code, the background would load them each time it wakes. Without them the page falls back to the system's.
 */
export const fontFaces = () => (faces ??= Promise.all(FACES.map(async ([family, weight, file]) => {
  const r = await fetch(`/fonts/${file}.woff2`)
  if (!r.ok) throw new Error(String(r.status))
  return `@font-face{font-family:'${family}';font-style:normal;font-display:swap;font-weight:${weight};src:url(data:font/woff2;base64,${bytesToBase64(new Uint8Array(await r.arrayBuffer()))}) format('woff2')}`
})).then(all => all.join('\n'), () => { faces = null; return '' }))

/** The reader's script as a tag: tabs, copy buttons, "On this page". Runs once the page has loaded. */
export const readerScriptTag = () =>
  `<script>(function(){var follow=${followToc.toString()};var enhance=${enhanceReader.toString()};var run=function(r){enhance(r,follow)};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',function(){run(document)});else run(document)})()</script>`

/** Everything an exported doc needs in its head. */
export const readerHead = async () => `<style>${await fontFaces()}\n${readerCss}</style>\n${readerScriptTag()}`
