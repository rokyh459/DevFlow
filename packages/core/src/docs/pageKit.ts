import kitCss from './pageKit.css?raw'
import { fontFaces, readerCss, readerScriptTag } from './readerAssets'

/** A web-page doc opts in to DevFlow's look with this tag in its head. */
export const KIT_TAG = '<meta name="devflow-kit">'
const MARK = /<meta\s+name\s*=\s*["']?devflow-kit["']?[^>]*>/i

/** The kit: fonts, the reader's look and the page controls in a cascade layer (the page's own CSS always wins), and the reader's script. */
export const kitStyle = async () => `<style id="devflow-kit">${await fontFaces()}\n@layer devflow-kit {\n${readerCss}\n${kitCss}\n}</style>${readerScriptTag()}`

export const usesKit = (html: string) => MARK.test(html)

/** The page with the kit put in after its opt-in tag, so it stands alone anywhere: in DevFlow, saved, or in a repo. */
export async function withKit(html: string, inApp = false) {
  if (!usesKit(html) || html.includes('id="devflow-kit"')) return html
  const kit = await kitStyle() + (inApp ? IN_APP : '')
  return html.replace(MARK, m => m + kit)
}
/** Shown inside DevFlow, a kit page lines up with a Markdown doc: the app page gives the margins. */
const IN_APP = '<style>@layer devflow-kit { .reader { padding: 0.5rem 0.75rem 3rem 0; } }</style>'
