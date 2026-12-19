import readerCss from './reader.css?raw'
import outfit from '@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2?inline'
import plexMono from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2?inline'
import plexMono500 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2?inline'
import { followToc } from './followToc'
import { enhanceReader } from './readerScript'

export { readerCss }

/** DevFlow's fonts, inlined, for pages that stand alone. */
export const fontFaces = `@font-face{font-family:'Outfit Variable';font-style:normal;font-display:swap;font-weight:100 900;src:url(${outfit}) format('woff2')}
@font-face{font-family:'IBM Plex Mono';font-style:normal;font-display:swap;font-weight:400;src:url(${plexMono}) format('woff2')}
@font-face{font-family:'IBM Plex Mono';font-style:normal;font-display:swap;font-weight:500;src:url(${plexMono500}) format('woff2')}`

/** The reader's script as a tag: tabs, copy buttons, "On this page". Runs once the page has loaded. */
export const readerScriptTag = () =>
  `<script>(function(){var follow=${followToc.toString()};var enhance=${enhanceReader.toString()};var run=function(r){enhance(r,follow)};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',function(){run(document)});else run(document)})()</script>`

/** Everything an exported doc needs in its head. */
export const readerHead = () => `<style>${fontFaces}\n${readerCss}</style>\n${readerScriptTag()}`
