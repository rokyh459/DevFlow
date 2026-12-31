import type { SourceChange } from '../../sources/check'
import type { Looked } from './store'

export interface Fresh { link: string; projectId: string | null; change: SourceChange }

/**
 * What changed on the computer and isn't in `told` yet, which it then is. Only what waits now stays there, so the same
 * change is told again when it comes back. What was written in DevFlow is no news to who wrote it.
 */
export function freshIn(looked: ReadonlyMap<string, Looked> | undefined, told: Map<string, Set<string>>): Fresh[] {
  const out: Fresh[] = []
  for (const [link, { found }] of looked ?? []) {
    if (!found) continue
    const before = told.get(link), now = new Set<string>()
    for (const change of found.changes) {
      if (change.side === 'out') continue
      const key = `${change.path}:${change.disk}`
      now.add(key)
      if (!before?.has(key)) out.push({ link, projectId: found.record.projectId, change })
    }
    told.set(link, now)
  }
  return out
}
