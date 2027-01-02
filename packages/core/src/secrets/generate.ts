/* New passwords. Each letter is as likely as any other: what doesn't divide evenly is thrown again, not folded onto the first ones. */
export function below(n: number): number {
  const most = Math.floor(2 ** 32 / n) * n, box = new Uint32Array(1)
  do crypto.getRandomValues(box); while (box[0] >= most)
  return box[0] % n
}
const pick = <T>(from: ArrayLike<T>): T => from[below(from.length)]
function shuffle<T>(list: T[]): T[] {
  for (let i = list.length - 1; i > 0; i--) { const j = below(i + 1); [list[i], list[j]] = [list[j], list[i]] }
  return list
}

export interface Recipe {
  kind: 'letters' | 'words'; length: number; words: number; capitals: boolean; digits: boolean; symbols: boolean
  /** Without those that look like others. */
  clear: boolean
  separator: string
}
export const RECIPE: Recipe = { kind: 'letters', length: 20, words: 6, capitals: true, digits: true, symbols: true, clear: false, separator: '-' }
export const LETTERS = { least: 8, most: 128 }, WORDS = { least: 4, most: 12 }

const SETS = { small: 'abcdefghijklmnopqrstuvwxyz', capitals: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', digits: '0123456789', symbols: '!@#$%^&*()-_=+[]{};:,.?' }
const ALIKE = /[Il1O0o5S2Z8B|]/g

/** One of each kind that was asked for, the rest from all of them, in any order. */
export function letters(r: Recipe): string {
  const sets = [SETS.small, r.capitals && SETS.capitals, r.digits && SETS.digits, r.symbols && SETS.symbols].filter(s => s !== false).map(s => (r.clear ? s.replace(ALIKE, '') : s))
  const all = sets.join(''), length = Math.min(LETTERS.most, Math.max(LETTERS.least, r.length))
  return shuffle([...sets.map(s => pick(s)), ...Array.from({ length: length - sets.length }, () => pick(all))]).join('')
}

/** From a list of 2,048 words, so 11 bits each. */
export async function words(r: Recipe): Promise<string> {
  const { wordlist } = await import('@scure/bip39/wordlists/english.js')
  const list = Array.from({ length: Math.min(WORDS.most, Math.max(WORDS.least, r.words)) }, () => pick(wordlist))
  const made = r.capitals ? list.map(w => w[0].toUpperCase() + w.slice(1)) : list
  if (r.digits) { const at = below(made.length); made[at] += below(10) }
  return made.join(r.separator)
}
export const generate = async (r: Recipe) => (r.kind === 'words' ? words(r) : letters(r))
