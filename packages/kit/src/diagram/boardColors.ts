import type { Colors } from './paint'

/** Eraser's names for colours, in the theme's own. */
export const TONES: Record<string, 'red' | 'amber' | 'green' | 'blue' | 'violet'> = { red: 'red', pink: 'red', orange: 'amber', yellow: 'amber', amber: 'amber', green: 'green', teal: 'green', blue: 'blue', cyan: 'blue', purple: 'violet', violet: 'violet', indigo: 'violet' }
const tonesOf = (read: (name: string) => string) => Object.fromEntries(Object.entries(TONES).map(([name, tone]) => [name, read(`--${tone}`)]))

export function readColors(canvas: HTMLCanvasElement): Colors {
  const style = getComputedStyle(canvas), read = (name: string) => style.getPropertyValue(name).trim()
  return {
    page: read('--bg'), card: read('--bg-raised'), head: read('--bg-sunk'), border: read('--border'), line: read('--border-strong'), text: read('--text'), muted: read('--text-muted'), faint: read('--text-faint'),
    accent: read('--accent'), soft: read('--accent-soft'), key: read('--amber'), dot: read('--border'), tones: tonesOf(read), sans: read('--ff'), mono: read('--ff-mono'),
  }
}
