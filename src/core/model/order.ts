/** Where something dragged goes: between what is before and after it, so nothing else in the list has to change. */
interface Ordered { id: string; order: number }

/**
 * `list` in the order it is shown, `target` the one it was dropped on. Null when it stays where it is; `ids` (all of
 * `list` anew) when there is no room between the two, because their orders are the same.
 */
export function dropOrder(list: readonly Ordered[], moved: string, target: string, after: boolean): { order: number } | { ids: string[] } | null {
  if (moved === target) return null
  const rest = list.filter(x => x.id !== moved)
  const at = rest.findIndex(x => x.id === target)
  if (at < 0) return null
  const to = after ? at + 1 : at
  if (list.findIndex(x => x.id === moved) === to) return null
  const before = rest[to - 1]?.order, next = rest[to]?.order
  const order = before === undefined ? next! - 1 : next === undefined ? before + 1 : (before + next) / 2
  if ((before === undefined || order > before) && (next === undefined || order < next)) return { order }
  const ids = rest.map(x => x.id)
  ids.splice(to, 0, moved)
  return { ids }
}
