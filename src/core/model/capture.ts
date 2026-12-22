/** How long a captured task's title may get before the rest becomes its description. */
const TITLE_MAX = 120

/**
 * Text caught from a page as a task: a short one is its title; from a longer one the first line or sentence is, and
 * all of it is kept as the description, so nothing of what was selected is lost.
 */
export function captureParts(text: string, max = TITLE_MAX): { title: string; description?: string } {
  const whole = text.replace(/\r\n?/g, '\n').trim()
  const lines = whole.split('\n').map(l => l.trim().replace(/\s+/g, ' ')).filter(Boolean)
  const first = lines[0] ?? ''
  if (lines.length <= 1 && first.length <= max) return { title: first }
  if (first.length <= max) return { title: first, description: whole }
  const start = first.slice(0, max)
  const sentence = /^.{15,}?[.!?。।](?=\s)/.exec(start)?.[0]
  const space = start.lastIndexOf(' ', max - 1)
  return { title: sentence ?? `${start.slice(0, space > max / 2 ? space : max - 1).trimEnd()}…`, description: whole }
}
