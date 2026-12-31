import type { Found, Place, Weight } from './found'

/** What axe-core says, as far as it is used here. */
export interface AxeNode { target: (string | string[])[]; html: string; any: { id: string; data?: unknown }[] }
export interface AxeRule { id: string; impact?: string | null; help: string; helpUrl: string; nodes: AxeNode[] }
/** WCAG 2.1 A and AA: what the ADA is usually judged by. */
export const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

/** The usual ones in plain words: what is wrong, and what to do. Any other is told as axe-core tells it. */
const WORDS: Record<string, [title: string, fix: string]> = {
  'color-contrast': ['Text is too light to read', 'Make the text darker or its background lighter, until the contrast is at least 4.5, or 3 for large text.'],
  'image-alt': ['Pictures have no description', 'Give each `<img>` an `alt` that says what it shows. For decoration, use `alt=""`.'],
  'input-image-alt': ['Picture buttons have no description', 'Give the `<input type="image">` an `alt` that says what it does.'],
  'svg-img-alt': ['Drawings have no description', 'Give the `<svg role="img">` a `<title>` or an `aria-label`.'],
  'role-img-alt': ['Pictures have no description', 'Give the element with `role="img"` an `aria-label`.'],
  label: ['Form fields have no label', 'Add a `<label for="…">` for each field. A placeholder isn’t a label.'],
  'select-name': ['Dropdowns have no label', 'Add a `<label for="…">` for each `<select>`.'],
  'button-name': ['Buttons have no name', 'Put text in the button, or an `aria-label` when it only has an icon.'],
  'input-button-name': ['Buttons have no name', 'Give the `<input>` button a `value`.'],
  'link-name': ['Links have no name', 'Put text in the link, or an `aria-label` when it only has a picture or an icon.'],
  'html-has-lang': ['The page doesn’t say its language', 'Add it to the page: `<html lang="en">`. Screen readers choose their voice by it.'],
  'html-lang-valid': ['The page’s language isn’t a real one', 'Use a code such as `en` or `en-GB` in `<html lang>`.'],
  'valid-lang': ['A part’s language isn’t a real one', 'Use a code such as `fr` in `lang`.'],
  'document-title': ['The page has no title', 'Add a `<title>` that says what the page is.'],
  'meta-viewport': ['The page can’t be zoomed', 'Take `user-scalable=no` and `maximum-scale` out of the viewport tag.'],
  'link-in-text-block': ['Links in a text only differ by colour', 'Underline them.'],
  'aria-hidden-focus': ['Something hidden can still be reached with Tab', 'Take the focusable element out of what has `aria-hidden="true"`, or give it `tabindex="-1"`.'],
  'aria-hidden-body': ['The whole page is hidden from screen readers', 'Take `aria-hidden` off `<body>`.'],
  'aria-required-attr': ['A role lacks what it needs', 'Add the ARIA attributes this role asks for, or use the plain HTML element.'],
  'aria-required-children': ['A role doesn’t hold what it should', 'Put the right roles inside it: a `list` holds `listitem`s, a `menu` holds `menuitem`s.'],
  'aria-required-parent': ['A role stands outside where it belongs', 'Put it in its parent role: a `tab` goes in a `tablist`.'],
  'aria-roles': ['A role doesn’t exist', 'Correct the spelling of `role`, or take it out.'],
  'aria-valid-attr': ['An ARIA attribute doesn’t exist', 'Correct its spelling, or take it out.'],
  'aria-valid-attr-value': ['An ARIA attribute has a wrong value', 'Use a value it allows. One with an ID has to name an element on the page.'],
  'aria-allowed-attr': ['An ARIA attribute doesn’t fit its element', 'Take it out, or give the element the role it belongs to.'],
  'aria-input-field-name': ['Custom fields have no label', 'Give the field an `aria-label` or `aria-labelledby`.'],
  'aria-toggle-field-name': ['Custom switches have no label', 'Give the switch an `aria-label` or `aria-labelledby`.'],
  'aria-command-name': ['Custom buttons have no name', 'Put text in it, or an `aria-label`.'],
  'nested-interactive': ['A button or link is inside another', 'Put them side by side: screen readers can’t reach the inner one.'],
  list: ['A list holds something else than items', 'Put only `<li>` right inside `<ul>` and `<ol>`.'],
  listitem: ['List items are outside a list', 'Put each `<li>` in a `<ul>` or `<ol>`.'],
  'frame-title': ['Embedded pages have no title', 'Give each `<iframe>` a `title` that says what is in it.'],
  'video-caption': ['Videos have no captions', 'Add a `<track kind="captions">`.'],
  'no-autoplay-audio': ['Sound starts by itself', 'Don’t start it, or give a way to stop it.'],
  'meta-refresh': ['The page reloads by itself', 'Take out `<meta http-equiv="refresh">`.'],
  'scrollable-region-focusable': ['A scrolling part can’t be reached with the keyboard', 'Give it `tabindex="0"`.'],
  bypass: ['There is no way past the menu', 'Add a “Skip to content” link, or put the content in `<main>`.'],
}

type Rgb = [number, number, number]
export const rgb = (hex: string): Rgb | null => { const m = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})/i.exec(hex); return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null }
const light = (c: Rgb) => { const [r, g, b] = c.map(v => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
export const contrast = (a: Rgb, b: Rgb) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
/** The colour nearest to this one that can be read on that background: towards black, or white on a dark one. */
export function readable(fg: string, bg: string, need: number): string | null {
  const from = rgb(fg), on = rgb(bg)
  if (!from || !on) return null
  const to = contrast([0, 0, 0], on) >= contrast([255, 255, 255], on) ? 0 : 255
  for (let i = 0; i <= 100; i++) {
    const c = from.map(v => Math.round(v + ((to - v) * i) / 100)) as Rgb
    if (contrast(c, on) >= need) return `#${c.map(v => v.toString(16).padStart(2, '0')).join('')}`
  }
  return null
}
function contrastNote(node: AxeNode): string | undefined {
  const d = node.any.find(c => c.id === 'color-contrast')?.data as { fgColor?: string; bgColor?: string; contrastRatio?: number; expectedContrastRatio?: string } | undefined
  const need = parseFloat(d?.expectedContrastRatio ?? '')
  if (!d?.fgColor || !d.bgColor || !d.contrastRatio || !need) return undefined
  const better = readable(d.fgColor, d.bgColor, need)
  return `Contrast is ${d.contrastRatio}, it needs ${need}.${better ? ` Use ${better} instead of ${d.fgColor}.` : ''}`
}

const WEIGH: Record<string, Weight> = { critical: 3, serious: 2 }
const MAX_PLACES = 200
export const fromAxe = (rules: readonly AxeRule[]): Found[] => rules.filter(r => r.nodes.length).map(r => {
  const [title, fix] = WORDS[r.id] ?? [r.help, 'See the page about this rule.']
  const places = r.nodes.slice(0, MAX_PLACES).map((n): Place => {
    const note = r.id === 'color-contrast' ? contrastNote(n) : undefined
    return { at: n.target.flat().map(String), html: n.html.slice(0, 200), ...(note ? { note } : {}) }
  })
  return { id: `access.${r.id}`, area: 'access' as const, weight: WEIGH[r.impact ?? ''] ?? 1, title, fix, places, more: r.helpUrl.split('?')[0] }
})
