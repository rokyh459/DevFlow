/** `{{name}}` in an address, a header or a body stands for a variable of the environment. */
export interface Variable { name: string; value: string; secret?: boolean }
export const VARIABLE = /\{\{\s*(\$?[\w.-]+)\s*\}\}/g

const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)]
const NAMES = ['Ada', 'Linus', 'Grace', 'Alan', 'Barbara', 'Ken', 'Margaret', 'Dennis'], LAST = ['Lovelace', 'Hopper', 'Turing', 'Liskov', 'Hamilton', 'Ritchie', 'Knuth', 'Perlman']
const WORDS = ['paper', 'river', 'copper', 'signal', 'garden', 'window', 'orbit', 'velvet', 'harbor', 'maple']
/** Made up anew each time one is used, with Postman's names. */
export const MADE_UP: Record<string, () => string> = {
  $guid: () => crypto.randomUUID(), $randomUUID: () => crypto.randomUUID(), $timestamp: () => String(Math.floor(Date.now() / 1000)), $isoTimestamp: () => new Date().toISOString(),
  $randomInt: () => String(Math.floor(Math.random() * 1001)), $randomBoolean: () => String(Math.random() < 0.5), $randomAlphaNumeric: () => pick([...'abcdefghijklmnopqrstuvwxyz0123456789']),
  $randomFirstName: () => pick(NAMES), $randomLastName: () => pick(LAST), $randomFullName: () => `${pick(NAMES)} ${pick(LAST)}`, $randomUserName: () => `${pick(NAMES).toLowerCase()}${Math.floor(Math.random() * 1000)}`,
  $randomEmail: () => `${pick(NAMES).toLowerCase()}.${pick(LAST).toLowerCase()}${Math.floor(Math.random() * 100)}@example.com`, $randomPassword: () => Array.from({ length: 15 }, () => pick([...'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'])).join(''),
  $randomWord: () => pick(WORDS), $randomWords: () => `${pick(WORDS)} ${pick(WORDS)} ${pick(WORDS)}`, $randomUrl: () => `https://${pick(WORDS)}.example.com`, $randomIP: () => Array.from({ length: 4 }, () => 1 + Math.floor(Math.random() * 254)).join('.'),
  $randomPhoneNumber: () => `555-${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}-${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`, $randomPrice: () => (Math.random() * 1000).toFixed(2),
}

/** `text` with its variables filled in. A value can use other variables; `missing` gets the names nobody gave a value. */
export function fill(text: string, vars: Variable[], missing: Set<string> = new Set(), depth = 0): string {
  return text.replace(VARIABLE, (all, name: string) => {
    const found = vars.find(v => v.name === name)
    if (!found && MADE_UP[name]) return MADE_UP[name]()
    if (!found || depth > 5) { missing.add(name); return all }
    return fill(found.value, vars, missing, depth + 1)
  })
}

export const NAME = /^[\w.-]+$/
/** The first of a name wins. */
export const layered = (...lists: Variable[][]): Variable[] => { const seen = new Set<string>(); return lists.flat().filter(v => !seen.has(v.name) && !!seen.add(v.name)) }
