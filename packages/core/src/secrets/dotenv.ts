/* The text of a .env file, read and written as dotenv does it: that is what most projects run with. */
export interface EnvLine { name: string; value: string }
const LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]{0,99})\s*=\s*(.*)$/, NAME = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/
export const isEnvName = (name: string) => NAME.test(name)

/** Where the quote that opened a value closes it, -1 when it doesn't. */
function closes(text: string, quote: string): number {
  for (let n = 0; n < text.length; n++) {
    if (text[n] === '\\' && quote === '"') n++
    else if (text[n] === quote) return n
  }
  return -1
}

/** Its lines, each name once with the last value it is given. `broken`: a quote was never closed, so what came after it is left out. */
export function readDotenv(text: string): { lines: EnvLine[]; broken: string | null } {
  const rows = text.replace(/^\uFEFF/, '').split(/\r?\n/), found = new Map<string, string>()
  for (let i = 0; i < rows.length; i++) {
    const [, name, rest] = LINE.exec(rows[i]) ?? []
    if (!name) continue
    const quote = /^["'`]/.exec(rest)?.[0]
    let value = rest
    if (quote) {
      value = rest.slice(1)
      let end = closes(value, quote)
      while (end < 0 && i + 1 < rows.length) { value += `\n${rows[++i]}`; end = closes(value, quote) }
      if (end < 0) return { lines: list(found), broken: name }
      value = value.slice(0, end)
      if (quote === '"') value = value.replace(/\\([nr"])/g, (_, c: string) => (c === 'n' ? '\n' : c === 'r' ? '\r' : c))
    } else if (/-----BEGIN /.test(rest)) {
      while (!/-----END /.test(value) && i + 1 < rows.length) value += `\n${rows[++i]}`
    } else value = rest.replace(/(^|\s)#.*$/, '').trim()
    found.set(name, value)
  }
  return { lines: list(found), broken: null }
}
const list = (found: Map<string, string>) => [...found].map(([name, value]) => ({ name, value }))

/** A value as it stands in the file. Null when no way of writing it is read back as the same. */
export function envValue(value: string): string | null {
  if (/^[\w./:@%+,=\\-]*$/.test(value)) return value
  // Only double quotes know \n, and they change what has a backslash. A quote after a backslash isn't always its end.
  if (/[\n\r]/.test(value)) return /["\\]/.test(value) ? null : `"${value.replace(/\n/g, '\\n').replace(/\r/g, '\\r')}"`
  if (value.endsWith('\\')) return null
  const quote = ["'", '`'].find(q => !value.includes(q)) ?? (/["\\]/.test(value) ? null : '"')
  return quote && `${quote}${value}${quote}`
}

/** `left`: names that a .env can't have, or whose value it can't. */
export function writeDotenv(lines: readonly EnvLine[]): { set: Record<string, string>; text: string; left: string[] } {
  const set: Record<string, string> = {}, left: string[] = []
  for (const { name, value } of lines) {
    const raw = isEnvName(name) ? envValue(value) : null
    if (raw === null) left.push(name)
    else set[name] = raw
  }
  return { set, text: Object.entries(set).map(([name, raw]) => `${name}=${raw}\n`).join(''), left }
}
