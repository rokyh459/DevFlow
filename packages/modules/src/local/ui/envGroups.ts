export interface KeyGroup { /** What its keys start with; none for those that are alone with theirs. */ name: string; keys: string[] }

/** Keys by what they start with (`MAIL_HOST` and `MAIL_PORT`), in the order of the file, and the ones without company last. */
export function keyGroups(keys: readonly string[]): KeyGroup[] {
  const by = new Map<string, string[]>()
  for (const k of keys) { const name = /^([^_]+)_./.exec(k)?.[1] ?? '', held = by.get(name); if (held) held.push(k); else by.set(name, [k]) }
  const groups = [...by].filter(([name, of]) => name && of.length > 1).map(([name, of]) => ({ name, keys: of }))
  const grouped = new Set(groups.flatMap(g => g.keys)), rest = keys.filter(k => !grouped.has(k))
  return rest.length ? [...groups, { name: '', keys: rest }] : groups
}
