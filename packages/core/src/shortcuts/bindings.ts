import { COMMAND, COMMANDS, together, type Command } from './commands'
import { clash, isKeys, strokesOf } from './keys'

/** What the person changed: a command's own keys, or none. The ones left out have the keys they came with. */
export type Overrides = Record<string, string[]>
export type Bindings = Map<string, string[]>
/** Keys that gave way, because another command has them too: after a sync, or when an update brings new ones. */
export interface Lost { id: string; keys: string; to: string }

/**
 * Two shortcuts that can't both be. A page's own may be the same as one that works anywhere: the page wins while it is
 * open. But not the start of one (`C` and `C T`), which would take away a whole list of others.
 */
export const conflicts = (a: Command, keysA: string, b: Command, keysB: string) =>
  a.id !== b.id && clash(keysA, keysB) && (together(a.scope, b.scope) || ((a.scope === 'app' || b.scope === 'app') && keysA !== keysB))

/** The keys every command has now. What the person chose comes before what a command came with. */
export function resolve(overrides: Overrides): { bindings: Bindings; lost: Lost[] } {
  const bindings: Bindings = new Map(COMMANDS.map(c => [c.id, []])), lost: Lost[] = []
  const own = (c: Command) => Object.hasOwn(overrides, c.id)
  const taken: { command: Command; keys: string }[] = []
  for (const command of [...COMMANDS.filter(own), ...COMMANDS.filter(c => !own(c))]) {
    for (const keys of own(command) ? overrides[command.id] : command.keys) {
      const by = taken.find(t => conflicts(command, keys, t.command, t.keys))
      if (by) { lost.push({ id: command.id, keys, to: by.command.id }); continue }
      taken.push({ command, keys })
      bindings.get(command.id)!.push(keys)
    }
  }
  return { bindings, lost }
}

/** Who has these keys already, if this command wants them. */
export function takenBy(bindings: Bindings, id: string, keys: string): { id: string; keys: string }[] {
  const command = COMMAND.get(id)!
  return COMMANDS.flatMap(c => (bindings.get(c.id) ?? []).filter(k => conflicts(command, keys, c, k)).map(k => ({ id: c.id, keys: k })))
}
/** The same keys elsewhere, where one gives way to the other while its page is open: nothing wrong, but worth saying. */
export function sharedWith(bindings: Bindings, id: string, keys: string) {
  const command = COMMAND.get(id)!
  return COMMANDS.filter(c => c.id !== id && (c.scope === 'app') !== (command.scope === 'app') && bindings.get(c.id)?.includes(keys))
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((k, i) => k === b[i])
/** Keeps only what differs from what a command came with. */
export function withKeys(overrides: Overrides, changes: Overrides): Overrides {
  const out = { ...overrides, ...changes }
  for (const id of Object.keys(changes)) if (COMMAND.has(id) && same(out[id], COMMAND.get(id)!.keys)) delete out[id]
  return out
}

export interface Change { id: string; /** The keys it takes the place of, or none for one more. */ was: string | null; keys: string }
/** One that clashes with another of its own takes its place. */
const put = (list: string[], was: string | null, keys: string) => [...new Set(was === null ? [...list.filter(k => !clash(k, keys)), keys] : list.filter(k => k === was || !clash(k, keys)).map(k => (k === was ? keys : k)))]
/** Gives a command its keys, and takes them from whoever had them. */
export function replaceKeys(overrides: Overrides, bindings: Bindings, { id, was, keys }: Change): Overrides {
  const changes: Overrides = { [id]: put(bindings.get(id)!, was, keys) }
  for (const t of takenBy(bindings, id, keys)) changes[t.id] = (changes[t.id] ?? bindings.get(t.id)!).filter(k => k !== t.keys)
  return withKeys(overrides, changes)
}
/** The two trade keys, or null when they can't: there is nothing to give back, or it would only move the conflict. */
export function swapKeys(overrides: Overrides, bindings: Bindings, { id, was, keys }: Change): Overrides | null {
  const others = takenBy(bindings, id, keys)
  if (was === null || others.length !== 1) return null
  const [other] = others
  const next = withKeys(overrides, { [id]: put(bindings.get(id)!, was, keys), [other.id]: put(bindings.get(other.id)!, other.keys, was) })
  const { bindings: after, lost } = resolve(next)
  return !lost.some(l => l.id === id || l.id === other.id || l.to === id || l.to === other.id) && after.get(other.id)!.includes(was) ? next : null
}

/** What is stored: null for a command put back to the keys it came with. */
export type Stored = Record<string, string[] | null>
/** Whatever is stored, one that can't be read left out, never the others with it. */
export function readStored(raw: unknown): Stored {
  const all = (raw as { keys?: unknown } | null)?.keys
  return Object.fromEntries(Object.entries(all && typeof all === 'object' ? all : {}).flatMap(([id, keys]) =>
    // A command this version doesn't know is kept: another computer may have a newer one.
    (/^[\w./-]{1,60}$/.test(id) && (keys === null || (Array.isArray(keys) && keys.length <= 4 && keys.every(k => typeof k === 'string' && isKeys(k)))) ? [[id, keys && [...new Set(keys as string[])]]] : [])))
}
export const overridesOf = (stored: Stored): Overrides => Object.fromEntries(Object.entries(stored).filter((e): e is [string, string[]] => !!e[1]))
/** The new ones, with null for those that are gone: the backup merges setting by setting, and one that is missing says nothing where they weren’t the same before. */
export const toStore = (before: Stored, next: Overrides): Stored => ({ ...Object.fromEntries(Object.keys(before).map(id => [id, null])), ...next })

/** The strokes other ones can follow, with how many shortcuts start there: C, G and the like. */
export function prefixes(bindings: Bindings): Map<string, number> {
  const out = new Map<string, number>()
  for (const list of bindings.values()) for (const k of list) { const s = strokesOf(k); if (s.length > 1) out.set(s[0], (out.get(s[0]) ?? 0) + 1) }
  return out
}
