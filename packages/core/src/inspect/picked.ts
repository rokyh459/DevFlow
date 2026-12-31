import { cleanUrl } from '../bug/report'
import { contrast, readable, rgb } from './access'

type Sides = [top: number, right: number, bottom: number, left: number]
/** An element of a page, as modules/inspect/ui/picking.ts reads it. Lengths in CSS pixels, colours as #rrggbb. */
export interface Picked {
  /** “button.primary” */
  label: string
  /** The ways to it, one for each shadow root it is in. */
  at: string[]
  width: number; height: number; padding: Sides; margin: Sides
  font: { family: string; size: number; weight: number; line: string }
  color: string
  /** null: a picture or a gradient is behind it, so there is no one colour. */
  background: string | null
  role: string | null
  /** What a screen reader says. Empty: nothing. */
  name: string
  /** It has to have one: a control or a picture. */
  named: boolean
  hasText: boolean
  css: [property: string, value: string][]
}

/** “8” all around, “8 16” above and beside, or all four, as in CSS. */
export const sides = ([t, r, b, l]: Sides) => (t === b && r === l ? (t === r ? `${t}` : `${t} ${r}`) : `${t} ${r} ${b} ${l}`)

export interface Readable { ratio: number; need: number; better: string | null }
/** null: it has no text, or no one colour behind it. */
export function contrastOf(p: Picked): Readable | null {
  const fg = rgb(p.color), bg = p.background && rgb(p.background)
  if (!p.hasText || !fg || !bg) return null
  // WCAG: large text may be lighter.
  const need = p.font.size >= 24 || (p.font.size >= 18.66 && p.font.weight >= 700) ? 3 : 4.5, exact = contrast(fg, bg)
  // Cut, not rounded: 4.499 isn't enough.
  return { ratio: Math.floor(exact * 100) / 100, need, better: exact < need ? readable(p.color, p.background!, need) : null }
}

/** Every fact about it, as shown and as saved. */
export function factsOf(p: Picked): { label: string; value: string }[] {
  return [
    { label: 'Size', value: `${p.width} × ${p.height}` }, { label: 'Padding', value: sides(p.padding) }, { label: 'Margin', value: sides(p.margin) },
    ...(p.hasText ? [{ label: 'Font', value: `${p.font.family}, ${p.font.size}px, ${p.font.weight}` }] : []),
  ]
}
export const cssOf = (p: Picked) => `${p.label} {\n${p.css.map(([k, v]) => `  ${k}: ${v};`).join('\n')}\n}\n`

const code = (text: string) => `\`${text.replace(/[`\r\n]/g, ' ')}\``
/** What a task about it says: enough to find it and to work from. */
export function pickedText(p: Picked, page: string): string {
  const c = contrastOf(p)
  const facts = [
    `Page: <${cleanUrl(page)}>`, `Element: ${code(p.at.join(' '))}`, ...factsOf(p).map(f => `${f.label}: ${code(f.value)}`),
    `Colours: ${code(p.color)}${p.background ? ` on ${code(p.background)}` : ''}`,
    c && `Contrast: ${c.ratio}${c.better ? `, it needs ${c.need}. ${code(c.better)} can be read.` : ''}`,
    (p.name || p.named) && `Name for screen readers: ${p.name ? code(p.name) : 'none'}`,
  ]
  // The page's own text can't end the block.
  return `${facts.filter(Boolean).map(f => `- ${f}`).join('\n')}\n\n### CSS\n\n\`\`\`css\n${cssOf(p).replace(/`{3,}/g, '')}\`\`\``
}
